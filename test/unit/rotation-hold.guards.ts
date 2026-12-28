import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RotationBlocker } from "../../src/hub.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 72 proposals 2 and 5: a cancel the work watcher confirmed stopped is stored as cancelled and
// stops holding main session rotation; the rotation holds are listed in one place and logged once after six hours.
// They take the modules as parameters so the mutation run can execute them against a mutated copy of src/.
// node:assert is used so a killed mutant does not fail the test.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly watch: typeof import("../../src/work-watch.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/store.ts", anchor: "closeStoppedCancel(workId: string, commandSeq: number)" },
	{ file: "src/work-watch.ts", anchor: "// Bug 72: a cancel confirmed stopped", lines: 7 },
	// The main-turn, dialog and question lines only split the old condition; the existing hub rotation tests cover them.
	{ file: "src/hub.ts", anchor: "for (const work of this.workSummary(conv)) {", lines: 4 },
	{ file: "src/hub.ts", anchor: "for (const decision of page.decisions) {", lines: 3 },
	{ file: "src/hub.ts", anchor: "private rotationHolds(conv: string)" },
	{ file: "src/hub.ts", anchor: "private trackRotationHold(conv: string" },
	{ file: "src/hub.ts", anchor: "rotationStatus(): Record<string, RotationStatus>" },
];

const MIN = 60_000;
const HOUR = 60 * MIN;
let seq = 0;

function rig(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-rotation-hold-"));
	const store = new m.store.Store(dir);
	let offset = 0;
	const base = Date.now();
	const clock = () => base + offset;
	const changed = { count: 0 };
	const watcher = new m.watch.WorkWatcher(store, {
		requestStatus() {},
		alerted() {},
		changed() { changed.count += 1; },
	}, m.watch.DEFAULT_WATCH, clock);
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: join(dir, "sessions"), permissionPreset: "read-only", sttLanguage: "ko", now: clock }, () => {});
	const omo = {
		command: async (type: string) => type === "list_sessions" ? { sessions: [] } : {},
		send() {},
	};
	hub.attachOmo(omo as never);
	hub.onOmoStatus("ready");
	store.setThread("main", join(dir, "sessions", "zgw-main.jsonl"));
	watcher.resume();
	const start = () => {
		seq += 1;
		const created = store.createWork({
			ownerConv: "main", title: "work", goal: "goal", cwd: "/work", sessionPath: `/sessions/w${seq}.jsonl`,
			requestKey: `start-${seq}`, sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "do it" },
		});
		store.setWorkCommandDelivery(created.command.id, "accepted");
		return created.work.id;
	};
	const cancel = (workId: string, delivery: "accepted" | "pending" = "accepted") => {
		seq += 1;
		const command = store.addWorkCommand(workId, { kind: "cancel", requestKey: `cancel-${seq}`, sourceSessionPath: "/sessions/main.jsonl", payload: { reason: "stop", mode: "interrupt" } });
		if (delivery === "accepted") store.setWorkCommandDelivery(command.id, "accepted");
		return command;
	};
	const event = (workId: string, type: string) => watcher.observe(workId, { type, sessionId: "s" } as never);
	const advance = (ms: number) => { offset += ms; };
	const main = () => {
		const status = hub.rotationStatus().main;
		ok(status, "main is rotatable");
		return status;
	};
	// Bugs 72/86: works, reports and decisions no longer hold rotation, but the full list still holds a maintenance hold.
	const gatewayWork = () => (hub as unknown as { rotationBlockers(conv: string): RotationBlocker[] }).rotationBlockers("main");
	const turn = (running: boolean) => { (hub as unknown as { rt(conv: string): { running: boolean } }).rt("main").running = running; };
	const cleanup = () => {
		watcher.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	};
	return { store, watcher, hub, changed, start, cancel, event, advance, main, gatewayWork, turn, cleanup };
}

