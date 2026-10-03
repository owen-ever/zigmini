import { afterEach, expect, setSystemTime, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import type { SttProvider } from "../../src/adapters/voice/stt.ts";
import { Hub } from "../../src/hub.ts";
import type { ConversationActivity } from "../../src/protocol.ts";
import { Store, type WorkReport } from "../../src/store.ts";
import {
	CHILD_WAIT_HOLD_MS, CHILD_WAIT_MAX_MS, projectWorkStatus, RECENT_FINISHED_WORKS, WORK_SLOTS, WorkSlotError, type WorkStatusData, WorkStatusFeed,
} from "../../src/work-status.ts";

const dirs: string[] = [];
const stores: Store[] = [];
afterEach(() => {
	setSystemTime();
	for (const store of stores.splice(0)) store.close();
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function open(): Store {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-status-"));
	dirs.push(dir);
	const store = new Store(dir);
	stores.push(store);
	if (!store.getConversation("main")) store.createConversation("main", "main");
	return store;
}

let keys = 0;
/** Every create and report happens one second after the previous one, so start order is never a same-millisecond tie. */
function tick(): void {
	keys += 1;
	setSystemTime(new Date(Date.parse("2026-10-03T00:00:00.000Z") + keys * 1000));
}

function work(store: Store, title: string, conv = "main") {
	tick();
	return store.createWork({
		ownerConv: conv, title, goal: `secret goal ${title}`, cwd: "/secret/cwd", sessionPath: `/secret/sessions/${keys}.jsonl`,
		requestKey: `status-${keys}`, sourceSessionPath: "/secret/sessions/main.jsonl", payload: { instructions: "private instructions" },
	});
}

function report(store: Store, created: ReturnType<typeof work>, kind: WorkReport["kind"]): void {
	tick();
	store.recordWorkUpdate(created.work.id, { sourceKey: `r${keys}`, kind, commandSeq: created.command.seq, summary: kind, details: {} });
}

const idle = (): ConversationActivity => ({ main: false, works: 0, state: "idle", rev: 1 });

test("sessions and works map to display states, running first and finished last, with no private fields", () => {
	const store = open();
	store.createConversation("c2", "second");
	const running = work(store, "running work");
	report(store, running, "progress");
	const submitted = work(store, "submitted work", "c2");
	const asking = work(store, "asking work");
	report(store, asking, "question");
	const waiting = work(store, "waiting work");
	report(store, waiting, "waiting");
	const lost = work(store, "lost work");
	store.observeWork(lost.work.id, "unknown", "session_closed");
	const done = work(store, "done work");
	report(store, done, "completed");
	const broken = work(store, "broken work");
	report(store, broken, "failed");
	const stopped = work(store, "stopped work");
	report(store, stopped, "cancelled");
	const activity = {
		activity: (conv: string): ConversationActivity => conv === "main"
			? { main: true, works: 2, state: "busy", rev: 2 }
			: { main: false, works: 1, state: "unknown", rev: 3 },
	};

	const items = projectWorkStatus(store, activity);

	const byTitle = Object.fromEntries(items.map((item) => [item.title, item]));
	expect(byTitle.main).toMatchObject({ kind: "session", id: "main", conv: "main", state: "running" });
	expect(byTitle.second).toMatchObject({ kind: "session", id: "c2", conv: "c2", state: "unknown" });
	expect(byTitle["running work"]).toMatchObject({ kind: "work", id: running.work.id, conv: "main", state: "running" });
	expect(byTitle["submitted work"]).toMatchObject({ conv: "c2", state: "running" });
	expect(byTitle["asking work"]?.state).toBe("waiting_input");
	expect(byTitle["waiting work"]?.state).toBe("waiting");
	expect(byTitle["lost work"]?.state).toBe("unknown");
	expect(byTitle["done work"]?.state).toBe("completed");
	expect(byTitle["broken work"]?.state).toBe("failed");
	expect(byTitle["stopped work"]?.state).toBe("cancelled");
	const rank = ["running", "waiting_input", "waiting", "unknown", "idle", "finished"];
	const ranks = items.map((item) => rank.indexOf(["completed", "failed", "cancelled"].includes(item.state) ? "finished" : item.state));
	expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
	expect(items.slice(0, 3).map((item) => item.state)).toEqual(["running", "running", "running"]);
	for (const item of items) {
		const keys = ["conv", "id", "kind", "state", "title", "updatedAt"];
		expect(Object.keys(item).sort()).toEqual(item.kind === "work" ? [...keys, "reported"].sort() : keys);
	}
	const wire = JSON.stringify(items);
	for (const secret of ["secret", "private", "/sessions/"]) expect(wire).not.toContain(secret);
});

test("finished works keep only the most recent ones while unfinished works are never dropped", () => {
	const store = open();
	const finished = Array.from({ length: RECENT_FINISHED_WORKS + 3 }, (_, i) => work(store, `finished ${i}`));
	for (const created of finished) report(store, created, "completed");
	const open1 = work(store, "still running");
	report(store, open1, "progress");

	const items = projectWorkStatus(store, { activity: idle });

	const shownFinished = items.filter((item) => item.state === "completed");
	expect(shownFinished).toHaveLength(RECENT_FINISHED_WORKS);
	const oldestShown = shownFinished.at(-1)?.updatedAt ?? "";
	const hidden = finished.map((created) => store.getWork(created.work.id)).filter((w) => !shownFinished.some((item) => item.id === w?.id));
	for (const w of hidden) expect((w?.updatedAt ?? "") <= oldestShown).toBe(true);
	expect(items.some((item) => item.title === "still running")).toBe(true);
	expect(items.some((item) => item.kind === "session" && item.state === "idle")).toBe(true);
});

test("the feed publishes one frame per actual change with an increasing revision and coalesces triggers", async () => {
	const store = open();
	const published: WorkStatusData[] = [];
	const feed = new WorkStatusFeed(store, { activity: idle }, (data) => published.push(data));

	const first = feed.refresh();
	expect(published).toEqual([first]);
	expect(feed.refresh()).toBe(first);
	feed.schedule();
	feed.schedule();
	await Promise.resolve();
	expect(published).toHaveLength(1);

	const created = work(store, "new work");
	report(store, created, "progress");
	feed.schedule();
	feed.schedule();
	feed.schedule();
	await Promise.resolve();
	expect(published).toHaveLength(2);
	expect(published[1]?.rev).toBeGreaterThan(first.rev);
	expect(published[1]?.items.some((item) => item.id === created.work.id && item.state === "running")).toBe(true);

	report(store, created, "completed");
	const last = feed.refresh();
	expect(published).toHaveLength(3);
	expect(last.rev).toBeGreaterThan(published[1]?.rev ?? Infinity);
	expect(last.items.find((item) => item.id === created.work.id)?.state).toBe("completed");
});

const slotIds = (data: WorkStatusData) => data.slots.map((item) => item?.id ?? null);

test("started works fill six slots in start order, the rest wait as a count, and finished works keep their slots", () => {
	const store = open();
	store.createConversation("c2", "second");
	const old = work(store, "finished before the slots existed");
	report(store, old, "completed");
	const started = Array.from({ length: WORK_SLOTS + 2 }, (_, i) => work(store, `started ${i}`, i % 2 === 0 ? "main" : "c2"));
	const feed = new WorkStatusFeed(store, { activity: idle }, () => {});

	const first = feed.refresh();

	expect(first.slots).toHaveLength(WORK_SLOTS);
	expect(slotIds(first)).toEqual(started.slice(0, WORK_SLOTS).map((created) => created.work.id));
	expect(first.queued).toBe(2);
	expect(slotIds(first)).not.toContain(old.work.id);
	for (const item of first.slots) expect(Object.keys(item ?? {}).sort()).toEqual(["conv", "id", "kind", "reported", "state", "title", "updatedAt"]);

	report(store, started[2] as ReturnType<typeof work>, "completed");
	const done = feed.refresh();
	expect(slotIds(done)).toEqual(slotIds(first));
	expect(done.slots[2]?.state).toBe("completed");
	expect(done.queued).toBe(2);
});

test("clearing a finished work empties its slot for the next started work; unfinished works cannot be cleared", () => {
	const store = open();
	const published: WorkStatusData[] = [];
	const feed = new WorkStatusFeed(store, { activity: idle }, (data) => published.push(data));
	const a = work(store, "a");
	const b = work(store, "b");
	report(store, b, "question");
	const c = work(store, "c");
	feed.refresh();
	report(store, c, "completed");
	expect(slotIds(feed.refresh())).toEqual([a.work.id, b.work.id, c.work.id, null, null, null]);

	for (const created of [a, b]) {
		expect(() => feed.dismiss(created.work.id)).toThrow(new WorkSlotError("not_finished"));
	}
	expect(() => feed.dismiss("no-such-work")).toThrow(new WorkSlotError("not_in_slot"));
	const before = published.length;

	const cleared = feed.dismiss(c.work.id);

	expect(slotIds(cleared)).toEqual([a.work.id, b.work.id, null, null, null, null]);
	expect(published).toHaveLength(before + 1);
	expect(published.at(-1)).toBe(cleared);
	expect(() => feed.dismiss(c.work.id)).toThrow(new WorkSlotError("not_in_slot"));
	const d = work(store, "d");
	expect(slotIds(feed.refresh())).toEqual([a.work.id, b.work.id, d.work.id, null, null, null]);
});

test("a full board places queued works in start order as slots are cleared, and the slots survive a gateway restart", () => {
	const store = open();
	const feed = new WorkStatusFeed(store, { activity: idle }, () => {});
	const first = Array.from({ length: WORK_SLOTS }, (_, i) => work(store, `first ${i}`));
	feed.refresh();
	const late1 = work(store, "late 1");
	const late2 = work(store, "late 2");
	expect(feed.refresh().queued).toBe(2);
	for (const created of [first[4], first[1]] as ReturnType<typeof work>[]) report(store, created, "completed");

	const afterFirst = feed.dismiss((first[4] as ReturnType<typeof work>).work.id);
	expect(afterFirst.slots[4]?.id).toBe(late1.work.id);
	expect(afterFirst.queued).toBe(1);
	const afterSecond = feed.dismiss((first[1] as ReturnType<typeof work>).work.id);
	expect(afterSecond.slots[1]?.id).toBe(late2.work.id);
	expect(afterSecond.queued).toBe(0);

	const restarted = new WorkStatusFeed(store, { activity: idle }, () => {});
	expect(slotIds(restarted.refresh())).toEqual(slotIds(afterSecond));
});

test("a work's reported rises when main publishes its report to the user, never for received or observation updates", () => {
	const store = open();
	const feed = new WorkStatusFeed(store, { activity: idle }, () => {});
	const a = work(store, "a");
	const b = work(store, "b");
	const reportedOf = (data: WorkStatusData, id: string) => ({
		slot: data.slots.find((item) => item?.id === id)?.reported,
		item: data.items.find((item) => item.id === id)?.reported,
	});
	expect(reportedOf(feed.refresh(), a.work.id)).toEqual({ slot: 0, item: 0 });

	report(store, a, "progress");
	expect(reportedOf(feed.refresh(), a.work.id)).toEqual({ slot: 0, item: 0 });
	const progress = store.unreportedWorkUpdates("main").find((update) => update.workId === a.work.id && update.kind === "progress");
	if (!progress) throw new Error("progress update missing");
	const [event] = store.publishWorkUpdates("main", [progress.id], "a progress");
	const published = feed.refresh();
	expect(reportedOf(published, a.work.id)).toEqual({ slot: event?.seq, item: event?.seq });
	expect(reportedOf(published, b.work.id)).toEqual({ slot: 0, item: 0 });

	store.observeWork(b.work.id, "unknown", "session_closed");
	const observation = store.listWorkUpdates(b.work.id).find((update) => update.kind === "observation");
	if (observation?.kind !== "observation") throw new Error("observation update missing");
	store.publishWorkUpdates("main", [observation.id], "b state");
	expect(reportedOf(feed.refresh(), b.work.id)).toEqual({ slot: 0, item: 0 });
});

test("a work flipping between running and runtime_not_running while it waits on sub-tasks stays one quiet sub-task wait", () => {
	const store = open();
	const published: WorkStatusData[] = [];
	const feed = new WorkStatusFeed(store, { activity: idle }, (data) => published.push(data));
	const parent = work(store, "parent");
	report(store, parent, "progress");
	const reportedAt = store.getWork(parent.work.id)?.updatedAt;
	const lost = work(store, "lost");
	tick();
	store.observeWork(lost.work.id, "unknown", "session_closed");
	const shown = (data: WorkStatusData, id: string) => {
		const item = data.slots.find((slot) => slot?.id === id);
		return { state: item?.state, waitingFor: item?.waitingFor, updatedAt: item?.updatedAt };
	};

	tick();
	store.observeWork(parent.work.id, "unknown", "runtime_not_running");
	const waiting = feed.refresh();
	expect(shown(waiting, parent.work.id)).toEqual({ state: "waiting", waitingFor: "children", updatedAt: reportedAt });
	expect(shown(waiting, lost.work.id)).toMatchObject({ state: "unknown", waitingFor: undefined });
	const frames = published.length;

	// A sub-task result wakes the work briefly, then its turn ends again: the board does not change.
	tick();
	store.observeWork(parent.work.id, "running", "agent_start");
	expect(shown(feed.refresh(), parent.work.id)).toEqual({ state: "waiting", waitingFor: "children", updatedAt: reportedAt });
	tick();
	store.observeWork(parent.work.id, "unknown", "runtime_not_running");
	tick();
	store.observeWork(parent.work.id, "running", "streaming_state");
	feed.refresh();
	expect(published).toHaveLength(frames);

	// A run longer than the hold is real work again.
	setSystemTime(new Date(Date.now() + CHILD_WAIT_HOLD_MS + 1000));
	expect(shown(feed.refresh(), parent.work.id)).toMatchObject({ state: "running", waitingFor: undefined });

	// So is a run that reports progress.
	tick();
	store.observeWork(parent.work.id, "unknown", "runtime_not_running");
	tick();
	store.observeWork(parent.work.id, "running", "agent_start");
	expect(shown(feed.refresh(), parent.work.id).waitingFor).toBe("children");
	report(store, parent, "progress");
	expect(shown(feed.refresh(), parent.work.id)).toMatchObject({ state: "running", waitingFor: undefined });
});

test("works whose runtime stopped long ago leave the sub-task wait: recorded results and cancels finish, the rest show unknown", () => {
	const store = open();
	const feed = new WorkStatusFeed(store, { activity: idle }, () => {});
	const command = (created: ReturnType<typeof work>, kind: "instruct" | "cancel") => {
		tick();
		return store.addWorkCommand(created.work.id, {
			kind, requestKey: `command-${keys}`, sourceSessionPath: "/secret/sessions/main.jsonl",
			payload: kind === "cancel" ? { reason: "stop", mode: "cooperative" } : { instructions: "more" },
		});
	};
	const observe = (created: ReturnType<typeof work>, status: "running" | "unknown", reason: string) => {
		tick();
		store.observeWork(created.work.id, status, reason);
	};
	// Cancelled report for an older command, then a cancel command; the runtime then stopped (320ae4df).
	const cancelled = work(store, "cancelled");
	command(cancelled, "instruct");
	tick();
	store.recordWorkUpdate(cancelled.work.id, { sourceKey: `r${keys}`, kind: "cancelled", commandSeq: 1, summary: "stopped", details: {} });
	command(cancelled, "cancel");
	observe(cancelled, "running", "agent_start");
	observe(cancelled, "unknown", "runtime_not_running");
	// Completed, then one more command that drew no report (0679f605, 9f1a5700).
	const completed = work(store, "completed");
	report(store, completed, "completed");
	command(completed, "instruct");
	observe(completed, "running", "agent_start");
	observe(completed, "unknown", "runtime_not_running");
	// Completed, then a command still waiting to be sent (9368a061).
	const pending = work(store, "pending");
	report(store, pending, "completed");
	command(pending, "instruct");
	// Cut off mid-run, then cancelled while the runtime was gone (09740f57).
	const cutOff = work(store, "cut off");
	report(store, cutOff, "progress");
	observe(cutOff, "unknown", "omo_disconnected");
	command(cutOff, "cancel");
	// Stopped with no result and no cancel.
	const stale = work(store, "stale");
	report(store, stale, "progress");
	observe(stale, "unknown", "runtime_not_running");
	// Running again with no report yet (57ffea16).
	const quiet = work(store, "quiet");
	observe(quiet, "unknown", "runtime_not_running");
	observe(quiet, "running", "agent_start");
	const next = work(store, "next");
	report(store, next, "progress");
	const ids = [cancelled, completed, pending, cutOff, stale, quiet].map((created) => created.work.id);
	const shown = (data: WorkStatusData) => data.slots.map((item) => item && { state: item.state, waitingFor: item.waitingFor });

	const early = feed.refresh();
	expect(early.slots.map((item) => item?.id)).toEqual(ids);
	expect(early.queued).toBe(1);
	expect(shown(early)).toEqual([
		{ state: "waiting", waitingFor: "children" }, { state: "waiting", waitingFor: "children" }, { state: "running", waitingFor: undefined },
		{ state: "unknown", waitingFor: undefined }, { state: "waiting", waitingFor: "children" }, { state: "waiting", waitingFor: "children" },
	]);
	expect(() => feed.dismiss(cancelled.work.id)).toThrow(WorkSlotError);

	// A run longer than the short hold is running, with or without reports.
	setSystemTime(new Date(Date.now() + CHILD_WAIT_HOLD_MS + 1000));
	expect(shown(feed.refresh())[5]).toEqual({ state: "running", waitingFor: undefined });

	setSystemTime(new Date(Date.now() + CHILD_WAIT_MAX_MS));
	const late = feed.refresh();
	expect(shown(late)).toEqual([
		{ state: "cancelled", waitingFor: undefined }, { state: "completed", waitingFor: undefined }, { state: "completed", waitingFor: undefined },
		{ state: "cancelled", waitingFor: undefined }, { state: "unknown", waitingFor: undefined }, { state: "running", waitingFor: undefined },
	]);
	// The store keeps what the runtime reported; only the board reads it as finished.
	expect(store.getWork(cancelled.work.id)?.status).toBe("unknown");
	expect(store.getWork(pending.work.id)?.status).toBe("submitted");

	expect(() => feed.dismiss(stale.work.id)).toThrow(WorkSlotError);
	expect(feed.dismiss(cancelled.work.id).slots[0]?.id).toBe(next.work.id);
	for (const created of [completed, pending, cutOff]) feed.dismiss(created.work.id);
	const cleared = feed.refresh();
	expect(cleared.slots.map((item) => item?.id ?? null)).toEqual([next.work.id, null, null, null, stale.work.id, quiet.work.id]);

	// A cleared work that runs again comes back: first as the short wake hold, then running.
	store.observeWork(completed.work.id, "running", "agent_start");
	const revived = (data: WorkStatusData) => data.slots.find((item) => item?.id === completed.work.id);
	expect(revived(feed.refresh())).toMatchObject({ state: "waiting", waitingFor: "children" });
	setSystemTime(new Date(Date.now() + CHILD_WAIT_HOLD_MS + 1000));
	expect(revived(feed.refresh())).toMatchObject({ state: "running" });
});

test("a real Hub reports its main session as unknown until activity recovery completes, then idle", async () => {
	const store = open();
	const stt: SttProvider = { name: "fake", transcribe: async () => "" };
	const hub = new Hub(store, new DialogGate(60_000), stt, { cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" }, () => {});
	expect(projectWorkStatus(store, hub).find((item) => item.id === "main")?.state).toBe("unknown");

	const recovery = await hub.onOmoStatus("ready");
	if (recovery === null) throw new Error("activity_recovery_failed");
	expect(hub.finishActivityRecovery(recovery)).toBe(true);

	expect(projectWorkStatus(store, hub).find((item) => item.id === "main")).toMatchObject({ kind: "session", state: "idle" });
});
