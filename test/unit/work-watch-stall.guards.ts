import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { appendFileSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as StoreModule from "../../src/store.ts";
import type * as WatchModule from "../../src/work-watch.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Work 567c0b80 mutation guards: the work watcher's stall rules (the stall watch main used to set by hand). A stopped work whose
// session record has not changed is judged from its heavy slot runs and the engine lifecycle; a stall wakes main once.
export interface Modules {
	readonly watch: typeof WatchModule;
	readonly store: typeof StoreModule;
}

export const T0 = Date.parse("2026-12-19T00:00:00.000Z");
const MIN = 60_000;
export const iso = (ms: number) => new Date(ms).toISOString();
const SESSION = "zgw-work-stall.jsonl";
const PATH = `/sessions/${SESSION}`;
export const RECORD = T0 + 2_000;

type Lifecycle = "running" | "waiting_background" | "waiting_children" | "waiting_human" | "paused" | "done" | null;
interface Case {
	readonly now: number;
	readonly lifecycle?: Lifecycle;
	readonly report?: "progress" | "waiting" | "question" | null;
	readonly children?: number;
	readonly recordAt?: number | null;
	readonly holding?: readonly unknown[];
	readonly waiting?: readonly unknown[];
	readonly ended?: readonly unknown[];
	readonly holders?: readonly unknown[];
	readonly streaming?: boolean;
	readonly tool?: boolean;
	readonly commands?: readonly unknown[];
	readonly reportSeq?: number;
	/** When a wait of the engine, not the work's own run, ended. */
	readonly waitEndedAt?: number;
	/** The judge input has no stall facts at all. */
	readonly noFacts?: boolean;
	/** The merge queue's last answer (bug 765); without the key, there is no merge queue. */
	readonly merge?: unknown;
}

const ACTIVE = new Set(["running", "waiting_background", "waiting_children"]);
export const instruct = (seq: number, payload: Record<string, unknown> = { instructions: "go" }) => ({ id: `c${seq}`, workId: "w", seq, kind: "instruct",
	delivery: "accepted", error: null, createdAt: iso(T0 + seq), acceptedAt: iso(T0 + seq), payload });

export function judge(m: Pick<Modules, "watch">, c: Case) {
	const { watch } = m;
	const lifecycle = c.lifecycle ?? null;
	const live = {
		...watch.newLive(T0), streaming: c.streaming ?? false, stoppedAt: T0 + 1_000, runStartedAt: T0, runObserved: true,
		children: { active: c.children ?? 0, models: [], at: T0 }, ownWaitEndedAt: c.waitEndedAt ?? null,
		lifecycle: lifecycle === null ? null : { quiet: !ACTIVE.has(lifecycle), at: T0, state: lifecycle },
	};
	if (c.tool) live.openTools.set("t1", { name: "bash", at: T0 });
	const updates = c.report ? [{ id: "u", workId: "w", sourceKey: "r", kind: c.report, commandSeq: c.reportSeq ?? 1, summary: "s", details: {},
		receivedAt: iso(T0 + 500), notifiedSessionPath: null, reportedEventSeq: null }] : [];
	const holding = c.holding ?? [];
	return watch.judge({
		work: { id: "w", status: "running", statusReason: null, createdAt: iso(T0), updatedAt: iso(T0), latestCommandSeq: 1, sessionPath: PATH },
		commands: c.commands ?? [instruct(1)], updates, openDecisions: 0, live, ready: true, now: c.now,
		...(c.noFacts ? {} : { stall: { recordAt: c.recordAt === undefined ? RECORD : c.recordAt, mine: { holding, waiting: c.waiting ?? [], ended: c.ended ?? [] },
			holders: c.holders ?? holding, ...("merge" in c ? { merge: c.merge } : {}) } }),
	} as never, watch.DEFAULT_WATCH);
}

const holder = (kind: string, deadline: number | null, startedAt = T0) => ({ pid: 11, kind, slots: [`${kind}-1`, "total-1"], command: "bun run test:all",
	startedAt: iso(startedAt), session: SESSION, root: null, deadline: deadline === null ? null : iso(deadline) });
const other = (kind: string, deadline: number) => ({ ...holder(kind, deadline), pid: 12, session: "zgw-work-other.jsonl" });
const wait = (kind: string) => ({ pid: 13, kind, command: "bun run test:all", startedAt: iso(T0), session: SESSION, root: null });
const end = (endedAt: number, exitCode: number | null = 0) => ({ pid: 14, kind: "test", command: "bun run test:all", startedAt: iso(T0), session: SESSION,
	root: null, endedAt: iso(endedAt), exitCode, signal: null, timedOut: false, limitMs: 150 * MIN });
export const short = (v: { state: string; reason: string; action?: string; next: number }) => [v.state, v.reason, v.action ?? null, v.next];

/** One session line: time, type (or custom type) and its data; a message's data is its role. */
type Line = readonly [at: string, kind: string, data?: unknown];
const sessionLine = ([timestamp, kind, data]: Line) => `${JSON.stringify(kind === "message"
	? { type: "message", id: timestamp, parentId: null, timestamp, message: { role: data, content: [] } }
	: { type: "custom", customType: kind, data: data ?? {}, id: timestamp, parentId: null, timestamp })}\n`;
const stopped = (seq: number) => ({ state: "waiting_human", since: "2026-12-20T23:38:47.492Z", seq });

/** Bug 645: the end of work 06eaa8a4's session file, in its real order (kinds, times and lifecycle fields only). */
const STALLED: readonly Line[] = [
	["2026-12-20T23:38:39.927Z", "message", "assistant"],
	["2026-12-20T23:38:39.929Z", "zgw.native_permission_replied"],
	["2026-12-20T23:38:39.932Z", "zgw.work_report", { kind: "progress" }],
	["2026-12-20T23:38:40.108Z", "message", "toolResult"],
	["2026-12-20T23:38:46.483Z", "claude-sdk-oauth-binding"],
	["2026-12-20T23:38:46.485Z", "message", "assistant"],
	["2026-12-20T23:38:46.491Z", "senpi.hooks.stop-state"],
	["2026-12-20T23:38:46.497Z", "work-custody", { state: "consumed", kind: "background" }],
	["2026-12-20T23:38:46.497Z", "session-lifecycle", { state: "running", since: "2026-12-20T23:38:26.332Z", seq: 47 }],
	["2026-12-20T23:38:47.480Z", "claude-sdk-oauth-binding"],
	["2026-12-20T23:38:47.482Z", "message", "assistant"],
	["2026-12-20T23:38:47.488Z", "senpi.hooks.stop-state"],
	["2026-12-20T23:38:47.490Z", "turn-end-liveness"],
	["2026-12-20T23:38:47.492Z", "session-lifecycle", stopped(48)],
	["2026-12-20T23:38:47.532Z", "rpc_client_message_admission", { state: "completed" }],
	["2026-12-20T23:38:47.532Z", "work-custody", { state: "settled", kind: "background" }],
	["2026-12-20T23:38:47.532Z", "session-lifecycle", stopped(49)],
];
/** Its last activity, and the two lines the engine wrote by itself 30 minutes into the stall. */
const LAST_ACTIVITY = "2026-12-20T23:38:47.482Z";
const HOUSEKEEPING: readonly Line[] = [
	["2026-12-21T00:08:47.965Z", "session-lifecycle", stopped(50)],
	["2026-12-21T00:08:48.592Z", "senpi-memory.reflection-launched", { trigger: "dream" }],
];

/** A stopped work that reported progress, judged from its real session file; `write` appends lines and sets the file time as the engine's write does. */
function stalledWork(m: Modules, ended: readonly unknown[], run: (h: { write(lines: readonly Line[]): void; at(time: string): void;
	engine(state: Lifecycle & string, waits: { children?: number; background?: number }): void;
	alerts(): { key: string; reason: string; last: string; summary: string }[] }) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-stall-guard-"));
	const store = new m.store.Store(dir);
	const path = join(dir, SESSION);
	let now = Date.parse(STALLED.at(-1)![0]);
	let woke = 0;
	const watcher = new m.watch.WorkWatcher(store, { requestStatus() {}, alerted() { woke++; }, changed() {},
		heavySlots: () => ({ holders: [], waiting: [], ended }) as never }, m.watch.DEFAULT_WATCH, () => now);
	const write = (lines: readonly Line[]) => {
		appendFileSync(path, lines.map(sessionLine).join(""));
		const time = Date.parse(lines.at(-1)![0]) / 1000;
		utimesSync(path, time, time);
	};
	try {
		writeFileSync(path, "");
		write(STALLED);
		store.createConversation("main", "main");
		store.setThread("main", "/sessions/main.jsonl");
		const { work, command } = store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath: path,
			requestKey: "start", sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go" } });
		store.setWorkCommandDelivery(command.id, "accepted");
		store.recordWorkUpdate(work.id, { sourceKey: "report-1", kind: "progress", commandSeq: command.seq, summary: "working", details: {} });
		watcher.beginObserving();
		watcher.resume();
		watcher.runtime(work.id, false);
		watcher.childTasks(work.id, []);
		watcher.lifecycle(work.id, { state: "waiting_human", waitingOn: { children: 0, background: [] } });
		const engine = (state: string, { children = 0, background = 0 }: { children?: number; background?: number }) => {
			watcher.childTasks(work.id, Array.from({ length: children }, () => ({ status: "running" })));
			watcher.lifecycle(work.id, { state, waitingOn: { children: 0, background: [{ source: "terminal", activeCount: background }] } });
		};
		run({ write, engine, at: (time) => { now = Date.parse(time); watcher.evaluate(); }, alerts: () => {
			const alerts = store["listWorkUpdates"](work.id).filter((update) => update.sourceKey.startsWith("watch:stall:")).map((update) => {
				const details = update.details as { reason: string; evidence: { last_record_at: string } };
				return { key: update.sourceKey.slice(`watch:stall:${work.id}:`.length), reason: details.reason, last: details.evidence.last_record_at, summary: update.summary };
			});
			strictEqual(woke, alerts.length);
			return alerts;
		} });
	} finally {
		watcher.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

/** What the watcher takes from a lifecycle read; the owned-execution suite (agent-isolation-t18) mutates the same reader and runs these too. */
export const LIFECYCLE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "bugs 646 and 651: a wait of the engine that ends gives the work the stall time from its end, whichever count showed it", run: (m) => {
		for (const waits of [{ background: 1 }, { children: 1 }]) stalledWork(m, [], (h) => {
			h.engine("waiting_human", waits);
			h.at("2026-12-21T01:00:00.000Z");
			h.engine("waiting_human", {});
			// The same quiet state again, as the engine repeats it, does not move the end.
			h.at("2026-12-21T01:05:00.000Z");
			h.engine("waiting_human", {});
			h.at("2026-12-21T01:09:59.999Z");
			deepStrictEqual(h.alerts(), [], JSON.stringify(waits));
			h.at("2026-12-21T01:10:00.000Z");
			deepStrictEqual(h.alerts().map(({ key, reason }) => [key, reason]), [[LAST_ACTIVITY, "stall_stopped"]]);
		});
	} },
	{ name: "a lifecycle read that changes the state alone schedules a new judgement; an unreadable one changes nothing", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-stall-guard-"));
		const store = new m.store.Store(dir);
		let changes = 0;
		let judged = 0;
		const watcher = new m.watch.WorkWatcher(store, { requestStatus() {}, alerted() {}, changed: () => { changes++; },
			heavySlots: () => { judged++; return { holders: [], waiting: [], ended: [] }; } });
		try {
			store.createConversation("main", "main");
			store.setThread("main", "/sessions/main.jsonl");
			const { work, command } = store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath: PATH,
				requestKey: "start", sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go" } });
			store.setWorkCommandDelivery(command.id, "accepted");
			watcher.beginObserving();
			watcher.resume();
			watcher.runtime(work.id, false);
			watcher.childTasks(work.id, []);
			// The judgements the calls above scheduled run first, so the next one comes from the lifecycle read alone.
			await new Promise<void>((resolve) => queueMicrotask(resolve));
			const before = changes;
			// A busy (not quiet) lifecycle: before work 567c0b80 only a quiet read scheduled a judgement.
			watcher.lifecycle(work.id, { state: "waiting_background", waitingOn: { children: 0, background: [{ source: "terminal-monitors", activeCount: 1 }] } });
			await new Promise<void>((resolve) => queueMicrotask(resolve));
			ok(changes > before, `changes ${before} -> ${changes}`);
			strictEqual(watcher.verdict(store.getWork(work.id)!).reason, "session_active");
			// A read without the wait counts says nothing: the known state stays, and nothing is judged again.
			judged = 0;
			watcher.lifecycle(work.id, { state: "waiting_human" });
			await new Promise<void>((resolve) => queueMicrotask(resolve));
			strictEqual(judged, 0);
			strictEqual(watcher.verdict(store.getWork(work.id)!).reason, "session_active");
		} finally {
			watcher.stop();
			store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a heavy slot run of the work before its deadline holds the work: no status request, no wake, judged again at the deadline", run: (m) => {
		const grace = m.watch.DEFAULT_WATCH.slotGraceMs;
		const deadline = T0 + 150 * MIN;
		for (const lifecycle of ["waiting_background", "waiting_human", null] as const) {
			const v = judge(m, { now: T0 + 90 * MIN, lifecycle, holding: [holder("test", deadline)] });
			deepStrictEqual(short(v), ["waiting", "heavy_running", null, deadline + grace], `lifecycle ${lifecycle}`);
		}
		// One millisecond before the grace ends it still runs; at the grace end it is overdue.
		deepStrictEqual(short(judge(m, { now: deadline + grace - 1, lifecycle: "waiting_background", holding: [holder("test", deadline)] })).slice(0, 2), ["waiting", "heavy_running"]);
		// A holder without a run record (an older tool copy) gets its kind's default limit from its start.
		const legacy = judge(m, { now: T0 + 10 * MIN, lifecycle: "waiting_background", holding: [holder("android", null)] });
		strictEqual(legacy.next, T0 + 30 * MIN + grace);
	} },
	{ name: "a run past its deadline wakes main once the session is quiet for the stall time", run: (m) => {
		const deadline = T0 + 20 * MIN;
		const late = deadline + m.watch.DEFAULT_WATCH.slotGraceMs;
		const recent = judge(m, { now: late, recordAt: late - 5 * MIN, lifecycle: "waiting_background", holding: [holder("test", deadline)] });
		deepStrictEqual(short(recent), ["waiting", "heavy_overdue", null, late - 5 * MIN + 10 * MIN]);
		const quiet = judge(m, { now: late, recordAt: late - 10 * MIN, lifecycle: "waiting_background", holding: [holder("test", deadline)] });
		strictEqual(quiet.action, "wake_main");
		const v = judge(m, { now: late, lifecycle: "waiting_background", holding: [holder("test", deadline)] });
		deepStrictEqual([v.state, v.reason, v.action], ["unresponsive", "stall_slot_overdue", "wake_main"]);
		deepStrictEqual((v.evidence as { slot: unknown }).slot, { state: "overdue", kind: "test", command: "bun run test:all", deadline: iso(deadline) });
	} },
	{ name: "a wait for a slot is judged by the holders: waiting while they are before their deadlines, a wake once one is past", run: (m) => {
		const grace = m.watch.DEFAULT_WATCH.slotGraceMs;
		const healthy = judge(m, { now: T0 + 40 * MIN, lifecycle: "waiting_background", waiting: [wait("test")], holders: [other("test", T0 + 150 * MIN), other("android", T0 + 60 * MIN)] });
		deepStrictEqual(short(healthy), ["waiting", "heavy_waiting", null, T0 + 60 * MIN + grace]);
		const blocked = judge(m, { now: T0 + 60 * MIN + grace, lifecycle: "waiting_background", waiting: [wait("test")], holders: [other("android", T0 + 60 * MIN)] });
		deepStrictEqual([blocked.state, blocked.reason, blocked.action], ["unresponsive", "stall_slot_blocked", "wake_main"]);
	} },
	{ name: "a run that ended with no session record after it wakes main ten minutes after its end; one before the last record does not count", run: (m) => {
		const ended = T0 + 30 * MIN;
		const before = judge(m, { now: ended + 10 * MIN - 1, lifecycle: "waiting_human", ended: [end(ended)] });
		deepStrictEqual(short(before), ["waiting", "heavy_ended", null, ended + 10 * MIN]);
		// Bug 646: while the engine still waits on something that runs, the end is a step of that wait, not a stop.
		const goesOn = judge(m, { now: ended + 10 * MIN, lifecycle: "waiting_background", ended: [end(ended)] });
		deepStrictEqual(short(goesOn), ["waiting", "session_active", null, ended + m.watch.DEFAULT_WATCH.outsideSlotMs]);
		const v = judge(m, { now: ended + 10 * MIN, lifecycle: "waiting_human", report: "waiting", ended: [end(ended, 1)] });
		deepStrictEqual([v.state, v.reason, v.action], ["unresponsive", "stall_slot_ended", "wake_main"]);
		deepStrictEqual((v.evidence as { slot: unknown }).slot, { state: "ended", kind: "test", command: "bun run test:all", ended_at: iso(ended), exit_code: 1, signal: null, timed_out: false });
		const alert = v.alert ?? "";
		ok(alert.includes(iso(ended)) && alert.includes(iso(RECORD)), alert);
		// The work wrote a record after the run ended: it woke, so the end says nothing.
		const woke = judge(m, { now: ended + 30 * MIN, recordAt: ended + 1, lifecycle: "waiting_human", report: "waiting", ended: [end(ended)] });
		deepStrictEqual(short(woke).slice(0, 3), ["waiting", "reported_waiting", null]);
		strictEqual(judge(m, { now: ended + 30 * MIN, recordAt: ended, lifecycle: "waiting_human", report: "waiting", ended: [end(ended)] }).reason, "reported_waiting");
	} },
	{ name: "991: when a run was stopped for its memory and the work did not go on, main hears why and how much it used", run: (m) => {
		const ended = T0 + 30 * MIN, memory = { bytes: 18.2 * 1024 ** 3, limitBytes: 18 * 1024 ** 3 };
		const v = (change: object) => judge(m, { now: ended + 10 * MIN, lifecycle: "waiting_human", report: "waiting", ended: [{ ...end(ended, null), ...change }] });
		const stopped = v({ memory }), alert = stopped.alert ?? "";
		ok(alert.includes("122") && alert.includes("18.2 GiB"), alert);
		deepStrictEqual((stopped.evidence as { slot: unknown }).slot, { state: "ended", kind: "test", command: "bun run test:all", ended_at: iso(ended), exit_code: null, signal: null, timed_out: false,
			memory_bytes: memory.bytes, memory_limit_bytes: memory.limitBytes });
		// A run that ended in another way is told as before.
		for (const [change, said] of [[{ exitCode: 7 }, "7"], [{ signal: "SIGTERM" }, "SIGTERM"], [{ timedOut: true }, "-"]] as const) ok((v(change).alert ?? "").includes(` ${said})`), v(change).alert ?? "");
	} },
	{ name: "the engine running the work outside any slot holds it without a status request until the outside-slot limit, then wakes main", run: (m) => {
		const limit = m.watch.DEFAULT_WATCH.outsideSlotMs;
		for (const lifecycle of ["running", "waiting_background", "waiting_children"] as const) {
			const v = judge(m, { now: RECORD + limit - 1, lifecycle });
			deepStrictEqual(short(v), ["waiting", "session_active", null, RECORD + limit], lifecycle);
		}
		const v = judge(m, { now: RECORD + limit, lifecycle: "waiting_background" });
		deepStrictEqual([v.state, v.reason, v.action, v.since], ["unresponsive", "stall_outside_slot", "wake_main", RECORD]);
		strictEqual(m.watch.DEFAULT_WATCH.outsideSlotMs, 150 * MIN);
	} },
	{ name: "a child task wait keeps its card and wakes main only past the outside-slot limit", run: (m) => {
		const limit = m.watch.DEFAULT_WATCH.outsideSlotMs;
		const v = judge(m, { now: RECORD + limit - 1, children: 2, lifecycle: "waiting_children" });
		deepStrictEqual([v.state, v.waitingFor, v.reason, v.next], ["waiting", "children", "children_running", RECORD + limit]);
		strictEqual(judge(m, { now: RECORD + limit, children: 2, lifecycle: "waiting_children" }).reason, "stall_outside_slot");
	} },
	{ name: "a progress report followed by an engine stop wakes main after the stall time; a waiting report never does", run: (m) => {
		const stall = m.watch.DEFAULT_WATCH.stallMs;
		deepStrictEqual(short(judge(m, { now: RECORD + stall - 1, lifecycle: "waiting_human", report: "progress" })), ["waiting", "reported_progress", null, RECORD + stall]);
		const v = judge(m, { now: RECORD + stall, lifecycle: "paused", report: "progress" });
		deepStrictEqual([v.state, v.reason, v.action, v.next], ["unresponsive", "stall_stopped", "wake_main", RECORD + stall + 60_000]);
		deepStrictEqual(short(judge(m, { now: RECORD + 5 * stall, lifecycle: "waiting_human", report: "waiting" })), ["waiting", "reported_waiting", null, Infinity]);
		// With an unread lifecycle a reported work just waits, until main is told that its state could not be read.
		deepStrictEqual(short(judge(m, { now: RECORD + 5 * stall, lifecycle: null, report: "progress" })), ["waiting", "reported_progress", null, RECORD + m.watch.DEFAULT_WATCH.outsideSlotMs]);
	} },
	{ name: "a state that was not read and a wait that ended wake main exactly at their time", run: (m) => {
		const { outsideSlotMs, stallMs } = m.watch.DEFAULT_WATCH;
		const actions = (at: number, given: Omit<Case, "now">) => [at - 1, at].map((now) => judge(m, { now, ...given }).action);
		deepStrictEqual(actions(RECORD + outsideSlotMs, { lifecycle: null, report: "progress" }), [undefined, "wake_main"]);
		const waitEndedAt = RECORD + 5 * MIN;
		deepStrictEqual(actions(waitEndedAt + stallMs, { lifecycle: "waiting_human", report: "waiting", waitEndedAt }), [undefined, "wake_main"]);
	} },
	{ name: "bug 765: a work that reported waiting keeps its waiting card past the outside-slot limit, and main is still told", run: (m) => {
		const limit = m.watch.DEFAULT_WATCH.outsideSlotMs;
		const background = { lifecycle: "waiting_background", report: "waiting" } as const;
		deepStrictEqual(short(judge(m, { now: RECORD + limit - 1, ...background })), ["waiting", "reported_waiting", null, RECORD + limit]);
		deepStrictEqual(short(judge(m, { now: RECORD + limit, ...background })).slice(0, 3), ["waiting", "reported_waiting", "wake_main"]);
		const children = judge(m, { now: RECORD + limit, children: 2, lifecycle: "waiting_children", report: "waiting" });
		deepStrictEqual([children.state, children.waitingFor, children.reason, children.action], ["waiting", "children", "children_running", "wake_main"]);
		// Without that report the engine alone says the work goes on, and nothing shows that it does.
		const quiet = judge(m, { now: RECORD + limit, lifecycle: "waiting_background", report: "progress" });
		deepStrictEqual(short(quiet).slice(0, 3), ["unresponsive", "stall_outside_slot", "wake_main"]);
	} },
	{ name: "a stopped work with no report and no slot run still gets the status request after the report window", run: (m) => {
		const window = m.watch.DEFAULT_WATCH.reportRequestMs;
		const v = judge(m, { now: T0 + 1_000 + window, lifecycle: "waiting_human" });
		deepStrictEqual([v.state, v.reason, v.action], ["unknown", "stopped_without_report", "request_status"]);
		// Bug 650: a question report without an open question reports nothing.
		strictEqual(judge(m, { now: T0 + 1_000 + window, lifecycle: "waiting_human", report: "question" }).action, "request_status");
	} },
	{ name: "the last record is the last activity in the session file; without it, the latest engine event or the connection start", run: (m) => {
		const stall = m.watch.DEFAULT_WATCH.stallMs;
		const file = judge(m, { now: T0 + 40 * MIN, recordAt: T0 + 35 * MIN, lifecycle: "waiting_human", report: "progress" });
		deepStrictEqual([file.reason, file.next], ["reported_progress", T0 + 35 * MIN + stall]);
		const events = judge(m, { now: T0 + 5 * MIN, recordAt: null, lifecycle: "waiting_human", report: "progress" });
		deepStrictEqual([events.reason, events.next], ["reported_progress", T0 + stall]);
		const none = judge(m, { now: T0 + stall, noFacts: true, lifecycle: "waiting_human", report: "progress" });
		deepStrictEqual([none.reason, none.since, (none.evidence as { slot: unknown }).slot], ["stall_stopped", T0, null]);
	} },
	{ name: "a wait for a slot explains a quiet tool call for 150 minutes at most, however late a run that holds the slot goes past its deadline", run: (m) => {
		const at = (minute: number, deadline: number) => short(judge(m, { now: T0 + minute * MIN, lifecycle: "running", streaming: true, tool: true, waiting: [wait("test")], holders: [other("test", T0 + deadline * MIN)] })).slice(0, 2);
		// The holder's time ends before the 150 minutes: the work is broken twenty minutes after that end and its minute of grace.
		deepStrictEqual([at(120, 100), at(121, 100)], [["unresponsive", "no_activity"], ["broken", "no_activity"]]);
		// It ends later: the 150 minutes count.
		deepStrictEqual([at(149, 400), at(150, 400)], [["running", "active"], ["unresponsive", "no_activity"]]);
		deepStrictEqual([at(169, 165), at(170, 165)], [["unresponsive", "no_activity"], ["broken", "no_activity"]]);
	} },
	{ name: "a stopped work waits in the line for a slot for 150 minutes at most, and then main is told of that wait", run: (m) => {
		const at = (minute: number) => short(judge(m, { now: T0 + minute * MIN, lifecycle: "waiting_human", report: "progress", waiting: [wait("test")], holders: [other("test", T0 + 400 * MIN)] })).slice(0, 3);
		deepStrictEqual([at(149), at(150)], [["waiting", "reported_progress", null], ["unresponsive", "stall_slot_queued", "wake_main"]]);
	} },
	{ name: "a heavy slot run explains a quiet tool call in a running turn until its deadline", run: (m) => {
		const { toolQuietMs, slotGraceMs } = m.watch.DEFAULT_WATCH;
		const deadline = T0 + 150 * MIN;
		const v = judge(m, { now: T0 + toolQuietMs + MIN, streaming: true, tool: true, holding: [holder("test", deadline)] });
		deepStrictEqual(short(v), ["running", "active", null, deadline + slotGraceMs]);
		strictEqual(judge(m, { now: T0 + toolQuietMs + MIN, streaming: true, tool: true }).state, "unresponsive");
	} },
	{ name: "a no-report instruct from main leaves the earlier command judged; a report on its seq answers that command", run: (m) => {
		const commands = [instruct(1), instruct(2, { instructions: "wait", report: "none" })];
		const v = judge(m, { now: T0 + 30 * MIN, lifecycle: "waiting_human", report: "waiting", commands });
		deepStrictEqual(short(v), ["waiting", "reported_waiting", null, Infinity]);
		const later = judge(m, { now: T0 + 30 * MIN, lifecycle: "waiting_human", report: "waiting", reportSeq: 2, commands });
		strictEqual(later.reason, "reported_waiting");
		// The same instruct without the flag needs its own report.
		const prose = judge(m, { now: T0 + 30 * MIN, lifecycle: "waiting_human", report: "waiting", commands: [instruct(1), instruct(2)] });
		deepStrictEqual([prose.reason, prose.action], ["stopped_without_report", "request_status"]);
	} },
	{ name: "the watcher wakes main once per quiet period, keyed by the last record, with the basis in the alert", run: (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-stall-guard-"));
		const store = new m.store.Store(dir);
		let now = T0;
		let recordAt = T0;
		const woke: string[] = [];
		const watcher = new m.watch.WorkWatcher(store, { requestStatus() {}, alerted: (work) => { woke.push(work.id); }, changed() {},
			heavySlots: () => ({ holders: [], waiting: [], ended: [] }), sessionActivityAt: () => recordAt }, m.watch.DEFAULT_WATCH, () => now);
		try {
			store.createConversation("main", "main");
			store.setThread("main", "/sessions/main.jsonl");
			const { work, command } = store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath: PATH,
				requestKey: "start", sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go" } });
			store.setWorkCommandDelivery(command.id, "accepted");
			store.recordWorkUpdate(work.id, { sourceKey: "report-1", kind: "progress", commandSeq: command.seq, summary: "working", details: {} });
			watcher.beginObserving();
			watcher.resume();
			watcher.runtime(work.id, false);
			watcher.childTasks(work.id, []);
			watcher.lifecycle(work.id, { state: "waiting_human", waitingOn: { children: 0, background: [] } });
			now = T0 + 10 * MIN - 1;
			watcher.evaluate();
			deepStrictEqual(woke, []);
			now = T0 + 10 * MIN;
			watcher.evaluate();
			watcher.evaluate();
			deepStrictEqual(woke, [work.id]);
			const alerts = store["listWorkUpdates"](work.id).filter((update) => update.sourceKey.startsWith("watch:stall:"));
			deepStrictEqual(alerts.map((alert) => alert.sourceKey), [`watch:stall:${work.id}:${iso(T0)}`]);
			const details = alerts[0]!.details as { source: string; reason: string; evidence: { last_record_at: string; lifecycle: string; record: string } };
			deepStrictEqual([details.source, details.reason, details.evidence.last_record_at, details.evidence.lifecycle, details.evidence.record],
				["watcher", "stall_stopped", iso(T0), "waiting_human", "session_file"]);
			ok(alerts[0]!.summary.includes(iso(T0)) && alerts[0]!.summary.includes("waiting_human"), alerts[0]!.summary);
			// The work wrote again and went quiet again: a new quiet period wakes main once more.
			recordAt = T0 + 20 * MIN;
			now = T0 + 30 * MIN;
			watcher.evaluate();
			deepStrictEqual(woke, [work.id, work.id]);
		} finally {
			watcher.stop();
			store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "bug 645: lines the engine writes by itself into a stopped work's session raise no second alert for the same stall", run: (m) => {
		// The real case: the heavy command ended at 23:40:31Z, main was told at 23:50:31Z, and the engine wrote two lines at 00:08:48Z.
		stalledWork(m, [end(Date.parse("2026-12-20T23:40:31.000Z"))], (h) => {
			h.at("2026-12-20T23:50:30.999Z");
			deepStrictEqual(h.alerts(), []);
			h.at("2026-12-20T23:50:31.000Z");
			deepStrictEqual(h.alerts().map(({ reason }) => reason), ["stall_slot_ended"]);
			h.write(HOUSEKEEPING);
			for (const time of ["2026-12-21T00:08:49.000Z", "2026-12-21T00:18:48.592Z", "2026-12-21T03:00:00.000Z"]) h.at(time);
			const alerts = h.alerts();
			deepStrictEqual(alerts.map(({ reason }) => reason), ["stall_slot_ended"]);
			deepStrictEqual([alerts[0]!.key, alerts[0]!.last], [LAST_ACTIVITY, LAST_ACTIVITY]);
			ok(alerts[0]!.summary.includes(LAST_ACTIVITY), alerts[0]!.summary);
		});
	} },
	{ name: "bug 645: real activity after a stall starts a new quiet period that wakes main once more, whatever the engine writes after it", run: (m) => {
		stalledWork(m, [], (h) => {
			h.at("2026-12-20T23:48:47.482Z");
			const expected = [[LAST_ACTIVITY, "stall_stopped"]];
			deepStrictEqual(h.alerts().map(({ key, reason }) => [key, reason]), expected);
			h.write(HOUSEKEEPING);
			const activity: readonly (readonly [string, unknown?])[] = [["message", "user"], ["message", "assistant"], ["message", "toolResult"], ["zgw.work_report", { kind: "progress" }],
				["engine-turn-start", { customType: "senpi-monitor:notification" }], ["rpc_client_message_admission", { state: "queued" }], ["rpc_client_message_admission", { state: "running" }]];
			activity.forEach(([kind, data], hour) => {
				const active = `2026-12-21T0${hour + 1}:00:00.000Z`;
				h.write([[active, kind, data], [`2026-12-21T0${hour + 1}:05:00.000Z`, "session-lifecycle", stopped(51 + hour)]]);
				h.at(`2026-12-21T0${hour + 1}:09:59.999Z`);
				strictEqual(h.alerts().length, expected.length, `${kind} is activity, so the quiet time starts again`);
				expected.push([active, "stall_stopped"]);
				h.at(`2026-12-21T0${hour + 1}:10:00.000Z`);
				deepStrictEqual(h.alerts().map(({ key, reason }) => [key, reason]), expected);
			});
		});
	} },
	...LIFECYCLE_GUARDS,
];

const WATCH = "src/work-watch.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: WATCH, anchor: "function engineActive(live: Live)" },
	{ file: WATCH, anchor: "function lastRecord(live: Live" },
	{ file: WATCH, anchor: "function slotFact(stall: StallFacts" },
	{ file: WATCH, anchor: "function stallJudge(input: JudgeInput" },
	{ file: WATCH, anchor: "function slotEvidence(slot: SlotFact)" },
	{ file: WATCH, anchor: "function exitText(" },
	{ file: WATCH, anchor: "function judgedCommand(commands" },
	{ file: WATCH, anchor: "function reportOn(updates: readonly" },
	{ file: WATCH, anchor: "// Work 567c0b80: a heavy slot run of the work, or its wait for a slot,", lines: 4 },
	{ file: WATCH, anchor: "// Work 567c0b80: a child task wait is the engine's run going on", lines: 3 },
	{ file: WATCH, anchor: "// Bug 765: the engine's quiet wait is no stall of a work that reported that it waits.", lines: 3 },
	{ file: WATCH, anchor: "// Work 567c0b80: the engine lifecycle and the work's heavy slot runs judge", lines: 14 },
	{ file: WATCH, anchor: "private setLifecycle(workId: string, live: Live" },
	{ file: WATCH, anchor: "private wakeMain(work: WorkItem" },
	{ file: WATCH, anchor: "if (acted.action === \"wake_main\")", lines: 1 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	watch: await import(join(src, "work-watch.ts")),
	store: await import(join(src, "store.ts")),
});
