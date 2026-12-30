import { setSystemTime } from "bun:test";
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AuditLine } from "../../src/housekeeping/audit.ts";
import type { ReconcileEvidence, ReconcileVerdict } from "../../src/housekeeping/reconcile/work.ts";
import type { SessionRecord } from "../../src/housekeeping/reconcile/stall.ts";
import type { OmoStatus } from "../../src/omo/client.ts";
import type { WorkRouterOptions } from "../../src/work.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 335: the stall check of a long-stalled work that no evidence row decides
// (src/housekeeping/reconcile/stall.ts) and the WorkRouter path that reads the whole work session for it.
// The router fixture reproduces work 10099181: nine received commands, a progress report on the last one,
// the engine connection cut (unknown/omo_disconnected), no session_closed, and a held session with open todo tasks.

export interface Modules {
	readonly stall: typeof import("../../src/housekeeping/reconcile/stall.ts");
	readonly classifier: typeof import("../../src/housekeeping/reconcile/work.ts");
	readonly work: typeof import("../../src/work.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly client: typeof import("../../src/omo/client.ts");
}

const STALL = "src/housekeeping/reconcile/stall.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["export function stallCandidate", "export function stallDueAt", "export function sessionRecord", "function countTodo(", "export function classifyStall"]
		.map((anchor) => ({ file: STALL, anchor })),
	{ file: "src/work.ts", anchor: "if (stallCandidate(verdict, evidence) && this.providerRetries.at(workId) === null) await this.stallCheck", lines: 2 },
	{ file: "src/work.ts", anchor: "private async stallCheck(" },
	{ file: "src/work.ts", anchor: "private storeActivity(" },
	{ file: "src/work.ts", anchor: 'verdict.reason === "reconcile_stalled" ? say(', lines: 1 },
	{ file: "src/work.ts", anchor: "private armStall(" },
	{ file: "src/work.ts", anchor: "private auditStallKeep(" },
	{ file: "src/work.ts", anchor: "for (const timer of this.stallTimers.values()) clearTimeout(timer);", lines: 3 },
];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse("2026-11-14T03:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const ACCEPTED = iso(NOW - 10 * DAY);

type Latest = NonNullable<ReconcileEvidence["latest"]>;
type Patch = Omit<Partial<ReconcileEvidence>, "latest"> & { latest?: Partial<Latest> | null };

/** The 10099181 evidence: received instruct seq 9 with a report, idle session, no child task. */
function evidence(patch: Patch = {}): ReconcileEvidence {
	const { latest, ...rest } = patch;
	return {
		status: "unknown", omoReady: true, evaluatedAfterDispatch: true, session: { kind: "readable", waiting: false, quiet: true, isStreaming: false, stateReadAt: iso(NOW - HOUR) },
		lifecycle: null, children: 0, openDecisions: 0, inFlight: false, blockedBy: null, ...rest,
		latest: latest === null ? null : { id: "cmd-9", seq: 9, kind: "instruct", delivery: "accepted", error: null, createdAt: ACCEPTED, acceptedAt: ACCEPTED,
			admissionFailed: false, inSession: true, reported: true, ...latest },
	};
}
function sessionRecord(patch: Partial<SessionRecord> = {}): SessionRecord {
	return { lastActivityAt: iso(NOW - 10 * DAY + 60_000), lifecycle: "held", todo: { open: 3, done: 6 }, lastReport: { kind: "progress", commandSeq: 9, at: ACCEPTED }, ...patch };
}
const keep = (why: string): ReconcileVerdict => ({ kind: "keep", why });

type Entry = Record<string, unknown> & { readonly type: string };
/** The 10099181 session tail: the report, the last model reply, the cut run and the later held resumes. */
function stalledEntries(workId: string, at: number, lifecycle = "held"): Entry[] {
	const t = (offset: number) => iso(at + offset);
	return [
		{ id: "u-9", type: "message", timestamp: t(0), message: { role: "user", content: "ZGW_WORK_COMMAND {}" } },
		{ id: "todo", type: "custom", customType: "senpi.todo-state", timestamp: t(1000), data: { schema: "v2", phases: [
			{ name: "a", tasks: [{ content: "x", status: "completed" }, { content: "y", status: "abandoned" }] },
			{ name: "b", tasks: [{ content: "z", status: "in_progress" }, { content: "w", status: "pending" }, { content: "v", status: "pending" }] },
		] } },
		{ id: "report-9", type: "custom", customType: "zgw.work_report", timestamp: t(7000), data: { work_id: workId, kind: "progress", command_seq: 9 } },
		{ id: "a-9", type: "message", timestamp: t(47_000), message: { role: "assistant", content: [], stopReason: "stop" } },
		{ id: "lc-1", type: "custom", customType: "session-lifecycle", timestamp: t(48_000), data: { state: "waiting_background" } },
		{ id: "lc-2", type: "custom", customType: "session-lifecycle", timestamp: t(3 * DAY), data: { state: lifecycle } },
	];
}

function rig(m: Modules, wire: Partial<WorkRouterOptions> = {}) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-stall-guard-"));
	const store = new m.store.Store(dir);
	store.createConversation("main", "main");
	const main = join(dir, "main.jsonl");
	store.setThread("main", main);
	const world = { streaming: false, stateError: null as Error | null, entries: [] as Entry[], entriesError: null as Error | null, entriesGate: null as Promise<void> | null,
		prompts: 0, wholeReads: 0, readStarted: Promise.withResolvers<void>() };
	const audit: AuditLine[] = [];
	const auditWaiters: (() => void)[] = [];
	const errors: unknown[] = [];
	const omo = {
		currentStatus: "ready" as OmoStatus,
		send() {},
		async command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
			let result: unknown = {};
			if (type === "list_sessions") result = { sessions: [] };
			else if (type === "open_session") result = { sessionId: String(params.sessionPath), state: { pendingQuestions: [] } };
			else if (type === "get_entries") {
				if (params.since === undefined) {
					world.wholeReads++;
					world.readStarted.resolve();
					if (world.entriesGate) await world.entriesGate;
					if (world.entriesError) throw world.entriesError;
					result = { entries: world.entries };
				} else {
					const at = world.entries.findIndex((entry) => entry.id === params.since);
					result = { entries: at < 0 ? world.entries : world.entries.slice(at + 1) };
				}
			} else if (type === "get_state") {
				if (world.stateError) throw world.stateError;
				result = { isStreaming: world.streaming };
			}
			else if (type === "prompt") { world.prompts++; result = { disposition: "started" }; }
			return result as T;
		},
	};
	const router = new m.work.WorkRouter(store, omo, { sessionDir: dir, permissionPreset: "read-only", onPublished() {},
		onError: (error) => errors.push(error), children: () => 0,
		audit: { append: (line) => { audit.push(line); for (const wake of auditWaiters.splice(0)) wake(); } }, ...wire });
	const created = store.createWork({ ownerConv: "main", title: "beta.3 deploy", goal: "deploy", cwd: dir, sessionPath: join(dir, "work.jsonl"),
		requestKey: "start", sourceSessionPath: main, payload: { instructions: "deploy" } });
	const workId = created.work.id;
	const db = Reflect.get(store, "db") as { query(sql: string): { run(...args: unknown[]): unknown } };
	/** Nine received commands, the last one answered by a progress report, all at `at`; the engine connection then cut. */
	const stall = (at: number, report = true) => {
		store.setWorkCommandDelivery(created.command.id, "accepted");
		for (let seq = 2; seq <= 9; seq++) {
			const command = store.addWorkCommand(workId, { kind: "instruct", requestKey: `cmd-${seq}`, sourceSessionPath: main, payload: { instructions: `step ${seq}` } });
			store.setWorkCommandDelivery(command.id, "accepted");
		}
		if (report) store.recordWorkUpdate(workId, { sourceKey: "report-9", kind: "progress", commandSeq: 9, summary: "updating", details: {} });
		store.observeWork(workId, "unknown", "omo_disconnected");
		db.query("UPDATE work_commands SET created_at = ?, accepted_at = ? WHERE work_id = ?").run(iso(at), iso(at), workId);
		db.query("UPDATE work_updates SET received_at = ? WHERE work_id = ?").run(iso(at), workId);
		world.entries = stalledEntries(workId, at);
		store.setWorkEntryCursor(workId, "report-9");
	};
	const latest = () => store["listWorkCommands"](workId).at(-1)!;
	const own = router as unknown as { reconciliations: Map<string, Promise<void>>; flights: Map<string, Promise<void>>; stallTimers: Map<string, unknown> };
	const drain = async () => {
		for (let round = 0; round < 4; round++) {
			await own.reconciliations.get(workId)?.catch(() => undefined);
			await new Promise((resolve) => setImmediate(resolve));
			await own.flights.get(workId)?.catch(() => undefined);
		}
	};
	const ready = async () => { await router.onStatus("ready"); await drain(); };
	const again = async () => { await router.reconcile(workId); void router.dispatch(workId); await drain(); };
	const nextAudit = () => new Promise<void>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error("no_audit_line")), 5000);
		auditWaiters.push(() => { clearTimeout(timer); resolve(); });
	});
	const alerts = () => store["listWorkUpdates"](workId).filter((u) => (u.details as Record<string, unknown> | null)?.reconcile === true);
	const cleanup = () => { router.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, router, omo, world, audit, errors, workId, stall, latest, own, drain, ready, again, nextAudit, alerts, main, cleanup };
}