async function withRig(m: Modules, run: (t: ReturnType<typeof rig>) => void | Promise<void>): Promise<void> {
	const t = rig(m);
	try {
		await run(t);
	} finally {
		t.cleanup();
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-rotation-status-lists-main-turns-and-main-questions-but-not-works", run: (m) => withRig(m, (t) => {
		const id = t.start();
		const questions = (t.hub as unknown as { questions: Map<string, { scope: string }> }).questions;
		questions.set("q-main", { scope: "conv:main" });
		t.turn(true);
		deepStrictEqual(t.main().blockers, [{ kind: "main_turn", state: "running" }, { kind: "question", id: "q-main" }]);
		ok(t.gatewayWork().some((b) => b.kind === "work" && b.id === id), "the work is still gateway work");
		t.turn(false);
		deepStrictEqual(t.main(), { blocked: true, blockedSince: null, blockers: [{ kind: "question", id: "q-main" }] }, "one hold is enough");
		questions.delete("q-main");
		deepStrictEqual(t.main(), { blocked: false, blockedSince: null, blockers: [] });
		const recoveries = Reflect.get(t.hub, "closeRecoveries");
		ok(recoveries instanceof Map);
		recoveries.set("main", { attempts: 1, exhausted: false });
		deepStrictEqual(t.main().closeRecovery, { state: "recovering", attempts: 1, maxAttempts: 3 });
		recoveries.set("main", { attempts: 3, exhausted: true });
		deepStrictEqual(t.main().closeRecovery, { state: "exhausted", attempts: 3, maxAttempts: 3 });
	}) },
	{ name: "a-cancel-confirmed-stopped-is-stored-cancelled-and-stops-holding-rotation", run: (m) => withRig(m, (t) => {
		const id = t.start();
		t.event(id, "agent_start");
		// Usage leak 14: a cancel closes the work only with a known child count of zero.
		t.watcher.observe(id, { type: "extension_event", sessionId: "s", name: "omo.task.updated", data: { parent_session_id: "p", tasks: [{ task_id: "st_0", status: "completed" }] } } as never);
		const command = t.cancel(id);
		t.event(id, "agent_settled");
		t.watcher.evaluate();
		strictEqual(t.store.getWork(id)?.status, "submitted", "settling: nothing is stored yet");
		deepStrictEqual(t.gatewayWork(), [{ kind: "work", id, state: "submitted" }]);
		strictEqual(t.main().blocked, false, "an open work does not hold rotation");
		t.advance(6 * HOUR);
		t.watcher.evaluate();
		strictEqual(t.store.getWork(id)?.status, "submitted", "time alone never closes the cancel (agent isolation todo 18)");
		// Work 0f5a41be: main is told once that the cancel is not confirmed.
		const told = t.store.unreportedWorkUpdates("main").map((update) => update.sourceKey);
		deepStrictEqual(told, [`watch:stall:${id}:cancel:${command.id}`]);
		t.store.recordWorkUpdate(id, { sourceKey: `owned-stop:${command.id}`, kind: "observation", commandSeq: command.seq, summary: "owned_stop_received",
			details: { stopped: [], failed: [] } });
		t.watcher.evaluate();
		strictEqual(t.store.getWork(id)?.status, "submitted", "a receipt alone is not the state read after it");
		const before = t.changed.count;
		t.watcher.lifecycle(id, { state: "done", waitingOn: { children: 0, background: [], human: [] } });
		t.watcher.evaluate();
		const work = t.store.getWork(id);
		strictEqual(work?.status, "cancelled");
		strictEqual(work?.statusReason, "cancel_stopped");
		ok(t.changed.count > before, "the board is refreshed");
		const observation = t.store["listWorkUpdates"](id).find((update) => update.sourceKey === `cancel-stopped:${command.id}`);
		strictEqual(observation?.kind, "observation");
		strictEqual(observation?.commandSeq, command.seq);
		deepStrictEqual(t.store.unreportedWorkUpdates("main").map((update) => update.sourceKey), told, "closing does not wake main");
		deepStrictEqual(t.gatewayWork().map((b) => b.kind), ["work_update"], "the work is gone; what main was told about it stays until main reads it");
	}) },
	{ name: "only-the-latest-accepted-cancel-of-an-unfinished-work-closes-it", run: (m) => withRig(m, (t) => {
		const id = t.start();
		strictEqual(t.store.closeStoppedCancel(id, 1), null, "the latest command is not a cancel");
		const pending = t.cancel(id, "pending");
		strictEqual(t.store.closeStoppedCancel(id, pending.seq), null, "the cancel is not accepted");
		t.store.setWorkCommandDelivery(pending.id, "accepted");
		strictEqual(t.store.closeStoppedCancel(id, pending.seq - 1), null, "an older command");
		strictEqual(t.store.closeStoppedCancel("missing", pending.seq), null, "an unknown work");
		strictEqual(t.store.getWork(id)?.status, "submitted");
		strictEqual(t.store.closeStoppedCancel(id, pending.seq)?.status, "cancelled");
		strictEqual(t.store.closeStoppedCancel(id, pending.seq), null, "a finished work is not closed again");
		t.store.recordWorkUpdate(id, { sourceKey: "late", kind: "failed", commandSeq: pending.seq, summary: "cleanup failed", details: {} });
		strictEqual(t.store.getWork(id)?.status, "failed", "a late report on the cancel still sets the final state");
	}) },
	{ name: "a-live-or-unconfirmed-work-keeps-holding-rotation", run: (m) => withRig(m, (t) => {
		const running = t.start();
		t.event(running, "agent_start");
		const streaming = t.start();
		t.event(streaming, "agent_start");
		t.cancel(streaming);
		const unobserved = t.start();
		t.cancel(unobserved);
		t.advance(6 * HOUR);
		t.watcher.evaluate();
		for (const id of [running, streaming, unobserved]) strictEqual(t.store.getWork(id)?.status, "submitted", id);
		deepStrictEqual(t.gatewayWork().filter((b) => b.kind === "work").map((b) => b.id).sort(), [running, streaming, unobserved].sort());
	}) },
	{ name: "the-rotation-status-lists-each-holding-condition", run: (m) => withRig(m, (t) => {
		const id = t.start();
		t.store.observeWork(id, "unknown", "interrupt_unconfirmed");
		const update = t.store.recordWorkUpdate(id, { sourceKey: "report", kind: "progress", commandSeq: 1, summary: "half way", details: {} });
		const decision = t.store.createDecision({ ownerConv: "main", scope: `work:${id}`, workId: id, sourceSessionPath: "/sessions/w.jsonl",
			sourceRequestId: "q1", method: "select", payload: { title: "Which?", options: ["A"] }, bindingState: "live" });
		const other = t.store.createDecision({ ownerConv: "elsewhere", scope: "conv:elsewhere", workId: null, sourceSessionPath: null,
			sourceRequestId: "q2", method: "select", payload: { title: "Other?", options: ["A"] }, bindingState: "live" });
		ok(other);
		deepStrictEqual(t.main(), { blocked: false, blockedSince: null, blockers: [] }, "none of them holds rotation");
		deepStrictEqual(t.gatewayWork(), [
			{ kind: "work", id, state: "running", reason: "half way" },
			{ kind: "work_update", id: update.id, workId: id, state: "progress" },
			{ kind: "decision", id: decision.id, state: "pending" },
		]);
		t.store.recordWorkUpdate(id, { sourceKey: "done", kind: "failed", commandSeq: 1, summary: "gave up", details: {} });
		deepStrictEqual(t.gatewayWork().map((b) => b.kind), ["work_update", "work_update"], "a failed work and its closed decision are gone; its reports stay");
	}) },
	{ name: "a-hold-is-logged-once-after-six-hours-and-forgotten-when-it-clears", run: async (m) => {
		const lines: string[] = [];
		const original = console.error;
		console.error = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
		try {
			await withRig(m, async (t) => {
				t.start();
				t.turn(true);
				await t.hub.sweepSessions();
				const since = t.main().blockedSince;
				ok(since !== null, "the first sweep records the start of the hold");
				t.advance(m.hub.ROTATION_HELD_LOG_MS - 1);
				await t.hub.sweepSessions();
				deepStrictEqual(lines, [], "not before six hours");
				t.advance(1);
				await t.hub.sweepSessions();
				t.advance(HOUR);
				await t.hub.sweepSessions();
				deepStrictEqual(lines, ["session rotation held 6h (main): main_turn:running"]);
				strictEqual(t.main().blockedSince, since, "the hold keeps its start");
				t.turn(false);
				deepStrictEqual(t.main(), { blocked: false, blockedSince: null, blockers: [] }, "cleared before the next sweep");
				await t.hub.sweepSessions();
				deepStrictEqual(t.main(), { blocked: false, blockedSince: null, blockers: [] });
				t.advance(MIN);
				t.turn(true);
				await t.hub.sweepSessions();
				const restarted = t.main().blockedSince;
				ok(restarted !== null && restarted > since, "a new hold has its own start");
				t.advance(m.hub.ROTATION_HELD_LOG_MS - 1);
				await t.hub.sweepSessions();
				strictEqual(lines.length, 1, "the new hold waits its own six hours");
				t.advance(1);
				await t.hub.sweepSessions();
				deepStrictEqual(lines.slice(1), ["session rotation held 6h (main): main_turn:running"]);
			});
		} finally {
			console.error = original;
		}
	} },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")),
	watch: await import(join(src, "work-watch.ts")),
	hub: await import(join(src, "hub.ts")),
	approvals: await import(join(src, "approvals.ts")),
}) as Modules;
