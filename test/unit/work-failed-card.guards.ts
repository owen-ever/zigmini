import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as StoreModule from "../../src/store.ts";
import type * as WorkStatus from "../../src/work-status.ts";
import type * as Watch from "../../src/work-watch.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 624 (follow-up to bug 597): a work card that ended failed stays on the work status board, on
// the web and in the app. The board refuses to clear it, as it refuses a broken one. The card leaves only when the work moves
// on: main's cancel and the work's cancelled report, or main's new instruction and the work's completed report, make it a
// card the operator can clear. A failed work an older gateway let the operator clear does not come back, so the slots do not
// fill with old failures; a work that fails while it waits for a slot keeps its place and shows its failure in the next free one.
// They take the modules as a parameter so the mutation run can execute them against a mutated copy of src/ and web/.

export interface Modules {
	readonly Store: typeof StoreModule.Store;
	readonly WorkWatcher: typeof Watch.WorkWatcher;
	readonly WorkStatusFeed: typeof WorkStatus.WorkStatusFeed;
	readonly WorkSlotError: typeof WorkStatus.WorkSlotError;
	readonly WORK_SLOTS: number;
	readonly ws: typeof import("../../web/workstatus.js");
}

const MAIN_PATH = "/sessions/main.jsonl";

function setup(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-failed-card-"));
	const store = new m.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", MAIN_PATH);
	let keys = 0;
	const newWork = (title: string) => {
		const created = store.createWork({
			ownerConv: "main", title, goal: "build", cwd: dir, sessionPath: `/sessions/${title}.jsonl`,
			requestKey: `start-${++keys}`, sourceSessionPath: MAIN_PATH, payload: { instructions: "build it" },
		});
		store.setWorkCommandDelivery(created.command.id, "accepted");
		return created.work.id;
	};
	// The work session's zgw_work_report on [seq] (default: its latest command).
	const report = (workId: string, kind: "completed" | "failed" | "cancelled", seq = store.getWork(workId)!.latestCommandSeq) =>
		store.recordWorkUpdate(workId, { sourceKey: `report-${++keys}`, kind, commandSeq: seq, summary: kind, details: {} });
	// main's zgw_work_send (instruct) or zgw_work_cancel, accepted by the work session.
	const command = (workId: string, kind: "instruct" | "cancel") => {
		const added = store.addWorkCommand(workId, {
			kind, requestKey: `command-${++keys}`, sourceSessionPath: MAIN_PATH,
			payload: kind === "cancel" ? { reason: "the operator stops it", mode: "cooperative" } : { instructions: "try again" },
		});
		store.setWorkCommandDelivery(added.id, "accepted");
	};
	// Not resumed (no OMO), the watcher judges each work by its stored state, as the board does before OMO is ready.
	const watcher = new m.WorkWatcher(store, { requestStatus: () => {}, alerted: () => {}, changed: () => {} });
	const feed = new m.WorkStatusFeed(store, { activity: () => ({ main: false, works: 0, state: "idle", rev: 1 }) }, watcher, () => {});
	const slotOf = (workId: string) => feed.refresh().slots.findIndex((item) => item?.id === workId);
	const refused = (workId: string, code: string) =>
		throws(() => feed.dismiss(workId), (error: unknown) => error instanceof m.WorkSlotError && error.code === code);
	const status = (workId: string) => store.getWork(workId)!.status;
	const close = () => { watcher.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, feed, newWork, report, command, slotOf, refused, status, close };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the board refuses to clear a failed work with its own code and keeps its slot, while completed and cancelled works still clear",
		run: (m) => {
			const t = setup(m);
			try {
				const failed = t.newWork("failed"), done = t.newWork("done"), stopped = t.newWork("stopped");
				t.feed.refresh();
				t.report(failed, "failed");
				t.report(done, "completed");
				t.report(stopped, "cancelled");
				const board = t.feed.refresh();
				const stateOf = (workId: string) => board.slots.find((item) => item?.id === workId)?.state;
				deepStrictEqual([stateOf(failed), stateOf(done), stateOf(stopped)], ["failed", "completed", "cancelled"]);
				const kept = t.slotOf(failed);
				t.refused(failed, "failed");
				strictEqual(t.slotOf(failed), kept);
				strictEqual(t.feed.dismiss(done).slots.findIndex((item) => item?.id === done), -1);
				strictEqual(t.feed.dismiss(stopped).slots.findIndex((item) => item?.id === stopped), -1);
				t.refused(failed, "failed");
				strictEqual(t.slotOf(failed), kept);
				ok(kept >= 0);
			} finally {
				t.close();
			}
		},
	},
	{
		name: "a failed work stays failed on a late success report of the same command, and main's cancel with its cancelled report makes it clearable",
		run: (m) => {
			const t = setup(m);
			try {
				const failed = t.newWork("failed");
				t.feed.refresh();
				t.report(failed, "failed");
				// A success the work sends after its failure, on the same command, does not turn the card into one the operator can clear.
				t.report(failed, "completed");
				strictEqual(t.status(failed), "failed");
				t.refused(failed, "failed");
				// main's cancel alone changes nothing; the work's cancelled report on it ends the work as cancelled.
				t.command(failed, "cancel");
				deepStrictEqual([t.status(failed), t.store.getWork(failed)!.statusReason], ["failed", "failed"]);
				t.refused(failed, "failed");
				t.report(failed, "cancelled");
				strictEqual(t.status(failed), "cancelled");
				strictEqual(t.feed.dismiss(failed).slots.findIndex((item) => item?.id === failed), -1);
			} finally {
				t.close();
			}
		},
	},
	{
		name: "main's new instruction makes a failed work active again in the same slot, and it clears once it completes",
		run: (m) => {
			const t = setup(m);
			try {
				t.newWork("first");
				const failed = t.newWork("failed");
				t.feed.refresh();
				t.report(failed, "failed");
				const kept = t.slotOf(failed);
				ok(kept >= 0);
				t.command(failed, "instruct");
				deepStrictEqual([t.status(failed), t.store.getWork(failed)!.statusReason], ["submitted", null]);
				strictEqual(t.slotOf(failed), kept);
				t.refused(failed, "not_finished");
				t.report(failed, "completed");
				strictEqual(t.status(failed), "completed");
				strictEqual(t.feed.dismiss(failed).slots.findIndex((item) => item?.id === failed), -1);
			} finally {
				t.close();
			}
		},
	},
	{
		name: "a failed work an older gateway let the operator clear stays off the slots, and one that failed while waiting shows in the next free slot",
		run: (m) => {
			const t = setup(m);
			try {
				const old = t.newWork("old");
				t.feed.refresh();
				t.report(old, "failed");
				t.store.setSetting("workStatus.slots", JSON.stringify({ slots: Array(m.WORK_SLOTS).fill(null), queue: [] }));
				const first = Array.from({ length: m.WORK_SLOTS }, (_, i) => t.newWork(`first-${i}`));
				deepStrictEqual(new Set(t.feed.refresh().slots.map((item) => item?.id)), new Set(first));
				const late = t.newWork("late");
				strictEqual(t.feed.refresh().queued, 1);
				t.report(late, "failed");
				const freed = first[2]!;
				const freedSlot = t.slotOf(freed);
				t.report(freed, "completed");
				const after = t.feed.dismiss(freed);
				deepStrictEqual([after.slots[freedSlot]?.id, after.slots[freedSlot]?.state, after.queued], [late, "failed", 0]);
				t.refused(late, "failed");
				strictEqual(t.slotOf(old), -1);
			} finally {
				t.close();
			}
		},
	},
	{
		name: "the web board offers clearing only on completed and cancelled cards; failed, broken and running cards are not buttons",
		run: (m) => {
			const status = m.ws.createWorkStatus();
			const generation = m.ws.beginGeneration(status);
			const now = Date.parse("2026-12-17T06:00:00.000Z");
			const item = (i: number, state: "completed" | "failed" | "cancelled" | "broken" | "running") =>
				({ kind: "work" as const, id: `w${i}`, conv: "main", title: `work ${i}`, state, updatedAt: new Date(now - i * 60_000).toISOString(), reported: 0 });
			const slots = [item(1, "completed"), item(2, "failed"), item(3, "cancelled"), item(4, "broken"), item(5, "running"), null];
			m.ws.applyWorkStatusSnapshot(status, generation, { workStatus: { rev: 1, items: slots.filter((slot) => slot !== null), slots, queued: 0 } });
			const view = m.ws.workStatusView(status, new Map([["main", "main"]]), now);
			deepStrictEqual(view.slots.map((slot) => slot ? [slot.state, slot.clearable] : null),
				[["completed", true], ["failed", false], ["cancelled", true], ["broken", false], ["running", false], null]);
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/work-status.ts", anchor: "if (work?.state === \"failed\") throw new WorkSlotError", lines: 2 },
	{ file: "src/work-status.ts", anchor: "if (!FINISHED.has(work.state) && !placed.has(work.id)", lines: 1 },
	{ file: "src/store.ts", anchor: ".run(command.seq, request.kind === \"instruct\" && !waits ? \"submitted\" : work.status", lines: 1 },
	{ file: "src/store.ts", anchor: "if (!terminalWork(work.status) || (terminalWork(nextStatus) && command.seq > lastTerminal)) status = nextStatus;", lines: 1 },
	{ file: "web/workstatus.js", anchor: "clearable: CLEARABLE.has(item.state),", lines: 1 },
];

/** Imports the modules the guards test from a mutant tree's src/ and web/ (runMutant runs it in the child process). */
export const load = async (src: string, root: string): Promise<Modules> => {
	const store = await import(join(src, "store.ts")) as typeof import("../../src/store.ts");
	const watch = await import(join(src, "work-watch.ts")) as typeof import("../../src/work-watch.ts");
	const status = await import(join(src, "work-status.ts")) as typeof import("../../src/work-status.ts");
	return { Store: store.Store, WorkWatcher: watch.WorkWatcher, WorkStatusFeed: status.WorkStatusFeed, WorkSlotError: status.WorkSlotError,
		WORK_SLOTS: status.WORK_SLOTS, ws: await import(join(root, "web/workstatus.js")) };
};
