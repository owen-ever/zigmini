import { afterEach, expect, setSystemTime, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { HeavyHolder, HeavySnapshot, HeavyWait } from "../../src/heavy-slots.ts";
import { type CapacityLack, type CapacityReason, writeCapacity } from "../../src/heavy-capacity.ts";
import { appendDuration, commandKey, DURATIONS_FILE, runOrderName, writeRunOrder, writeWorkOrder } from "../../src/heavy-schedule.ts";
import { heavySwitchFile } from "../../src/heavy-switch.ts";
import { writeVoiceSetting } from "../../src/voice-setting.ts";
import { DialogGate } from "../../src/approvals.ts";
import type { SttProvider } from "../../src/adapters/voice/stt.ts";
import { Hub } from "../../src/hub.ts";
import type { ConversationActivity } from "../../src/protocol.ts";
import { Store, type WorkReport } from "../../src/store.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import {
	projectWorkStatus, RECENT_FINISHED_WORKS, WORK_SLOTS, WorkSlotError, type WorkStatusData, WorkStatusFeed,
} from "../../src/work-status.ts";
import { DEFAULT_WATCH, WorkWatcher } from "../../src/work-watch.ts";

const dirs: string[] = [];
const stores: Store[] = [];
const watchers: WorkWatcher[] = [];
afterEach(() => {
	setSystemTime();
	for (const watcher of watchers.splice(0)) watcher.stop();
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
	// A question waits only through an open inbox decision (bug 24).
	if (kind === "question") store.createDecision({ ownerConv: created.work.ownerConv, scope: `work:${created.work.id}`, workId: created.work.id,
		sourceSessionPath: created.work.sessionPath, sourceRequestId: `q${keys}`, method: "select", payload: { title: "Which?", options: ["A"] }, bindingState: "live" });
	store.recordWorkUpdate(created.work.id, { sourceKey: `r${keys}`, kind, commandSeq: created.command.seq, summary: kind, details: {} });
}

const idle = (): ConversationActivity => ({ main: false, works: 0, state: "idle", rev: 1 });

/** The board's judge. Not ready (no OMO), it shows each work's stored state. */
function judge(store: Store, ready = false): WorkWatcher {
	const watcher = new WorkWatcher(store, { requestStatus: () => {}, alerted: () => {}, changed: () => {} });
	watchers.push(watcher);
	if (ready) watcher.resume();
	return watcher;
}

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

	const items = projectWorkStatus(store, activity, judge(store));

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

	const items = projectWorkStatus(store, { activity: idle }, judge(store));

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
	const feed = new WorkStatusFeed(store, { activity: idle }, judge(store), (data) => published.push(data));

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

test("empty heavy source does not change the serialized board", () => {
	const store = open();
	work(store, "ordinary work");
	const activity = { activity: idle };
	const watcher = judge(store);
	const baseline = new WorkStatusFeed(store, activity, watcher, () => {}).refresh();
	const empty = new WorkStatusFeed(store, activity, watcher, () => {}, () => ({ holders: [], waiting: [], ended: [] })).refresh();
	expect(JSON.stringify(empty)).toBe(JSON.stringify(baseline));
	expect(empty.items.every((item) => !Object.hasOwn(item, "heavy"))).toBe(true);
	expect(empty.slots[0]).not.toHaveProperty("heavy");
});

test("heavy use reaches both work projections and the main card but not unowned commands", () => {
	const store = open();
	store.setThread("main", "/secret/sessions/main.jsonl");
	const { work: created } = work(store, "slot owner");
	const { work: unrelated } = work(store, "ordinary work");
	const session = basename(created.sessionPath);
	const startedAt = "2026-12-03T00:00:00.000Z";
	// Bug 653: the held command waited 10 minutes for its slot; the card shows when it began.
	const claimedAt = "2026-12-03T00:10:00.000Z";
	let snapshot: HeavySnapshot = {
		holders: [
			{ pid: 49787, kind: "test", slots: ["test-1", "total-1"], command: "bun test", startedAt, session, root: null, claimedAt, deadline: "2026-12-03T01:30:00.000Z", inputChangedAt: null },
			{ pid: 49788, kind: "android", slots: ["android-1"], command: "unowned command", startedAt, session: "unknown.jsonl", root: null, claimedAt: null, deadline: null, inputChangedAt: null },
		],
		// Work 567c0b80: an ended run of the session is for the work watcher; the card shows only holding and waiting.
		ended: [{ pid: 49792, kind: "android", command: "ended command", startedAt, session, root: null, endedAt: startedAt, exitCode: 0, signal: null,
			timedOut: false, limitMs: 60_000 }],
		waiting: [
			{ pid: 49789, kind: "mutation", command: "bun run mutation", startedAt, session, root: null },
			{ pid: 49790, kind: "omo-check", command: "bun run check", startedAt, session: "main.jsonl", root: null },
			{ pid: 49791, kind: "test", command: "missing session command", startedAt, session: null, root: null },
		],
	};
	const feed = new WorkStatusFeed(store, { activity: idle }, judge(store), () => {}, () => snapshot);
	const frame = feed.refresh();
	const owned = {
		holding: [{ kind: "test", slots: ["test-1", "total-1"], command: "bun test", startedAt: claimedAt }],
		waiting: [{ kind: "mutation", command: "bun run mutation", startedAt }],
	};
	expect(frame.items.find(({ id }) => id === created.id)?.heavy).toEqual(owned);
	expect(frame.slots.find((item) => item?.id === created.id)?.heavy).toEqual(owned);
	expect(frame.items.find(({ kind }) => kind === "session")?.heavy).toEqual({
		holding: [], waiting: [{ kind: "omo-check", command: "bun run check", startedAt }],
	});
	expect(frame.items.find(({ id }) => id === unrelated.id)).not.toHaveProperty("heavy");
	expect(frame).not.toHaveProperty("heavy");
	const wire = JSON.stringify(frame);
	for (const hidden of ["/secret/sessions", ".jsonl", '"pid"', "49787", "unowned command", "missing session command", "ended command", "claimedAt", "deadline", "endedAt"]) {
		expect(wire).not.toContain(hidden);
	}
	snapshot = { holders: [], waiting: [], ended: snapshot.ended };
	const cleared = feed.refresh();
	expect(cleared.rev).toBe(frame.rev + 1);
	expect(cleared.items.every((item) => !Object.hasOwn(item, "heavy"))).toBe(true);
});

test("bug 558: a sub-task's heavy use shows on the card of the work or main session at the root of its session", () => {
	const store = open();
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-status-sessions-"));
	dirs.push(dir);
	const file = (name: string, id: string) => {
		const path = join(dir, name);
		writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-12-06T00:00:00.000Z" })}\n`);
		return path;
	};
	store.setThread("main", file("main.jsonl", "main-id"));
	tick();
	const { work: owner } = store.createWork({
		ownerConv: "main", title: "parent work", goal: "g", cwd: "/secret/cwd", sessionPath: file("zgw-work-a.jsonl", "work-id"),
		requestKey: "status-root", sourceSessionPath: "/secret/sessions/main.jsonl", payload: { instructions: "i" },
	});
	const { work: unreadable } = work(store, "work whose session file is missing");
	const startedAt = "2026-12-06T09:30:00.000Z";
	const claimedAt = "2026-12-06T09:40:00.000Z";
	const child = "2026-12-05T12-42-24.752Z_f1739909.jsonl";
	const snapshot: HeavySnapshot = {
		holders: [
			{ pid: 1, kind: "mutation", slots: ["mutation-1", "total-1", "total-2"], command: "bun run test:mutation", startedAt, session: child, root: "work-id", claimedAt, deadline: "2026-12-06T11:10:00.000Z", inputChangedAt: null },
		],
		ended: [],
		waiting: [
			{ pid: 2, kind: "test", command: "main child test", startedAt, session: "main-child.jsonl", root: "main-id" },
			{ pid: 3, kind: "test", command: "own test", startedAt, session: "zgw-work-a.jsonl", root: null },
			{ pid: 4, kind: "android", command: "stranger", startedAt, session: "zgw-work-a.jsonl", root: "someone-else" },
		],
	};
	const frame = new WorkStatusFeed(store, { activity: idle }, judge(store), () => {}, () => snapshot).refresh();
	const owned = {
		holding: [{ kind: "mutation", slots: ["mutation-1", "total-1", "total-2"], command: "bun run test:mutation", startedAt: claimedAt }],
		waiting: [{ kind: "test", command: "own test", startedAt }],
	};
	expect(frame.items.find(({ id }) => id === owner.id)?.heavy).toEqual(owned);
	expect(frame.slots.find((item) => item?.id === owner.id)?.heavy).toEqual(owned);
	expect(frame.items.find(({ kind }) => kind === "session")?.heavy).toEqual({ holding: [], waiting: [{ kind: "test", command: "main child test", startedAt }] });
	expect(frame.items.find(({ id }) => id === unreadable.id)).not.toHaveProperty("heavy");
	for (const hidden of ["work-id", "main-id", "someone-else", child, "stranger"]) expect(JSON.stringify(frame)).not.toContain(hidden);
});

test("started works fill six slots in start order, the rest wait as a count, and finished works keep their slots", () => {
	const store = open();
	store.createConversation("c2", "second");
	const old = work(store, "finished before the slots existed");
	report(store, old, "completed");
	const started = Array.from({ length: WORK_SLOTS + 2 }, (_, i) => work(store, `started ${i}`, i % 2 === 0 ? "main" : "c2"));
	const feed = new WorkStatusFeed(store, { activity: idle }, judge(store), () => {});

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
	const feed = new WorkStatusFeed(store, { activity: idle }, judge(store), (data) => published.push(data));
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
	const feed = new WorkStatusFeed(store, { activity: idle }, judge(store), () => {});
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

	const restarted = new WorkStatusFeed(store, { activity: idle }, judge(store), () => {});
	expect(slotIds(restarted.refresh())).toEqual(slotIds(afterSecond));
});

test("a work's reported rises when main publishes its report to the user, never for received or observation updates", () => {
	const store = open();
	const feed = new WorkStatusFeed(store, { activity: idle }, judge(store), () => {});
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
	const observation = store["listWorkUpdates"](b.work.id).find((update) => update.kind === "observation");
	if (observation?.kind !== "observation") throw new Error("observation update missing");
	store.publishWorkUpdates("main", [observation.id], "b state");
	expect(reportedOf(feed.refresh(), b.work.id)).toEqual({ slot: 0, item: 0 });
});

test("bug 765: a work that stopped before it finished is unresponsive with stopped, so an older app still shows its card", () => {
	const store = open();
	const watcher = judge(store, true);
	const feed = new WorkStatusFeed(store, { activity: idle }, watcher, () => {});
	const { work: { id }, command } = work(store, "stopped");
	store.setWorkCommandDelivery(command.id, "accepted");
	for (const type of ["agent_start", "agent_settled"]) watcher.observe(id, { type, sessionId: "s" } as OmoEvent);
	watcher.lifecycle(id, { state: "done", waitingOn: { children: 0, background: [] } });
	store.recordWorkUpdate(id, { sourceKey: "report", kind: "progress", commandSeq: command.seq, summary: "Fixing the screen", details: {} });
	setSystemTime(new Date(Date.now() + DEFAULT_WATCH.stallMs));
	expect(feed.refresh().slots.find((item) => item?.id === id)).toMatchObject({ state: "unresponsive", stopped: true, note: "Stopped 10 min ago. Last report: Fixing the screen" });
});

test("the board shows the watcher's verdicts: unresponsive and broken carry their reason, neither can be cleared, and a run brings it back", () => {
	const store = open();
	const watcher = judge(store, true);
	const feed = new WorkStatusFeed(store, { activity: idle }, watcher, () => {});
	const stuck = work(store, "stuck");
	store.setWorkCommandDelivery(stuck.command.id, "accepted");
	const id = stuck.work.id;
	const event = (type: string) => watcher.observe(id, { type, sessionId: "s" } as OmoEvent);
	const slot = (data: WorkStatusData) => data.slots.find((item) => item?.id === id);
	event("agent_start");
	expect(slot(feed.refresh())).toMatchObject({ state: "running" });
	expect(slot(feed.refresh())).not.toHaveProperty("note");

	setSystemTime(new Date(Date.now() + DEFAULT_WATCH.unresponsiveMs + 1000));
	const quietSince = new Date(Date.now() - DEFAULT_WATCH.unresponsiveMs - 1000).toISOString();
	expect(slot(feed.refresh())).toEqual({
		kind: "work", id, conv: "main", title: "stuck", reported: 0, state: "unresponsive", updatedAt: quietSince, note: "Running, but no record for 10 min",
	});
	expect(() => feed.dismiss(id)).toThrow(new WorkSlotError("not_finished"));

	setSystemTime(new Date(Date.now() + DEFAULT_WATCH.brokenAfterMs));
	expect(slot(feed.refresh())).toMatchObject({ state: "broken", note: "No activity for over 30 min" });
	expect(feed.refresh().items.find((item) => item.id === id)?.state).toBe("broken");
	// Bug 597: a broken card stays until the work moves on; the operator answers the gateway's card instead.
	expect(() => feed.dismiss(id)).toThrow(new WorkSlotError("broken"));
	expect(slot(feed.refresh())).toMatchObject({ state: "broken" });
	expect(store.getWork(id)?.status).toBe("submitted");

	event("message_update");
	expect(slot(feed.refresh())).toMatchObject({ state: "running" });
});

test("a work waiting on running sub-tasks is one quiet 하위 작업 대기 on the board, short wakes included", () => {
	const store = open();
	const watcher = judge(store, true);
	const published: WorkStatusData[] = [];
	const feed = new WorkStatusFeed(store, { activity: idle }, watcher, (data) => published.push(data));
	const parent = work(store, "parent");
	store.setWorkCommandDelivery(parent.command.id, "accepted");
	const id = parent.work.id;
	const event = (type: string, fields: Record<string, unknown> = {}) => watcher.observe(id, { type, sessionId: "s", ...fields } as OmoEvent);
	const tasks = (status: string) => event("extension_event", { name: "omo.task.updated", data: { parent_session_id: "p", tasks: [{ task_id: "st_1", status }] } });
	const shown = () => {
		const item = feed.refresh().slots.find((slot) => slot?.id === id);
		return { state: item?.state, waitingFor: item?.waitingFor, note: item?.note, updatedAt: item?.updatedAt };
	};
	event("agent_start");
	tasks("running");
	event("agent_settled");
	const waiting = { state: "waiting" as const, waitingFor: "children" as const, note: "Running child tasks: 1", updatedAt: parent.work.createdAt };
	expect(shown()).toEqual(waiting);
	const frames = published.length;

	tick();
	event("agent_start");
	expect(shown()).toEqual(waiting);
	event("agent_settled");
	expect(shown()).toEqual(waiting);
	expect(published).toHaveLength(frames);

	event("agent_start");
	setSystemTime(new Date(Date.now() + DEFAULT_WATCH.childHoldMs + 1000));
	expect(shown()).toMatchObject({ state: "running", waitingFor: undefined });
	tasks("completed");
	event("agent_settled");
	expect(shown()).toMatchObject({ state: "unknown", waitingFor: undefined });
});

test("a real Hub reports its main session as unknown until activity recovery completes, then idle", async () => {
	const store = open();
	const stt: SttProvider = { name: "fake", transcribe: async () => "" };
	const hub = new Hub(store, new DialogGate(60_000), stt, { cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" }, () => {});
	expect(projectWorkStatus(store, hub, judge(store)).find((item) => item.id === "main")?.state).toBe("unknown");

	const recovery = await hub.onOmoStatus("ready");
	if (recovery === null) throw new Error("activity_recovery_failed");
	expect(hub.finishActivityRecovery(recovery)).toBe(true);

	expect(projectWorkStatus(store, hub, judge(store)).find((item) => item.id === "main")).toMatchObject({ kind: "session", state: "idle" });
});

// Improvement 514 todo 13: the heavy-slot fields of the feed, from a fixture slot folder and a given clock.
const HEAVY_NOW = Date.parse("2026-12-22T09:00:00.000Z");
const MINUTE = 60_000;
const TEST_ALL = "bun run test:all";
const hiso = (time: number) => new Date(time).toISOString();

/** A slot folder with the switch on or off, or without a switch file (null). */
function slotFolder(on: boolean | null = true): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-status-slots-"));
	dirs.push(dir);
	if (on !== null) writeVoiceSetting(heavySwitchFile(dir), on);
	return dir;
}

function runsOf(dir: string, minutes: number): void {
	for (const day of [1, 2]) appendDuration(dir, { v: 1, kind: "test", key: commandKey(TEST_ALL)!, ms: minutes * MINUTE, waitMs: 0, exit: 0, at: hiso(HEAVY_NOW - day * 86_400_000) });
}

function capacity(dir: string, total: number, reason: CapacityReason, at: number, lacks?: CapacityLack): void {
	writeCapacity(dir, { v: 1, rules: 1, total, ceiling: 4, reason, lacks, at: hiso(at), pid: 1,
		sample: { cores: 14, cpuPercent: 50, pressure: 1, availableGiB: 10, swapGiB: 0, diskGiB: 100 } });
}

/** A test run of TEST_ALL by `session` that took its slot `ago` minutes before HEAVY_NOW. */
function held(pid: number, session: string, ago: number, change: Partial<HeavyHolder> = {}): HeavyHolder {
	const at = hiso(HEAVY_NOW - ago * MINUTE);
	return { pid, kind: "test", slots: ["test-1", "total-1"], command: TEST_ALL, startedAt: at, session, root: null, claimedAt: at, inputChangedAt: null, deadline: null, ...change };
}

/** A test run of TEST_ALL by `session` that asked for a slot `ago` minutes before HEAVY_NOW. */
function queued(pid: number, session: string, ago: number): HeavyWait {
	return { pid, kind: "test", command: TEST_ALL, startedAt: hiso(HEAVY_NOW - ago * MINUTE), session, root: null };
}

test("improvement 514: the feed carries the heavy-slot total, queue positions, expected times and their basis", () => {
	const store = open();
	store.setThread("main", "/secret/sessions/main.jsonl");
	const { work: created } = work(store, "slot owner");
	const session = basename(created.sessionPath);
	const dir = slotFolder();
	runsOf(dir, 30);
	capacity(dir, 2, "cpu_busy", HEAVY_NOW);
	writeWorkOrder(dir, new Map([[103, { startedAt: HEAVY_NOW - MINUTE, createdAt: null, priority: 0 }]]));
	writeRunOrder(join(dir, runOrderName(103)), { v: 1, key: commandKey(TEST_ALL), files: null, passedBy: 2 });
	const snapshot: HeavySnapshot = { holders: [held(101, session, 10)], waiting: [queued(102, session, 2), queued(103, "main.jsonl", 1)], ended: [] };
	const frame = new WorkStatusFeed(store, { activity: idle }, judge(store), () => {}, () => snapshot, { dir, now: () => HEAVY_NOW }).refresh();
	expect(frame.heavyCapacity).toEqual({ total: 2, used: 1, reason: "cpu_busy", ceiling: 4 });
	const owned = {
		holding: [{ kind: "test", slots: ["test-1", "total-1"], command: TEST_ALL, startedAt: hiso(HEAVY_NOW - 10 * MINUTE),
			expectedEndAt: hiso(HEAVY_NOW + 20 * MINUTE), basis: { runs: 2 }, inputChangedAt: null }],
		waiting: [{ kind: "test", command: TEST_ALL, startedAt: hiso(HEAVY_NOW - 2 * MINUTE), position: 2, expectedStartAt: hiso(HEAVY_NOW + 20 * MINUTE),
			basis: { runs: 2 }, prioritized: false, passedBy: 0 }],
	};
	expect(frame.items.find(({ id }) => id === created.id)?.heavy).toEqual(owned);
	expect(frame.slots.find((item) => item?.id === created.id)?.heavy).toEqual(owned);
	expect(frame.items.find(({ kind }) => kind === "session")?.heavy).toEqual({ holding: [], waiting: [{
		kind: "test", command: TEST_ALL, startedAt: hiso(HEAVY_NOW - MINUTE), position: 1, expectedStartAt: hiso(HEAVY_NOW), basis: null, prioritized: true, passedBy: 2,
	}] });
	expect(JSON.stringify(frame)).not.toContain('"pid"');
});

test("bug 908: the feed says that the time of a mutation command without a run of its own rests on the recent mutation runs", () => {
	const store = open();
	const { work: created } = work(store, "slot owner");
	const dir = slotFolder();
	for (const key of ["a", "b", "c"]) appendDuration(dir, { v: 1, kind: "mutation", key, ms: 5 * MINUTE, waitMs: 0, exit: 0, at: hiso(HEAVY_NOW - 86_400_000) });
	const run = held(101, basename(created.sessionPath), 1, { kind: "mutation", slots: ["mutation-1", "total-1"], command: "bun run test:mutation" });
	const frame = new WorkStatusFeed(store, { activity: idle }, judge(store), () => {}, () => ({ holders: [run], waiting: [], ended: [] }), { dir, now: () => HEAVY_NOW }).refresh();
	expect(frame.items.find(({ id }) => id === created.id)?.heavy?.holding[0]).toMatchObject({ expectedEndAt: hiso(HEAVY_NOW + 4 * MINUTE), basis: { recent: 3 } });
});

test("improvement 514: a card says since when the input of its running command changed, also with the switch off", () => {
	const store = open();
	const { work: created } = work(store, "slot owner");
	const changed = hiso(HEAVY_NOW - 3 * MINUTE);
	const snapshot: HeavySnapshot = { holders: [held(101, basename(created.sessionPath), 10, { inputChangedAt: changed })], waiting: [], ended: [] };
	for (const enabled of [true, false]) {
		const frame = new WorkStatusFeed(store, { activity: idle }, judge(store), () => {}, () => snapshot, { dir: slotFolder(enabled), now: () => HEAVY_NOW }).refresh();
		expect(frame.items.find(({ id }) => id === created.id)?.heavy?.holding[0]?.inputChangedAt).toBe(changed);
	}
});

test("improvement 514: an unknown time is an explicit null and a slot of an older copy carries none of the new fields", () => {
	const store = open();
	const { work: created } = work(store, "slot owner");
	const session = basename(created.sessionPath);
	const old = held(104, session, 5, { kind: "android", slots: ["android-1", "total-2"], claimedAt: null });
	const snapshot: HeavySnapshot = { holders: [held(101, session, 10), old], waiting: [queued(102, session, 2)], ended: [] };
	const frame = new WorkStatusFeed(store, { activity: idle }, judge(store), () => {}, () => snapshot, { dir: slotFolder(false), now: () => HEAVY_NOW }).refresh();
	expect(frame).not.toHaveProperty("heavyCapacity");
	expect(frame.items.find(({ id }) => id === created.id)?.heavy).toEqual({
		holding: [
			{ kind: "test", slots: ["test-1", "total-1"], command: TEST_ALL, startedAt: hiso(HEAVY_NOW - 10 * MINUTE), expectedEndAt: null, basis: null, inputChangedAt: null },
			{ kind: "android", slots: ["android-1", "total-2"], command: TEST_ALL, startedAt: null },
		],
		waiting: [{ kind: "test", command: TEST_ALL, startedAt: hiso(HEAVY_NOW - 2 * MINUTE), position: 1, expectedStartAt: null, basis: null, prioritized: false, passedBy: 0 }],
	});
});

test("improvement 514: heavyCapacity is absent with the switch off and says default without a fresh capacity file", () => {
	const store = open();
	const frameOf = (dir: string, now = HEAVY_NOW) => new WorkStatusFeed(store, { activity: idle }, judge(store), () => {},
		() => ({ holders: [], waiting: [], ended: [] }), { dir, now: () => now }).refresh();
	expect(frameOf(slotFolder(false))).not.toHaveProperty("heavyCapacity");
	expect(frameOf(join(slotFolder(null), "missing"))).not.toHaveProperty("heavyCapacity");
	const on = slotFolder(null);
	expect(frameOf(on).heavyCapacity).toEqual({ total: 2, used: 0, reason: "default", ceiling: 2 });
	capacity(on, 3, "normal", HEAVY_NOW);
	expect(frameOf(on).heavyCapacity).toEqual({ total: 3, used: 0, reason: "normal", ceiling: 4 });
	// Improvement 993: what the computer lacks for one more slot goes with it.
	capacity(on, 3, "normal", HEAVY_NOW, "cpu");
	expect(frameOf(on).heavyCapacity).toEqual({ total: 3, used: 0, reason: "normal", ceiling: 4, lacks: "cpu" });
	expect(frameOf(on, HEAVY_NOW + 2 * MINUTE).heavyCapacity).toEqual({ total: 2, used: 0, reason: "default", ceiling: 2 });
});

test("improvement 514: rev stays while the clock moves with no slot change, also on a refresh for another reason; a passed end changes it once", () => {
	const store = open();
	const created = work(store, "slot owner");
	const session = basename(created.work.sessionPath);
	const dir = slotFolder();
	runsOf(dir, 30);
	const snapshot: HeavySnapshot = { holders: [held(101, session, 10)], waiting: [queued(102, session, 2)], ended: [] };
	let now = HEAVY_NOW;
	const published: WorkStatusData[] = [];
	const feed = new WorkStatusFeed(store, { activity: idle }, judge(store), (data) => published.push(data), () => snapshot, { dir, now: () => now });
	const heavyOf = (data: WorkStatusData) => data.items.find(({ id }) => id === created.work.id)?.heavy;
	const first = feed.refresh();
	expect(heavyOf(first)?.waiting[0]?.expectedStartAt).toBe(hiso(HEAVY_NOW));
	now += 10 * MINUTE;
	expect(feed.refresh().rev).toBe(first.rev);
	report(store, created, "progress");
	const other = feed.refresh();
	expect([other.rev, heavyOf(other)]).toEqual([first.rev + 1, heavyOf(first)]);
	now = HEAVY_NOW + 20 * MINUTE;
	const passed = feed.refresh();
	expect([passed.rev, heavyOf(passed)?.holding[0]?.expectedEndAt, heavyOf(passed)?.waiting[0]?.expectedStartAt]).toEqual([other.rev + 1, null, hiso(now)]);
	now += 10 * MINUTE;
	expect(feed.refresh().rev).toBe(passed.rev);
	expect(published).toHaveLength(3);
});

test("improvement 514: one refresh reads the history file once, however many cards show heavy use", () => {
	const store = open();
	store.setThread("main", "/secret/sessions/main.jsonl");
	const first = work(store, "first");
	const second = work(store, "second");
	const dir = slotFolder();
	runsOf(dir, 30);
	const snapshot: HeavySnapshot = {
		holders: [held(101, basename(first.work.sessionPath), 10)],
		waiting: [queued(102, basename(second.work.sessionPath), 2), queued(103, "main.jsonl", 1)],
		ended: [],
	};
	const feed = new WorkStatusFeed(store, { activity: idle }, judge(store), () => {}, () => snapshot, { dir, now: () => HEAVY_NOW });
	const reads = spyOn(fs, "readFileSync");
	try {
		const historyReads = () => reads.mock.calls.filter(([path]) => String(path).endsWith(DURATIONS_FILE)).length;
		expect(feed.refresh().items.filter((item) => item.heavy).length).toBe(3);
		expect(historyReads()).toBe(1);
		feed.refresh();
		expect(historyReads()).toBe(2);
	} finally {
		reads.mockRestore();
	}
});