async function withRig(m: Modules, run: (t: ReturnType<typeof rig>) => Promise<void>, wire: Partial<WorkRouterOptions> = {}) {
	const t = rig(m, wire);
	try { await run(t); } finally { t.cleanup(); }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "session-record-reads-activity-lifecycle-todo-and-own-report", run: ({ stall: { sessionRecord: read } }) => {
		const entries = stalledEntries("w-1", NOW - 10 * DAY);
		deepStrictEqual(read(entries, "w-1"), {
			lastActivityAt: iso(NOW - 10 * DAY + 47_000), lifecycle: "held", todo: { open: 3, done: 2 },
			lastReport: { kind: "progress", commandSeq: 9, at: iso(NOW - 10 * DAY + 7000) },
		});
		const other = [...entries, { type: "custom", customType: "zgw.work_report", timestamp: iso(NOW), data: { work_id: "w-2", kind: "completed", command_seq: 3 } }];
		strictEqual(read(other, "w-1").lastReport?.kind, "progress", "another work's report is not this work's");
		strictEqual(read(other, "w-1").lastActivityAt, iso(NOW), "any report is session activity");
		const odd = [
			{ type: "message", timestamp: iso(NOW - DAY) },
			{ type: "message", timestamp: iso(NOW - 2 * DAY) },
			{ type: "message", timestamp: "not a time" },
			{ type: "custom_message", timestamp: iso(NOW) },
			{ type: "custom", customType: "session-lifecycle", timestamp: iso(NOW), data: { state: 7 } },
			{ type: "custom", customType: "senpi.todo-state", data: { phases: [{ tasks: [{ status: "completed" }, { status: "new" }, "x"] }, { name: "no tasks" }] } },
			{ type: "custom", customType: "zgw.work_report", data: { work_id: "w-1", kind: "waiting", command_seq: 2.5 } },
		];
		deepStrictEqual(read(odd, "w-1"), { lastActivityAt: iso(NOW - DAY), lifecycle: null, todo: { open: 2, done: 1 }, lastReport: null });
		deepStrictEqual(read([], "w-1"), { lastActivityAt: null, lifecycle: null, todo: null, lastReport: null });
		strictEqual(read([{ type: "message", timestamp: "not a time" }], "w-1").lastActivityAt, null, "an invalid time is no activity");
		strictEqual(read([{ type: "message", timestamp: "2026-11-13T03:00:00.000Z" }, { type: "message", timestamp: "2026-11-13T03:00:00Z" }], "w-1").lastActivityAt,
			"2026-11-13T03:00:00.000Z", "an equal time does not replace the first one");
		deepStrictEqual(read([
			{ type: "custom", customType: "session-lifecycle" },
			{ type: "custom_message", customType: "session-lifecycle", data: { state: "running" } },
			{ type: "custom", customType: "other", data: { phases: [{ tasks: [{ status: "pending" }] }] } },
		], "w-1"), { lastActivityAt: null, lifecycle: null, todo: null, lastReport: null }, "only the engine's own custom entries count");
	} },
	{ name: "candidate-is-a-received-instruct-idle-keep-of-no-row-or-unknown-children", run: ({ stall: { stallCandidate } }) => {
		strictEqual(stallCandidate(keep("no_row"), evidence()), true);
		strictEqual(stallCandidate(keep("children_unknown"), evidence({ children: null })), true);
		for (const why of ["streaming", "status_settled", "open_decisions", "no_command", "children_active"]) strictEqual(stallCandidate(keep(why), evidence()), false, why);
		strictEqual(stallCandidate({ kind: "confirm", reason: "reconcile_confirm_no_report", evidence: {} }, evidence()), false);
		strictEqual(stallCandidate(keep("no_row"), evidence({ latest: { kind: "cancel" } })), false);
		for (const delivery of ["pending", "unknown", "rejected"] as const) strictEqual(stallCandidate(keep("no_row"), evidence({ latest: { delivery } })), false, delivery);
		strictEqual(stallCandidate(keep("no_row"), evidence({ session: { kind: "readable", waiting: false, quiet: false, isStreaming: true, stateReadAt: ACCEPTED } })), false);
		strictEqual(stallCandidate(keep("no_row"), evidence({ session: { kind: "unread" } })), false);
		strictEqual(stallCandidate(keep("no_row"), evidence({ latest: null })), false);
	} },
	{ name: "stall-time-boundary-and-recent-session-activity", run: ({ stall: { classifyStall, stallDueAt, STALL_MS } }) => {
		strictEqual(STALL_MS, DAY);
		strictEqual(stallDueAt(ACCEPTED), Date.parse(ACCEPTED) + DAY);
		strictEqual(stallDueAt(ACCEPTED, 5), Date.parse(ACCEPTED) + 5);
		const e = evidence();
		const store = iso(NOW - 2 * DAY);
		const at = (lastActivityAt: string | null, now: number) => classifyStall(e, sessionRecord({ lastActivityAt }), store, now);
		deepStrictEqual(at(iso(NOW - DAY + 1), NOW), { verdict: keep("stall_recent_activity"), recheckAt: NOW + 1 }, "session activity newer than the store");
		strictEqual(at(iso(NOW - DAY), NOW).verdict.kind, "close", "exactly the stall time is stalled");
		strictEqual(at(null, NOW).verdict.kind, "close", "no timed session activity: the store time decides");
		deepStrictEqual(classifyStall(e, sessionRecord({ lastActivityAt: iso(NOW - 3 * DAY) }), iso(NOW - HOUR), NOW),
			{ verdict: keep("stall_recent_activity"), recheckAt: NOW - HOUR + DAY }, "store activity newer than the session");
		deepStrictEqual(classifyStall(e, sessionRecord({ lastActivityAt: iso(NOW - 2 * HOUR) }), iso(NOW - 3 * HOUR), NOW, HOUR).verdict.kind, "close", "a shorter stall time");
		deepStrictEqual(classifyStall(e, null, store, NOW), { verdict: keep("stall_session_unread"), recheckAt: null });
	} },
	{ name: "s1-closes-with-full-evidence-and-s2-asks-for-each-ambiguity", run: ({ stall: { classifyStall } }) => {
		const e = evidence();
		const store = iso(NOW - 10 * DAY + 7000);
		const record = sessionRecord();
		const last = Date.parse(record.lastActivityAt!);
		const base = { commandId: "cmd-9", commandSeq: 9, kind: "instruct", delivery: "accepted", session: e.session, lastActivityAt: iso(last),
			stalledMs: NOW - last, stallMs: DAY, lifecycle: "held", children: 0, todo: { open: 3, done: 6 }, lastReport: record.lastReport };
		deepStrictEqual(classifyStall(e, record, store, NOW), { verdict: { kind: "close", status: "failed", reason: "reconcile_stalled", evidence: { row: "S1", ...base } }, recheckAt: null });
		deepStrictEqual(classifyStall(evidence({ children: null }), record, store, NOW),
			{ verdict: { kind: "confirm", reason: "reconcile_confirm_stalled", evidence: { row: "S2", ...base, children: null, ambiguous: "children_unknown" } }, recheckAt: null });
		const row = (r: SessionRecord, x = e) => { const v = classifyStall(x, r, store, NOW).verdict; return v.kind === "keep" ? v.why : `${String(v.evidence.row)}:${String(v.evidence.ambiguous ?? "")}`; };
		strictEqual(row(sessionRecord({ lifecycle: null })), "S2:lifecycle_unknown");
		strictEqual(row(sessionRecord({ lifecycle: "restoring" })), "S2:lifecycle_unknown");
		strictEqual(row(sessionRecord({ todo: { open: 0, done: 1 } })), "S2:todo_done_without_report");
		strictEqual(row(sessionRecord({ todo: { open: 0, done: 0 } })), "S1:", "an empty list shows no finished goal");
		strictEqual(row(sessionRecord({ todo: { open: 1, done: 0 } })), "S1:");
		strictEqual(row(sessionRecord({ todo: null })), "S1:");
		strictEqual(row(sessionRecord({ lifecycle: null }), evidence({ children: null })), "S2:children_unknown", "children are checked first");
		for (const state of ["running", "waiting_children", "waiting_background"]) strictEqual(row(sessionRecord({ lifecycle: state })), "stall_still_running", state);
		for (const state of ["waiting_human", "paused", "held", "done", "failed", "cancelled"]) strictEqual(row(sessionRecord({ lifecycle: state })), "S1:", state);
	} },
	{ name: "router-10099181-fixture-closes-on-restart-with-the-session-evidence-in-the-audit", run: (m) => withRig(m, async (t) => {
		t.stall(Date.now() - 10 * DAY);
		const before = t.store["listWorkCommands"](t.workId).map((c) => c.delivery);
		deepStrictEqual(before, Array(9).fill("accepted"));
		await t.ready();
		const work = t.store.getWork(t.workId);
		deepStrictEqual([work?.status, work?.statusReason], ["failed", "reconcile_stalled"]);
		deepStrictEqual(t.store["listWorkCommands"](t.workId).map((c) => c.delivery), before, "nothing to settle: every command was received");
		strictEqual(t.audit.length, 1);
		const line = t.audit[0]!;
		deepStrictEqual([line.verdict, line.method, line.ok, line.id, line.target, line.actor], ["act", "state", true, `reconcile:reconcile_stalled:${t.latest().id}`, t.workId, "reconcile"]);
		const ev = line.evidence!;
		deepStrictEqual([ev.row, ev.commandSeq, ev.lifecycle, ev.children, ev.todo, ev.lastReport],
			["S1", 9, "held", 0, { open: 3, done: 2 }, { kind: "progress", commandSeq: 9, at: (t.world.entries[2]!.timestamp as string) }]);
		strictEqual(ev.lastActivityAt, t.world.entries[3]!.timestamp, "the last model reply is the last activity");
		deepStrictEqual([t.world.prompts, t.errors, t.own.stallTimers.has(t.workId)], [0, [], false]);
		deepStrictEqual(t.router.reconcileItems().map((i) => [i.kind, i.reason]), [["close", "reconcile_stalled"]]);
	}) },
	{ name: "router-a-stalled-close-wakes-main-once-and-a-close-for-another-reason-does-not", run: async (m) => {
		let told = (): string[] => [];
		const heard: string[][] = [];
		await withRig(m, async (t) => {
			told = () => t.store.unreportedWorkUpdates("main").filter((u) => (u.details as { source?: unknown }).source === "watcher").map((u) => u.sourceKey);
			t.stall(Date.now() - 10 * DAY);
			await t.ready();
			const key = `reconcile:told:reconcile_stalled:${t.latest().id}`;
			deepStrictEqual(told(), [key]);
			// The alert is stored before main is woken, so the wake finds it.
			deepStrictEqual(heard.at(-1), [key]);
			strictEqual(t.audit.length, 1, "the alert is no second verdict");
		}, { onUpdate: () => { heard.push(told()); } });
		await withRig(m, async (t) => {
			t.stall(Date.now() - 10 * DAY);
			strictEqual(t.store.closeByReconcile(t.workId, 9, "failed", "reconcile_session_closed", {})?.status, "failed");
			deepStrictEqual(t.store.unreportedWorkUpdates("main").map((u) => u.sourceKey), ["report-9"]);
		});
	} },
	// Bug 931: the watcher knows whether something explains the stop, so its time takes the place of the 24 hours.
	{ name: "router-the-watchers-time-decides-to-the-millisecond-and-a-work-with-a-reason-is-never-due", run: async (m) => {
		const cases = [
			{ rule: { closeAt: NOW, stallMs: HOUR }, stood: HOUR, closed: true, timer: false },
			{ rule: { closeAt: NOW + 1, stallMs: HOUR }, stood: HOUR, closed: false, timer: true },
			{ rule: { closeAt: Infinity, stallMs: HOUR }, stood: DAY, closed: false, timer: false },
			{ rule: null, stood: DAY, closed: true, timer: false },
			{ rule: null, stood: DAY - 1, closed: false, timer: true },
		];
		try {
			setSystemTime(new Date(NOW));
			for (const { rule, stood, closed, timer } of cases) await withRig(m, async (t) => {
				t.stall(NOW - stood);
				t.world.entries = stalledEntries(t.workId, NOW - DAY - HOUR);
				await t.ready();
				deepStrictEqual([t.store.getWork(t.workId)?.statusReason === "reconcile_stalled", t.world.wholeReads, t.own.stallTimers.has(t.workId)], [closed, closed ? 1 : 0, timer], JSON.stringify(rule));
				if (closed) strictEqual(t.audit[0]!.evidence!.stallMs, rule?.stallMs ?? DAY);
			}, { stopRule: () => rule });
		} finally { setSystemTime(); }
	} },
	{ name: "router-own-reports-are-activity-and-watcher-alerts-are-not", run: async (m) => {
		await withRig(m, async (t) => {
			t.stall(Date.now() - 10 * DAY);
			t.store.recordWatchAlert(t.workId, { sourceKey: "watch-1", commandSeq: 9, summary: "alert", details: { source: "watcher" } });
			await t.ready();
			strictEqual(t.store.getWork(t.workId)?.statusReason, "reconcile_stalled", "a recent watcher alert is not work activity");
		});
		await withRig(m, async (t) => {
			t.stall(Date.now() - 10 * DAY);
			t.store.recordWorkUpdate(t.workId, { sourceKey: "report-9b", kind: "waiting", commandSeq: 9, summary: "still waiting", details: {} });
			t.store.observeWork(t.workId, "unknown", "omo_disconnected");
			await t.ready();
			strictEqual(t.store.getWork(t.workId)?.status, "unknown", "a recent own report keeps the work");
			deepStrictEqual([t.audit, t.world.wholeReads, t.own.stallTimers.has(t.workId)], [[], 0, true], "not due: no session read, one timer");
		});
	} },
	{ name: "router-a-non-candidate-past-the-stall-time-reads-no-session-and-arms-no-timer", run: (m) => withRig(m, async (t) => {
		t.stall(Date.now() - 10 * DAY);
		t.world.streaming = true;
		await t.ready();
		deepStrictEqual([t.world.wholeReads, t.own.stallTimers.has(t.workId), t.audit], [0, false, []], "a streaming session is no stall candidate");
	}) },
	{ name: "router-a-timer-re-runs-the-check-when-the-stall-time-ends", run: (m) => withRig(m, async (t) => {
		t.stall(Date.now());
		t.world.entries = stalledEntries(t.workId, Date.now() - 60_000);
		const closed = t.nextAudit();
		await t.ready();
		deepStrictEqual([t.store.getWork(t.workId)?.status, t.world.wholeReads, t.own.stallTimers.has(t.workId)], ["unknown", 0, true]);
		await closed;
		await t.drain();
		deepStrictEqual([t.store.getWork(t.workId)?.statusReason, t.audit.map((l) => l.verdict), t.own.stallTimers.has(t.workId)], ["reconcile_stalled", ["act"], false]);
	}, { stallMs: 200 }) },
	{ name: "router-a-running-session-is-kept-and-logged-once-per-reason", run: (m) => withRig(m, async (t) => {
		t.stall(Date.now() - 10 * DAY);
		t.world.entries = stalledEntries(t.workId, Date.now() - 10 * DAY, "waiting_background");
		await t.ready();
		await t.again();
		strictEqual(t.store.getWork(t.workId)?.status, "unknown");
		deepStrictEqual(t.audit.map((l) => [l.verdict, l.id, l.evidence?.why, l.method, l.ok]),
			[["keep", `reconcile:stall_keep:${t.latest().id}`, "stall_still_running", null, true]]);
		deepStrictEqual([(t.audit[0]!.evidence!.record as SessionRecord).lifecycle, t.audit[0]!.error, t.own.stallTimers.has(t.workId)], ["waiting_background", undefined, false]);
		t.world.entries = stalledEntries(t.workId, Date.now() - 10 * DAY, "held");
		t.world.entries.push({ id: "late", type: "message", timestamp: new Date().toISOString(), message: { role: "assistant" } });
		await t.again();
		deepStrictEqual(t.audit.map((l) => l.evidence?.why), ["stall_still_running", "stall_recent_activity"], "a new reason is logged");
		strictEqual(t.own.stallTimers.has(t.workId), true, "recent activity re-arms the timer");
		await t.router.onStatus("disconnected");
		strictEqual(t.own.stallTimers.size, 0, "a lost engine connection clears the timers");
		await t.ready();
		deepStrictEqual(t.audit.map((l) => l.evidence?.why), ["stall_still_running", "stall_recent_activity", "stall_recent_activity"], "a new connection logs again");
	}) },
	{ name: "router-a-not-due-candidate-drops-an-older-confirm", run: (m) => withRig(m, async (t) => {
		t.stall(Date.now() - 60_000, false);
		await t.ready();
		deepStrictEqual(t.router.reconcileItems().map((i) => i.reason), ["reconcile_confirm_no_report"], "row A2 first");
		t.store.recordWorkUpdate(t.workId, { sourceKey: "report-9", kind: "progress", commandSeq: 9, summary: "working", details: {} });
		await t.again();
		deepStrictEqual([t.router.reconcileItems(), t.own.stallTimers.has(t.workId)], [[], true], "the report answers the confirm; the stall timer waits");
	}) },
	// Todo 30 (fresh-seed survivor of the bug 421 line): only a stall candidate with no provider retry pending gets the stall check.
	{ name: "router-a-non-candidate-without-a-provider-retry-runs-no-stall-check", run: (m) => withRig(m, async (t) => {
		t.stall(Date.now() - 10 * DAY, false);
		await t.ready();
		deepStrictEqual([t.router.reconcileItems().map((i) => i.reason), t.own.stallTimers.has(t.workId), t.world.wholeReads, t.audit.map((l) => [l.verdict, l.evidence?.row])],
			[["reconcile_confirm_no_report"], false, 0, [["confirm", "A2"]]]);
	}) },
	{ name: "router-store-activity-is-the-latest-commands-acceptance", run: (m) => withRig(m, async (t) => {
		t.stall(Date.now() - 10 * DAY, false);
		const next = t.store.addWorkCommand(t.workId, { kind: "instruct", requestKey: "cmd-10", sourceSessionPath: t.main, payload: { instructions: "more" } });
		t.store.setWorkCommandDelivery(next.id, "accepted");
		await t.ready();
		deepStrictEqual([t.alerts(), t.audit, t.world.wholeReads, t.own.stallTimers.has(t.workId)], [[], [], 0, true], "a command received now is activity");
	}, { children: () => null }) },
	{ name: "router-a-timer-whose-read-is-refused-records-the-refusal-and-evaluates", run: (m) => withRig(m, async (t) => {
		t.stall(Date.now());
		t.world.entries = stalledEntries(t.workId, Date.now() - 60_000);
		await t.ready();
		strictEqual(t.own.stallTimers.has(t.workId), true);
		const line = t.nextAudit();
		t.world.stateError = new m.client.OmoCommandError("get_state", "session_file_corrupt");
		await line;
		await t.drain();
		deepStrictEqual(t.audit.map((l) => [l.verdict, l.id]), [["confirm", `reconcile:reconcile_confirm_unreachable:${t.latest().id}`]]);
	}, { stallMs: 200 }) },
	{ name: "router-unknown-children-ask-main-once", run: (m) => withRig(m, async (t) => {
		t.stall(Date.now() - 10 * DAY);
		await t.ready();
		await t.again();
		const id = `reconcile:reconcile_confirm_stalled:${t.latest().id}`;
		deepStrictEqual(t.alerts().map((u) => u.sourceKey), [id]);
		deepStrictEqual(t.audit.map((l) => [l.verdict, l.id, l.evidence?.ambiguous]), [["confirm", id, "children_unknown"]]);
		strictEqual(t.store.getWork(t.workId)?.status, "unknown");
		const gate = Promise.withResolvers<void>();
		t.world.entriesGate = gate.promise;
		t.world.readStarted = Promise.withResolvers<void>();
		const done = t.again();
		await t.world.readStarted.promise;
		t.omo.currentStatus = "disconnected";
		gate.resolve();
		await done;
		deepStrictEqual(t.router.reconcileItems().map((i) => i.reason), ["reconcile_confirm_stalled"], "a read that ends after the client left changes nothing held");
	}, { children: () => null }) },
	{ name: "router-an-unreadable-session-keeps-with-the-error", run: (m) => withRig(m, async (t) => {
		t.stall(Date.now() - 10 * DAY);
		t.world.entriesError = new m.client.OmoCommandError("get_entries", "session_file_corrupt");
		await t.ready();
		strictEqual(t.store.getWork(t.workId)?.status, "unknown");
		deepStrictEqual(t.audit.map((l) => [l.verdict, l.evidence?.why, l.error, l.evidence?.record]), [["keep", "stall_session_unread", "session_file_corrupt", null]]);
	}) },
	{ name: "router-a-change-during-the-session-read-decides-nothing-stale", run: async (m) => {
		await withRig(m, async (t) => {
			t.stall(Date.now() - 10 * DAY);
			const gate = Promise.withResolvers<void>();
			t.world.entriesGate = gate.promise;
			const done = t.ready();
			await t.world.readStarted.promise;
			const next = t.store.addWorkCommand(t.workId, { kind: "instruct", requestKey: "cmd-10", sourceSessionPath: t.main, payload: { instructions: "more" } });
			gate.resolve();
			await done;
			ok(!["failed", "cancelled", "completed"].includes(t.store.getWork(t.workId)!.status), "a new command makes it no stall candidate");
			strictEqual(t.audit.filter((l) => l.verdict === "act").length, 0);
			ok(t.store.getWorkCommand(next.id), "the new command stays");
		});
		await withRig(m, async (t) => {
			t.stall(Date.now() - 10 * DAY);
			const gate = Promise.withResolvers<void>();
			t.world.entriesGate = gate.promise;
			const done = t.ready();
			await t.world.readStarted.promise;
			t.world.streaming = true;
			await t.router.reconcile(t.workId);
			gate.resolve();
			await done;
			deepStrictEqual([t.store.getWork(t.workId)?.status, t.audit], ["running", []], "a session that runs again is no stall candidate");
		});
		await withRig(m, async (t) => {
			t.stall(Date.now() - 10 * DAY);
			const gate = Promise.withResolvers<void>();
			t.world.entriesGate = gate.promise;
			const done = t.ready();
			await t.world.readStarted.promise;
			await t.router.onStatus("disconnected");
			gate.resolve();
			await done.catch(() => undefined);
			await t.drain();
			deepStrictEqual([t.store.getWork(t.workId)?.status, t.audit], ["unknown", []], "a lost connection during the read decides nothing");
		});
		await withRig(m, async (t) => {
			t.stall(Date.now() - 10 * DAY);
			const gate = Promise.withResolvers<void>();
			t.world.entriesGate = gate.promise;
			const done = t.ready();
			await t.world.readStarted.promise;
			t.omo.currentStatus = "disconnected";
			gate.resolve();
			await done;
			deepStrictEqual([t.store.getWork(t.workId)?.status, t.audit], ["unknown", []], "a client that is no longer ready decides nothing, before the router hears of it");
		});
	} },
];

export const load = async (src: string, _root: string): Promise<Modules> => ({
	stall: await import(join(src, "housekeeping/reconcile/stall.ts")),
	classifier: await import(join(src, "housekeeping/reconcile/work.ts")),
	work: await import(join(src, "work.ts")),
	store: await import(join(src, "store.ts")),
	client: await import(join(src, "omo/client.ts")),
});
