import { deepStrictEqual, notStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AuditLine } from "../../src/housekeeping/audit.ts";
import type { ReconcileEvidence } from "../../src/housekeeping/reconcile/work.ts";
import type { OmoStatus } from "../../src/omo/client.ts";
import type { WorkRouterOptions } from "../../src/work.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 282 (housekeeping todos 8 and 11): the evidence-only classifier and the WorkRouter
// triggers T2, T3 and T4. Router guards only send the event and await the router's own reconcile and dispatch promises
// (never `dispatch` directly), so a removed schedule call leaves no flight and the guard fails.

export interface Modules {
	readonly classifier: typeof import("../../src/housekeeping/reconcile/work.ts");
	readonly work: typeof import("../../src/work.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly text: typeof import("../../src/server-text.ts");
	readonly watch: typeof import("../../src/work-watch.ts");
	readonly notice: typeof import("../../src/merge/notice.ts");
}

const CLASSIFIER = "src/housekeeping/reconcile/work.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["export function retryableRefusal", "export function classify", "function pick(", "function closeEvent("].map((anchor) => ({ file: CLASSIFIER, anchor })),
	{ file: "src/work.ts", anchor: "private refusedRead(workId: string", lines: 3 },
	{ file: "src/work.ts", anchor: "void this.reconcile(workId).then(() => {", lines: 4 },
	{ file: "src/work.ts", anchor: 'if (!cut && event.type === "session_closed" && typeof event.reason === "string"', lines: 5 },
	{ file: "src/work.ts", anchor: "const summary = RECONCILE_CONFIRM_SUMMARIES[verdict.reason] ? say(", lines: 1 },
	// F3 F-1: the child-task read at every bind.
	{ file: "src/work.ts", anchor: "this.learnChildren(work.id, binding, opened.state?.sessionId);", lines: 1 },
	{ file: "src/work.ts", anchor: "private learnChildren(" },
	// Bug 475: the command a quiet work answers, and a human wait over live child or background work.
	{ file: "src/work.ts", anchor: "const latest = commands.filter((c) => !asksNoReport(c.payload)).at(-1);", lines: 2 },
	// Bug 887: which read shows that a session stopped.
	{ file: "src/work.ts", anchor: "private activeSince(" },
	{ file: "src/work.ts", anchor: "const moving = this.options.moving?.(binding.sessionId) === true;", lines: 2 },
	{ file: "src/work.ts", anchor: "export function sessionWaiting(" },
	{ file: "src/work.ts", anchor: "function liveWaits(" },
	// Bug 943: a state read sent before a turn began or ended is not applied; the session is read again.
	...["binding.turns++;", "if (!entries || !this.current(workId, binding)) return;", "return this.readEvidence(workId);",
		"if (!this.applies(workId, attempt)) return;", "binding.turns !== turns) void this.reconcile(workId)"].map((anchor) => ({ file: "src/work.ts", anchor, lines: 1 })),
	// Work 567c0b80: an instruct that asks for no report is not the command a quiet work answers.
	{ file: "src/merge/notice.ts", anchor: "export function asksNoReport(" },
];

const CREATED = "2026-11-04T01:00:00.000Z";
const ACCEPTED = "2026-11-04T01:00:05.000Z";
const BEFORE = "2026-11-04T00:59:00.000Z";
const AFTER = "2026-11-04T01:10:00.000Z";
const LATER = "2026-11-04T01:20:00.000Z";

type Latest = NonNullable<ReconcileEvidence["latest"]>;
type Patch = Omit<Partial<ReconcileEvidence>, "latest"> & { latest?: Partial<Latest> | null };

/** A1 by default: latest instruct `unknown`, absent from an idle session read after it, every guard holding. */
function evidence(patch: Patch = {}): ReconcileEvidence {
	const { latest, ...rest } = patch;
	return {
		status: "unknown", omoReady: true, evaluatedAfterDispatch: true, session: { kind: "readable", waiting: false, quiet: true, isStreaming: false, stateReadAt: AFTER },
		lifecycle: null, children: 0, openDecisions: 0, inFlight: false, blockedBy: null, ...rest,
		latest: latest === null ? null : { id: "cmd-17", seq: 17, kind: "instruct", delivery: "unknown", error: null, createdAt: CREATED, acceptedAt: null,
			admissionFailed: false, inSession: false, reported: false, ...latest },
	};
}
const closed = (at = AFTER, reason = "process_exit") => ({ kind: "closed" as const, reason, at });
const d1 = (patch: Patch = {}) => evidence({ status: "submitted", ...patch, latest: { kind: "cancel", delivery: "unknown", ...patch.latest } });
const d2 = (patch: Patch = {}) => evidence({ status: "running", lifecycle: closed(), ...patch, latest: { delivery: "accepted", acceptedAt: ACCEPTED, inSession: true, ...patch.latest } });
const a2 = (patch: Patch = {}) => evidence({ status: "running", ...patch, latest: { delivery: "accepted", acceptedAt: ACCEPTED, inSession: true, ...patch.latest } });
const blocked = (inSession: boolean | null = false, delivery: "unknown" | "accepted" = "unknown") => ({ id: "cmd-16", seq: 16, delivery, inSession });
const refusedHard = { kind: "refused" as const, retryable: false, error: "session_file_corrupt" };

function full(e: ReconcileEvidence, row: string, extra: Record<string, unknown> = {}) {
	const l = e.latest!;
	return { row, commandId: l.id, commandSeq: l.seq, kind: l.kind, delivery: l.delivery, error: l.error, session: e.session, lifecycle: e.lifecycle, ...extra };
}
const keep = (why: string) => ({ kind: "keep", why });

type Clock = { now: number };

function rig(m: Modules, clock: Clock, wire: Partial<WorkRouterOptions> = {}) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-reconcile-guard-"));
	const store = new m.store.Store(dir);
	store.createConversation("main", "main");
	const main = join(dir, "main.jsonl");
	store.setThread("main", main);
	// taskList: the `omo.task.list` answer (a value, a thrown Error, or a promise); durable: open_session names the durable id.
	// lifecycle, pendingQuestions: the get_state fields of the same names when set.
	// held: keeps the answer of the next get_state back (its value is from when the command came); stateReads: how many came.
	// interruptError: what the engine answers the hold of an answer stop with.
	const world = { streaming: false, openError: null as Error | null, taskList: {} as unknown, durable: true, asked: [] as Record<string, unknown>[],
		lifecycle: undefined as unknown, pendingQuestions: undefined as unknown, held: null as { arrived(): void; answer: Promise<void> } | null,
		stateReads: 0, interruptError: null as Error | null };
	const audit: AuditLine[] = [];
	const errors: unknown[] = [];
	const omo = {
		currentStatus: "ready" as OmoStatus,
		send() {},
		async command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
			let result: unknown = {};
			if (type === "list_sessions") result = { sessions: [] };
			else if (type === "open_session") {
				if (world.openError) throw world.openError;
				result = { sessionId: String(params.sessionPath), state: { pendingQuestions: [], ...(world.durable ? { sessionId: `durable:${String(params.sessionPath)}` } : {}) } };
			} else if (type === "extension_request" && params.name === "omo.task.list") {
				world.asked.push(params);
				if (world.taskList instanceof Error) throw world.taskList;
				result = await world.taskList;
			} else if (type === "get_entries") result = { entries: [] };
			else if (type === "get_state") {
				result = { isStreaming: world.streaming, ...(world.lifecycle === undefined ? {} : { lifecycle: world.lifecycle }),
					...(world.pendingQuestions === undefined ? {} : { pendingQuestions: world.pendingQuestions }) };
				world.stateReads++;
				const held = world.held;
				world.held = null;
				held?.arrived();
				await held?.answer;
			}
			else if (type === "interrupt" && world.interruptError) throw world.interruptError;
			else if (type === "prompt") result = { disposition: "started" };
			return result as T;
		},
	};
	const router = new m.work.WorkRouter(store, omo, { sessionDir: dir, permissionPreset: "read-only", onPublished() {},
		onError: (error) => errors.push(error), children: () => 0, audit: { append: (line) => audit.push(line) }, ...wire });
	const created = store.createWork({ ownerConv: "main", title: "work", goal: "goal", cwd: dir, sessionPath: join(dir, "work.jsonl"),
		requestKey: "start", sourceSessionPath: main, payload: { instructions: "work" } });
	const db = Reflect.get(store, "db") as { query(sql: string): { run(...args: unknown[]): unknown } };
	/** Moves the work's command timestamps a minute back, so later router reads are strictly newer without a clock. */
	const backdate = (columns: readonly ("created_at" | "accepted_at")[]) => {
		const past = new Date(clock.now - 60_000).toISOString();
		for (const column of columns) db.query(`UPDATE work_commands SET ${column} = ? WHERE work_id = ?`).run(past, created.work.id);
	};
	const alerts = () => store["listWorkUpdates"](created.work.id).filter((u) => (u.details as Record<string, unknown> | null)?.reconcile === true);
	/** Awaits the router's own reconcile and dispatch promises for the work, as many rounds as the event chain has. */
	const drain = async () => {
		const own = router as unknown as { reconciliations: Map<string, Promise<void>>; flights: Map<string, Promise<void>> };
		for (let round = 0; round < 4; round++) {
			await own.reconciliations.get(created.work.id)?.catch(() => undefined);
			await new Promise((resolve) => setImmediate(resolve));
			await own.flights.get(created.work.id)?.catch(() => undefined);
		}
	};
	const bind = async () => {
		await router.onStatus("ready");
		await drain();
		strictEqual(store.getWorkCommand(created.command.id)?.delivery, "accepted");
		deepStrictEqual(audit, []);
	};
	const event = (fields: Record<string, unknown>) => router.onEvent({ sessionId: join(dir, "work.jsonl"), ...fields } as Parameters<typeof router.onEvent>[0]);
	const holdState = () => {
		const arrived = Promise.withResolvers<void>(), answer = Promise.withResolvers<void>();
		world.held = { arrived: () => arrived.resolve(), answer: answer.promise };
		return { arrived: arrived.promise, release: () => answer.resolve() };
	};
	const cleanup = () => { router.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, router, world, audit, errors, work: created.work, command: created.command, backdate, alerts, drain, bind, event, holdState, cleanup };
}

async function withRig(m: Modules, run: (t: ReturnType<typeof rig>) => Promise<void>) {
	const t = rig(m, { now: Date.now() });
	try { await run(t); } finally { t.cleanup(); }
}

/** A rig whose children come only from the router's child-task read: `seen` records every list it passed on. */
async function withChildTasks(m: Modules, run: (t: ReturnType<typeof rig>, seen: unknown[]) => Promise<void>) {
	const seen: unknown[] = [];
	const counts = new Map<string, number>();
	const t = rig(m, { now: Date.now() }, {
		children: (workId) => counts.get(workId) ?? null,
		onChildTasks: (workId, tasks) => {
			seen.push(tasks);
			counts.set(workId, Array.isArray(tasks) ? tasks.filter((task) => (task as { status?: string }).status === "running").length : -1);
		},
	});
	try { await run(t, seen); } finally { t.cleanup(); }
}

// Bug 475 (work 76206a54, 2026-11-27 23:41 KST): after an answered ask_user_question the engine ranks a synthetic question wait
// above the work's live monitor, so its lifecycle reads waiting_human while waitingOn.background names the monitor.
const MONITOR = { source: "terminal-monitors", activeCount: 1 };
const waitingHuman = (background: readonly unknown[], children = 0, human: readonly unknown[] = [{ requestId: "question:run-1" }]) =>
	({ state: "waiting_human", waitingOn: { children, background, human } });

/** noise: a watcher alert and an observation on seq 1, which are no report of the work. */
type Settle = { readonly notice?: boolean; readonly reportSeq?: number | null; readonly pendingQuestions?: unknown; readonly decision?: boolean; readonly noise?: boolean };
/**
 * Bug 475: the start command (seq 1) is received, then (by default) a merge notice (seq 2) and a progress report on seq 1. The
 * session then settles quietly in `lifecycle` and the engine says so (agent_settled). Returns what the router made of it.
 */
async function settledIn(m: Modules, lifecycle: unknown, { notice = true, reportSeq = 1, pendingQuestions, decision = false, noise = false }: Settle = {}) {
	let result: { status?: string; reason?: string | null; alerts: unknown[][] } = { alerts: [] };
	await withRig(m, async (t) => {
		await t.bind();
		if (notice) {
			const merge = t.store.addWorkCommand(t.work.id, { kind: "instruct", requestKey: "merge-notice:k1", sourceSessionPath: t.work.sessionPath,
				payload: { notice: "merge", instructions: "merged: feat/other into dev" } });
			t.store.setWorkCommandDelivery(merge.id, "accepted");
		}
		if (reportSeq !== null) t.store.recordWorkUpdate(t.work.id, { sourceKey: "report", kind: "progress", commandSeq: reportSeq, summary: "working", details: {} });
		if (noise) {
			t.store.recordWatchAlert(t.work.id, { sourceKey: "watch:broken:1", commandSeq: 1, summary: "broken", details: { source: "watcher" } });
			t.store.recordWorkUpdate(t.work.id, { sourceKey: "observation", kind: "observation", commandSeq: 1, summary: "seen", details: {} });
		}
		if (decision) {
			t.store.createDecision({ ownerConv: "main", scope: `work:${t.work.id}`, workId: t.work.id, sourceSessionPath: t.work.sessionPath,
				sourceRequestId: "ask-1", sourceCommandSeq: 1, method: "question", permission: false, required: true, bindingState: "live",
				payload: { title: "Q", questions: [{ id: "q", header: "Q", question: "Q?", options: [{ label: "A" }] }] } });
		}
		t.backdate(["created_at", "accepted_at"]);
		t.world.lifecycle = lifecycle;
		t.world.pendingQuestions = pendingQuestions;
		t.event({ type: "agent_settled", reason: "stop" });
		await t.drain();
		const work = t.store.getWork(t.work.id);
		result = { status: work?.status, reason: work?.statusReason,
			alerts: t.alerts().map((u) => [u.sourceKey, u.commandSeq, (u.details as Record<string, unknown>).row]) };
		deepStrictEqual(t.errors, []);
	});
	return result;
}
/** The start command's id differs per rig, so bug 475 compares A2 alerts by kind, seq and row. */
const seqRows = (alerts: unknown[][]) => alerts.map(([key, seq, row]) => [String(key).startsWith("reconcile:reconcile_confirm_no_report:"), seq, row]);
const A2_ON_START = [[true, 1, "A2"]];
const view = (r: { status?: string; reason?: string | null; alerts: unknown[][] }) => [r.status, r.reason, seqRows(r.alerts)];
const RUNNING = ["running", "session_waiting", []];
/** A work that reported stays running with its report's reason. */
const REPORTED = ["running", "working", []];
const STOPPED = ["unknown", "runtime_not_running", []];

// Work 567c0b80 cause 1: the get_state read came between two engine turns of the same run (isStreaming false, lifecycle running),
// as recorded for works 9d34a0f1 (lifecycle seq 91) and df9b799d (seq 5 and 12, a rule re-injection turn after a repetition abort).
const BETWEEN_TURNS: Record<string, unknown> = {
	"9d34a0f1 seq 91": { state: "running", waitingOn: { children: 0, background: [{ source: "terminal-background-sessions", activeCount: 1 }, MONITOR] } },
	"df9b799d seq 5": { state: "running", waitingOn: { children: 0, background: [] } },
	"df9b799d seq 12": { state: "running", waitingOn: { children: 0, background: [] } },
};
/** df9b799d seq 8: the engine paused the run (repetition) and nothing is left to wake it. A real stop. */
const ENGINE_PAUSED_STOP = { state: "waiting_human", waitingOn: { children: 0, background: [] } };

/**
 * Work 567c0b80 cause 2 (work b2521145): the work reported `waiting` on seq 2, then main sent seq 3 with `payload` and the work
 * did not report on it. The session then settles in a human wait with nothing live. Returns [status, A2 alerts as [seq, row]].
 */
async function afterSilentInstruct(m: Modules, payload: Record<string, unknown>) {
	let result: unknown[] = [];
	await withRig(m, async (t) => {
		await t.bind();
		const main = t.store.getConversation("main")!.threadId!;
		const instruct = (requestKey: string, body: Record<string, unknown>) => {
			const command = t.store.addWorkCommand(t.work.id, { kind: "instruct", requestKey, sourceSessionPath: main, payload: body });
			t.store.setWorkCommandDelivery(command.id, "accepted");
			return command;
		};
		strictEqual(instruct("seq-2", { instructions: "check the plan" }).seq, 2);
		t.store.recordWorkUpdate(t.work.id, { sourceKey: "report-2", kind: "waiting", commandSeq: 2, summary: "waiting for the next instruction", details: {} });
		strictEqual(instruct("seq-3", payload).seq, 3);
		t.backdate(["created_at", "accepted_at"]);
		t.world.lifecycle = ENGINE_PAUSED_STOP;
		t.event({ type: "agent_settled", reason: "stop" });
		await t.drain();
		result = [t.store.getWork(t.work.id)?.status, t.alerts().map((u) => [u.commandSeq, (u.details as Record<string, unknown>).row])];
		deepStrictEqual(t.errors, []);
	});
	return result;
}

/**
 * Bug 943: a bound work whose session streams or not gets a read whose get_state answer is held back while `between` runs. Returns
 * the work after it, what the router told the watcher since the read was sent, and how many get_state commands that took.
 */
async function heldRead(m: Modules, streaming: boolean, between: (t: ReturnType<typeof rig>) => void) {
	const runtime: boolean[] = [];
	let result: { work: unknown[]; runtime: boolean[]; reads: number; alerts: unknown[][] } | null = null;
	const t = rig(m, { now: Date.now() }, { onRuntime: (_workId, value) => runtime.push(value) });
	try {
		await t.bind();
		t.backdate(["created_at", "accepted_at"]);
		t.world.streaming = streaming;
		runtime.length = 0;
		const before = t.world.stateReads;
		const held = t.holdState();
		const read = t.router.reconcile(t.work.id);
		await held.arrived;
		between(t);
		held.release();
		await read;
		await t.drain();
		const work = t.store.getWork(t.work.id);
		result = { work: [work?.status, work?.statusReason], runtime, reads: t.world.stateReads - before,
			alerts: seqRows(t.alerts().map((u) => [u.sourceKey, u.commandSeq, (u.details as Record<string, unknown>).row])) };
		deepStrictEqual(t.errors, []);
	} finally { t.cleanup(); }
	return result!;
}

async function closedBy(m: Modules, fields: Record<string, unknown>) {
	let result: { status: string | undefined; reason: string | null | undefined; audit: AuditLine[] } | null = null;
	await withRig(m, async (t) => {
		await t.bind();
		t.backdate(["created_at"]);
		t.event(fields);
		await t.drain();
		const work = t.store.getWork(t.work.id);
		result = { status: work?.status, reason: work?.statusReason, audit: [...t.audit] };
	});
	return result!;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "bug-343-a-session-waiting-for-children-or-background-work-is-kept-not-confirmed", run: ({ classifier: { classify } }) => {
		const waiting = { kind: "readable" as const, waiting: true, quiet: false, isStreaming: false, stateReadAt: AFTER };
		deepStrictEqual(classify(a2({ session: waiting })), keep("session_waiting"));
		const idle = a2();
		deepStrictEqual(classify(idle), { kind: "confirm", reason: "reconcile_confirm_no_report", evidence: full(idle, "A2") });
		// A session closed after the read is real loss even if it waited then.
		strictEqual(classify(d2({ session: { ...waiting, stateReadAt: CREATED } })).kind, "close");
	} },
	{ name: "classifier-rows-with-full-evidence", run: ({ classifier: { classify } }) => {
		const a1 = evidence();
		deepStrictEqual(classify(a1), { kind: "confirm", reason: "reconcile_confirm_undelivered", evidence: full(a1, "A1") });
		const atCreated = evidence({ session: { kind: "readable", waiting: false, quiet: true, isStreaming: false, stateReadAt: CREATED } });
		deepStrictEqual(classify(atCreated), { kind: "confirm", reason: "reconcile_confirm_undelivered", evidence: full(atCreated, "A1") });
		const admission = evidence({ status: "submitted", latest: { delivery: "pending", error: "open failed", admissionFailed: true } });
		deepStrictEqual(classify(admission), { kind: "confirm", reason: "reconcile_confirm_undelivered", evidence: full(admission, "A1") });
		const cancel = d1();
		deepStrictEqual(classify(cancel), { kind: "close", status: "cancelled", reason: "reconcile_cancel_unreachable", evidence: full(cancel, "D1") });
		const cancelRefused = d1({ session: refusedHard });
		deepStrictEqual(classify(cancelRefused), { kind: "close", status: "cancelled", reason: "reconcile_cancel_unreachable", evidence: full(cancelRefused, "D1") });
		const cancelClosed = d1({ session: { kind: "unread" }, lifecycle: closed() });
		deepStrictEqual(classify(cancelClosed), { kind: "close", status: "cancelled", reason: "reconcile_cancel_unreachable", evidence: full(cancelClosed, "D1") });
		const lost = d2();
		deepStrictEqual(classify(lost), { kind: "close", status: "failed", reason: "reconcile_session_closed", evidence: full(lost, "D2") });
		const lostCancel = d2({ latest: { kind: "cancel" } });
		deepStrictEqual(classify(lostCancel), { kind: "close", status: "cancelled", reason: "reconcile_cancel_unreachable", evidence: full(lostCancel, "D2") });
		const refused = evidence({ session: refusedHard, latest: { delivery: "pending", inSession: null } });
		deepStrictEqual(classify(refused), { kind: "confirm", reason: "reconcile_confirm_unreachable", evidence: full(refused, "A3") });
		const rejected = evidence({ latest: { delivery: "rejected", inSession: true } });
		deepStrictEqual(classify(rejected), { kind: "confirm", reason: "reconcile_confirm_unreachable", evidence: full(rejected, "A3") });
		const a4 = evidence({ status: "submitted", latest: { delivery: "pending" }, blockedBy: blocked() });
		deepStrictEqual(classify(a4), { kind: "confirm", reason: "reconcile_confirm_undelivered", evidence: full(a4, "A4", { blockedBy: a4.blockedBy }) });
		const noReport = a2();
		deepStrictEqual(classify(noReport), { kind: "confirm", reason: "reconcile_confirm_no_report", evidence: full(noReport, "A2") });
	} },
	{ name: "classifier-row-order", run: ({ classifier: { classify } }) => {
		const row = (e: ReconcileEvidence) => { const v = classify(e); return v.kind === "keep" ? null : v.evidence.row; };
		strictEqual(row(d1({ lifecycle: closed() })), "D1");
		strictEqual(row(d2({ latest: { delivery: "rejected" } })), "D2");
		strictEqual(row(evidence({ session: refusedHard })), "A3");
		strictEqual(row(evidence({ blockedBy: blocked() })), "A1");
	} },
	{ name: "classifier-each-guard-alone-keeps", run: ({ classifier: { classify } }) => {
		const cases: [Patch, string][] = [
			[{ omoReady: false }, "omo_not_ready"], [{ evaluatedAfterDispatch: false }, "dispatch_not_settled"],
			[{ session: { kind: "readable", waiting: false, quiet: false, isStreaming: true, stateReadAt: AFTER } }, "streaming"], [{ children: 1 }, "children_active"],
			[{ openDecisions: 1 }, "open_decisions"], [{ inFlight: true }, "dispatch_in_flight"], [{ answerStopped: true }, "answer_stopped"], [{ held: true }, "held"],
		];
		for (const [patch, why] of cases) {
			deepStrictEqual(classify(d1(patch)), keep(why), `D1 ${why}`);
			deepStrictEqual(classify(evidence(patch)), keep(why), `A1 ${why}`);
		}
		for (const status of ["completed", "failed", "cancelled", "waiting_input"] as const) {
			deepStrictEqual(classify(d2({ status })), keep("status_settled"), status);
			deepStrictEqual(classify(evidence({ status })), keep("status_settled"), status);
		}
		const retry = { kind: "refused" as const, retryable: true, error: "host_memory_pressure" };
		deepStrictEqual(classify(d1({ lifecycle: closed(), session: retry })), keep("retryable_refusal"));
		deepStrictEqual(classify(evidence({ latest: null })), keep("no_command"));
	} },
	{ name: "classifier-unknown-children-keep-closes-but-allow-a1-and-a4", run: ({ classifier: { classify } }) => {
		deepStrictEqual(classify(d1({ children: null })), keep("children_unknown"));
		deepStrictEqual(classify(d2({ children: null })), keep("children_unknown"));
		deepStrictEqual(classify(evidence({ children: null, latest: { delivery: "rejected" } })), keep("children_unknown"));
		deepStrictEqual(classify(a2({ children: null })), keep("children_unknown"));
		strictEqual(classify(evidence({ children: null })).kind, "confirm");
		strictEqual(classify(evidence({ children: null, latest: { delivery: "pending" }, blockedBy: blocked() })).kind, "confirm");
	} },
	{ name: "classifier-fresh-reads-and-close-event-timing", run: ({ classifier: { classify } }) => {
		const stale = { kind: "readable" as const, waiting: false, quiet: false, isStreaming: true, stateReadAt: CREATED };
		strictEqual(classify(d2({ session: stale })).kind, "close", "a streaming read before the close is ignored");
		deepStrictEqual(classify(d2({ session: { ...stale, stateReadAt: AFTER } })), keep("streaming"), "a read at the close counts");
		deepStrictEqual(classify(d2({ session: { ...stale, stateReadAt: LATER } })), keep("streaming"));
		const quiet = { kind: "readable" as const, waiting: false, quiet: true, isStreaming: false, stateReadAt: CREATED };
		strictEqual(classify(d2({ session: quiet })).kind, "close");
		deepStrictEqual(classify(d2({ session: quiet, lifecycle: closed(CREATED) })), keep("no_row"), "a close at the command's creation is not after it");
		deepStrictEqual(classify(d2({ session: quiet, lifecycle: closed(BEFORE) })), keep("no_row"));
		for (const reason of ["handoff_parked", "generation_ended"]) deepStrictEqual(classify(d2({ session: quiet, lifecycle: closed(AFTER, reason) })), keep("no_row"), reason);
		deepStrictEqual(classify(d1({ session: { kind: "readable", waiting: false, quiet: true, isStreaming: false, stateReadAt: BEFORE } })), keep("no_row"), "D1 needs a read after creation");
		deepStrictEqual(classify(d1({ session: { kind: "unread" } })), keep("no_row"));
	} },
	{ name: "classifier-a1-a4-a2-boundaries-keep", run: ({ classifier: { classify } }) => {
		deepStrictEqual(classify(evidence({ latest: { inSession: true } })), keep("no_row"), "found in the session");
		deepStrictEqual(classify(evidence({ latest: { inSession: null }, session: { kind: "unread" } })), keep("no_row"), "session not read");
		deepStrictEqual(classify(evidence({ session: { kind: "readable", waiting: false, quiet: true, isStreaming: false, stateReadAt: BEFORE } })), keep("no_row"), "read before creation");
		deepStrictEqual(classify(evidence({ status: "submitted", latest: { delivery: "pending", error: "x" } })), keep("no_row"), "error without admission failure");
		deepStrictEqual(classify(evidence({ status: "submitted", latest: { delivery: "pending" } })), keep("no_row"), "K: nothing blocking");
		deepStrictEqual(classify(evidence({ status: "submitted", latest: { delivery: "pending" }, blockedBy: blocked(true) })), keep("no_row"));
		deepStrictEqual(classify(evidence({ status: "submitted", latest: { delivery: "pending" }, blockedBy: blocked(false, "accepted") })), keep("no_row"));
		deepStrictEqual(classify(evidence({ status: "submitted", latest: { delivery: "pending", error: "x" }, blockedBy: blocked() })), keep("no_row"));
		deepStrictEqual(classify(a2({ latest: { acceptedAt: LATER }, blockedBy: blocked() })), keep("no_row"), "accepted latest with a blocked-shaped earlier command");
		deepStrictEqual(classify(a2({ latest: { acceptedAt: AFTER } })), keep("no_row"), "a read at acceptance is not after it");
		deepStrictEqual(classify(a2({ latest: { acceptedAt: LATER } })), keep("no_row"));
		deepStrictEqual(classify(a2({ latest: { kind: "cancel" } })), keep("no_row"), "accepted cancel");
		deepStrictEqual(classify(a2({ latest: { reported: true } })), keep("no_row"), "reported");
		deepStrictEqual(classify(d2({ latest: { reported: true } })), keep("no_row"), "reported before close");
	} },
	{ name: "retryable-refusals", run: ({ classifier: { retryableRefusal } }) => {
		deepStrictEqual([retryableRefusal("host_memory_pressure", null), retryableRefusal("session_closing", null), retryableRefusal("x", 500), retryableRefusal(null, 0)],
			[true, true, true, true]);
		deepStrictEqual([retryableRefusal("session_missing", null), retryableRefusal(null, null)], [false, false]);
	} },
	{ name: "t4-session-closed-event-alone-closes-through-the-routers-own-schedule", run: async (m) => {
		const result = await closedBy(m, { type: "session_closed", reason: "error" });
		deepStrictEqual([result.status, result.reason], ["failed", "reconcile_session_closed"]);
		strictEqual(result.audit.length, 1);
		const line = result.audit[0]!;
		deepStrictEqual([line.verdict, line.method, line.ok, line.trigger, line.actor], ["act", "state", true, "work_event", "reconcile"]);
		deepStrictEqual({ ...(line.evidence?.lifecycle as Record<string, unknown>), at: "" }, { kind: "closed", reason: "error", at: "" });
	} },
	{ name: "t4-parked-synthetic-and-generation-ended-closes-are-not-loss", run: async (m) => {
		for (const fields of [{ type: "session_parked", reason: "error" }, { type: "session_closed", reason: "error", synthetic: true },
			{ type: "session_closed", reason: "handoff_parked" }, { type: "session_closed", reason: "generation_ended" }]) {
			const result = await closedBy(m, fields);
			notStrictEqual(result.reason, "reconcile_session_closed", JSON.stringify(fields));
			deepStrictEqual(result.audit, [], JSON.stringify(fields));
		}
	} },
	{ name: "t3-agent-settled-event-alone-asks-main-with-the-localized-summary", run: (m) => withRig(m, async (t) => {
		const previous = m.text.serverLanguage();
		m.text.setServerLanguage(() => "ko");
		try {
			await t.bind();
			t.backdate(["created_at", "accepted_at"]);
			t.event({ type: "agent_settled", reason: "stop" });
			await t.drain();
			const alerts = t.alerts();
			deepStrictEqual(alerts.map((u) => u.sourceKey), [`reconcile:reconcile_confirm_no_report:${t.command.id}`]);
			const text = m.watch.RECONCILE_CONFIRM_SUMMARIES.reconcile_confirm_no_report!;
			ok(text.ko !== text.en && text.ko.length > 0);
			strictEqual(alerts[0]!.summary, text.ko);
			deepStrictEqual(t.audit.map((line) => [line.verdict, line.id]), [["confirm", `reconcile:reconcile_confirm_no_report:${t.command.id}`]]);
		} finally {
			m.text.setServerLanguage(() => previous);
		}
	}) },
	{ name: "t2-refused-restart-read-still-schedules-and-asks-main", run: (m) => withRig(m, async (t) => {
		t.store.setWorkCommandDelivery(t.command.id, "sending");
		t.store.setWorkCommandDelivery(t.command.id, "unknown", { error: "socket_lost" });
		t.world.openError = new m.client.OmoCommandError("open_session", "session_file_corrupt");
		await t.router.onStatus("ready");
		await t.drain();
		deepStrictEqual(t.alerts().map((u) => u.sourceKey), [`reconcile:reconcile_confirm_unreachable:${t.command.id}`]);
		notStrictEqual(t.store.getWork(t.work.id)?.status, "failed");
	}) },
	{ name: "f1-bind-asks-omo-for-child-tasks-by-durable-id-so-a-loss-close-closes", run: (m) => withChildTasks(m, async (t, seen) => {
		const path = t.work.sessionPath;
		t.world.taskList = { parent_session_id: `durable:${path}`, tasks: [{ status: "completed" }] };
		await t.bind();
		deepStrictEqual(t.world.asked, [{ sessionId: path, name: "omo.task.list", data: { parent_session_id: `durable:${path}` } }]);
		deepStrictEqual(seen, [[{ status: "completed" }]]);
		t.backdate(["created_at"]);
		t.event({ type: "session_closed", reason: "error" });
		await t.drain();
		const work = t.store.getWork(t.work.id);
		deepStrictEqual([work?.status, work?.statusReason, t.errors], ["failed", "reconcile_session_closed", []]);
	}) },
	{ name: "f1-no-list-a-refusal-a-stale-bind-or-no-durable-id-leave-children-unknown", run: async (m) => {
		for (const answer of [{ kind: "not_found", reason: "No such parent session on this connection." }, { tasks: "none" },
			new m.client.OmoCommandError("extension_request", "Unknown extension RPC request: omo.task.list")]) {
			await withChildTasks(m, async (t, seen) => {
				t.world.taskList = answer;
				await t.bind();
				strictEqual(t.world.asked.length, 1);
				deepStrictEqual([seen, t.errors], [[], []], JSON.stringify(answer));
				t.backdate(["created_at"]);
				t.event({ type: "session_closed", reason: "error" });
				await t.drain();
				notStrictEqual(t.store.getWork(t.work.id)?.status, "failed", JSON.stringify(answer));
			});
		}
		await withChildTasks(m, async (t, seen) => {
			const lost = new Error("socket_lost");
			t.world.taskList = lost;
			await t.bind();
			deepStrictEqual([seen, t.errors], [[], [lost]], "a transport failure is reported, not hidden");
		});
		await withChildTasks(m, async (t, seen) => {
			const gate = Promise.withResolvers<unknown>();
			t.world.taskList = gate.promise;
			await t.bind();
			t.event({ type: "session_parked", reason: "idle" });
			gate.resolve({ tasks: [] });
			await t.drain();
			deepStrictEqual(seen, [], "an answer for a binding that is gone is dropped");
		});
		await withChildTasks(m, async (t) => {
			t.world.durable = false;
			await t.bind();
			deepStrictEqual(t.world.asked, [], "no durable id, no read");
		});
	} },
	{ name: "f1-children-learned-after-the-restart-evaluation-re-run-it", run: (m) => withChildTasks(m, async (t) => {
		const gate = Promise.withResolvers<unknown>();
		t.world.taskList = gate.promise;
		await t.bind();
		t.backdate(["created_at", "accepted_at"]);
		await t.router.reconcile(t.work.id);
		await t.drain();
		deepStrictEqual(t.alerts(), [], "unknown children keep the A2 confirm");
		gate.resolve({ tasks: [] });
		await t.drain();
		deepStrictEqual(t.alerts().map((u) => u.sourceKey), [`reconcile:reconcile_confirm_no_report:${t.command.id}`]);
	}) },
	// Bug 290: once a bind learns the child tasks, a rejected leftover is an A3 confirm (one alert, none on a re-run), while a
	// received command with a report stays quiet. The session-controls restart contract relies on the quiet shape.
	{ name: "bug290-known-children-alert-a-rejected-leftover-once-and-keep-a-reported-work-quiet", run: async (m) => {
		await withChildTasks(m, async (t) => {
			t.world.taskList = { tasks: [] };
			await t.bind();
			t.store.recordWorkUpdate(t.work.id, { sourceKey: "progress-1", kind: "progress", commandSeq: t.command.seq, summary: "progress", details: {} });
			t.backdate(["created_at", "accepted_at"]);
			await t.router.reconcile(t.work.id);
			await t.drain();
			deepStrictEqual([t.alerts(), t.audit, t.errors], [[], [], []], "a reported, received command is no reconcile row");
		});
		for (const [answer, expected] of [[{ tasks: [] }, 1], [{ kind: "not_found" }, 0]] as const) {
			await withChildTasks(m, async (t) => {
				t.world.taskList = answer;
				t.store.setWorkCommandDelivery(t.command.id, "rejected");
				await t.router.onStatus("ready");
				await t.drain();
				await t.router.reconcile(t.work.id);
				await t.drain();
				const keys = Array.from({ length: expected }, () => `reconcile:reconcile_confirm_unreachable:${t.command.id}`);
				deepStrictEqual(t.alerts().map((u) => u.sourceKey), keys, JSON.stringify(answer));
				strictEqual(t.store.getWork(t.work.id)?.status, "submitted", "a confirm does not close the work");
			});
		}
	} },
	// Each case result is [status, statusReason, A2 alerts]; every case is compared at once, so a failure shows them all.
	{ name: "bug-475-a-merge-notice-is-not-the-command-a-quiet-work-answers", run: async (m) => {
		const seen = {
			// (a) The incident: notice last, a synthetic human wait over the live monitor.
			a: view(await settledIn(m, waitingHuman([MONITOR]))),
			// (b) A work that really ended after the notice is judged on the command before it.
			bReported: view(await settledIn(m, { state: "done" })),
			bUnreported: view(await settledIn(m, { state: "done" }, { reportSeq: null })),
			// A report sent with the notice's seq (the highest the work received) answers the command before it, as in the store.
			bReportedOnNotice: view(await settledIn(m, { state: "done" }, { reportSeq: 2 })),
		};
		deepStrictEqual(seen, { a: REPORTED, bReported: STOPPED, bUnreported: [...STOPPED.slice(0, 2), A2_ON_START], bReportedOnNotice: STOPPED });
	} },
	// Bug 887: the start command is received and the session read idle once. Then something that asks for no report goes in, and nothing
	// has read the session since: that old read says nothing about the turn which runs now, or which the new message starts.
	{ name: "bug-887-an-idle-read-from-before-a-newer-message-is-no-stop", run: async (m) => {
		const seen: Record<string, unknown> = {};
		for (const [name, turn, payload] of [["message of the user, turn runs", true, { instructions: "go on", report: "none" }], ["merge notice, turn runs", true, { notice: "merge", instructions: "merged" }],
			["message of the user, between turns", false, { instructions: "go on", report: "none" }]] as const) await withRig(m, async (t) => {
			await t.bind();
			t.backdate(["created_at", "accepted_at"]);
			if (turn) t.event({ type: "agent_start" });
			const message = t.store.addWorkCommand(t.work.id, { kind: "instruct", requestKey: "later", sourceSessionPath: t.work.sessionPath, payload });
			await t.router.dispatch(t.work.id);
			await t.drain();
			seen[name] = [t.store.getWorkCommand(message.id)?.delivery, seqRows(t.alerts().map((u) => [u.sourceKey, u.commandSeq, (u.details as Record<string, unknown>).row]))];
		});
		deepStrictEqual(seen, { "message of the user, turn runs": ["accepted", []], "merge notice, turn runs": ["accepted", []], "message of the user, between turns": ["accepted", []] });
	} },
	// Bug 887: while an update moves the session to the next engine, the old engine reads idle. The work goes on in the next one.
	{ name: "bug-887-a-session-that-moves-to-the-next-engine-is-no-stop", run: async (m) => {
		const seen: unknown[] = [];
		for (const moving of [true, false]) {
			const t = rig(m, { now: Date.now() }, { moving: () => moving });
			try {
				await t.bind();
				t.backdate(["created_at", "accepted_at"]);
				t.event({ type: "agent_settled", reason: "stop" });
				await t.drain();
				seen.push(seqRows(t.alerts().map((u) => [u.sourceKey, u.commandSeq, (u.details as Record<string, unknown>).row])));
			} finally { t.cleanup(); }
		}
		deepStrictEqual(seen, [[], A2_ON_START]);
	} },
	// Bug 943: the read was sent while the turn ran and is answered after its end. It must not put the work back to running.
	{ name: "bug-943-a-read-from-before-the-end-of-a-turn-is-read-again", run: async (m) => {
		deepStrictEqual(await heldRead(m, true, (t) => {
			t.world.streaming = false;
			t.event({ type: "agent_settled", reason: "stop" });
		}), { work: ["unknown", "runtime_not_running"], runtime: [false], reads: 2, alerts: A2_ON_START });
	} },
	// Bug 943: the other side. The read was sent while the session was idle and is answered after a turn began.
	{ name: "bug-943-a-read-from-before-the-start-of-a-turn-is-read-again", run: async (m) => {
		deepStrictEqual(await heldRead(m, false, (t) => {
			t.world.streaming = true;
			t.event({ type: "agent_start" });
		}), { work: ["running", "agent_start"], runtime: [true], reads: 2, alerts: [] });
	} },
	// Bug 943: only a start or an end of a turn makes a read old. The settle of a closing session is none: it cannot be read.
	{ name: "bug-943-other-events-and-the-settle-of-a-closing-session-read-once", run: async (m) => {
		const seen = await heldRead(m, true, (t) => {
			t.event({ type: "turn_end" });
			t.event({ type: "message_end" });
			t.event({ type: "agent_settled", reason: "session_closed" });
		});
		deepStrictEqual([seen.work[0], seen.runtime, seen.reads], ["running", [true], 1]);
	} },
	// Bug 943: a session that was parked after the turn ended is not read again, which would open it, and the old answer is dropped.
	{ name: "bug-943-a-read-of-a-session-that-was-parked-is-dropped", run: async (m) => {
		const seen = await heldRead(m, true, (t) => {
			t.event({ type: "agent_settled", reason: "stop" });
			t.event({ type: "session_parked" });
		});
		deepStrictEqual([seen.runtime, seen.reads], [[], 1]);
	} },
	// Bug 943: the user's answer stop read "it runs", then the engine refused the hold. After a turn end that is not true any more.
	{ name: "bug-943-a-failed-answer-stop-after-the-turn-ended-is-read-again", run: async (m) => {
		const seen: unknown[] = [];
		for (const ended of [true, false]) await withRig(m, async (t) => {
			await t.bind();
			t.backdate(["created_at", "accepted_at"]);
			t.world.streaming = true;
			t.event({ type: "agent_start" });
			t.world.interruptError = new Error("interrupt_failed");
			const before = t.world.stateReads;
			const held = t.holdState();
			const stop = t.router.stopAnswer(t.work.id);
			await held.arrived;
			if (ended) {
				t.world.streaming = false;
				t.event({ type: "agent_settled", reason: "stop" });
				await t.drain();
			}
			held.release();
			await rejects(stop, /interrupt_failed/);
			await t.drain();
			const work = t.store.getWork(t.work.id);
			// The settle's own read is one of them.
			seen.push([work?.status, work?.statusReason, t.world.stateReads - before]);
			deepStrictEqual(t.errors, []);
		});
		deepStrictEqual(seen, [["unknown", "runtime_not_running", 3], ["running", "answer_stop_failed", 1]]);
	} },
	{ name: "bug-475-a-human-wait-over-live-child-or-background-work-keeps-the-work-running", run: async (m) => {
		const seen: Record<string, unknown> = {};
		const expected: Record<string, unknown> = {};
		// (c) No notice: the waits under a human wait keep the work running, reported or not.
		for (const reportSeq of [1, null]) {
			seen[`c monitor ${reportSeq}`] = view(await settledIn(m, waitingHuman([MONITOR]), { notice: false, reportSeq }));
			seen[`c children ${reportSeq}`] = view(await settledIn(m, waitingHuman([], 1), { notice: false, reportSeq }));
			expected[`c monitor ${reportSeq}`] = expected[`c children ${reportSeq}`] = reportSeq === null ? RUNNING : REPORTED;
		}
		// (d) Nothing left to wake the work: a real stop still asks main, with and without the notice.
		for (const lifecycle of [{ state: "done" }, waitingHuman([]), waitingHuman([{ ...MONITOR, activeCount: 0 }]),
			{ state: "paused", waitingOn: { children: 1, background: [MONITOR], human: [] } }, { state: "held", waitingOn: { children: 0, background: [MONITOR], human: [] } }]) {
			for (const notice of [false, true]) {
				const key = `d ${JSON.stringify(lifecycle)} notice=${notice}`;
				seen[key] = view(await settledIn(m, lifecycle, { notice, reportSeq: null }));
				expected[key] = [...STOPPED.slice(0, 2), A2_ON_START];
			}
		}
		// A watcher alert or an observation on the command is no report of the work: a real stop still asks main.
		for (const notice of [false, true]) {
			seen[`d noise notice=${notice}`] = view(await settledIn(m, { state: "done" }, { notice, reportSeq: null, noise: true }));
			expected[`d noise notice=${notice}`] = [...STOPPED.slice(0, 2), A2_ON_START];
		}
		deepStrictEqual(seen, expected);
	} },
	{ name: "bug-475-an-open-question-is-not-hidden-by-live-background-work", run: async (m) => {
		// (e) The engine lists the work's unanswered question: the gateway reads that as before, monitor or not.
		const open = [{ id: "ask-1", questions: [{ id: "q" }] }];
		for (const background of [[], [MONITOR]]) {
			const asked = await settledIn(m, waitingHuman(background, 0, [{ requestId: "ask-1" }]), { notice: false, reportSeq: null, pendingQuestions: open, decision: true });
			deepStrictEqual(asked, { status: "unknown", reason: "runtime_not_running", alerts: [] }, `(e) ${background.length}`);
		}
	} },
	// Agent isolation todo 18 (verify-attempt-1 F-D1): after a session Stop the engine's lifecycle is `paused` (its session hold ranks
	// above background waits) while an execution that survived the Stop is still live. A cancel whose answer was lost must not close
	// as cancelled from that idle read; it closes once a read shows every owned execution ended.
	{ name: "t18-d1-a-lost-cancel-closes-only-after-a-read-shows-every-owned-execution-ended", run: (m) => withRig(m, async (t) => {
		await t.bind();
		const cancel = t.store.addWorkCommand(t.work.id, { kind: "cancel", requestKey: "cancel:t18", sourceSessionPath: t.work.sessionPath, payload: { mode: "interrupt" } });
		// The Stop was sent and its answer was lost.
		t.store.setWorkCommandDelivery(cancel.id, "sending");
		t.store.setWorkCommandDelivery(cancel.id, "unknown");
		t.backdate(["created_at"]);
		const paused = (activeCount: number) => ({ state: "paused", waitingOn: { children: 0, background: [{ source: "terminal-sessions", activeCount }], human: [] } });
		t.world.lifecycle = paused(1);
		t.event({ type: "agent_settled", reason: "stop" });
		await t.drain();
		const live = t.store.getWork(t.work.id);
		deepStrictEqual([live?.status === "cancelled", t.alerts().length], [false, 0]);
		t.world.lifecycle = paused(0);
		t.event({ type: "agent_settled", reason: "stop" });
		await t.drain();
		const ended = t.store.getWork(t.work.id);
		deepStrictEqual([ended?.status, ended?.statusReason], ["cancelled", "reconcile_cancel_unreachable"]);
		deepStrictEqual(t.errors, []);
	}) },
	{ name: "t18-d1-classifier-needs-a-quiet-read-to-close-a-cancel-from-an-idle-session", run: ({ classifier: { classify } }) => {
		const read = (quiet: boolean | null) => ({ kind: "readable" as const, waiting: false, quiet, isStreaming: false, stateReadAt: AFTER });
		deepStrictEqual(classify(d1({ session: read(false) })), keep("owned_running"));
		notStrictEqual(classify(d1({ session: read(null) })).kind, "close");
		const quiet = d1({ session: read(true) });
		deepStrictEqual(classify(quiet), { kind: "close", status: "cancelled", reason: "reconcile_cancel_unreachable", evidence: full(quiet, "D1") });
		// A closed session or a hard refusal still closes: no execution of that session can run on.
		strictEqual(classify(d1({ session: { kind: "unread" }, lifecycle: closed() })).kind, "close");
		strictEqual(classify(d1({ session: refusedHard })).kind, "close");
	} },
	{ name: "bug-475-session-waiting-reads-the-engine-waits", run: ({ work: { sessionWaiting } }) => {
		const waits = (lifecycle: unknown, extra: Record<string, unknown> = {}) => sessionWaiting({ isStreaming: false, lifecycle, ...extra } as never);
		deepStrictEqual([waits({ state: "waiting_children" }), waits({ state: "waiting_background" })], [true, true], "bug 343");
		deepStrictEqual([waits(waitingHuman([MONITOR])), waits(waitingHuman([], 1)), waits(waitingHuman([{ source: "eval", activeCount: 2 }, MONITOR]))], [true, true, true]);
		deepStrictEqual([waits(waitingHuman([])), waits(waitingHuman([{ ...MONITOR, activeCount: 0 }])), waits(waitingHuman([], 0)), waits({ state: "waiting_human" })],
			[false, false, false, false], "no live wait under the human wait");
		deepStrictEqual([waits({ state: "waiting_human", waitingOn: { children: "1", background: {} } }), waits({ state: "waiting_human", waitingOn: { children: 0, background: [null, { activeCount: "1" }] } }),
			waits({ state: "waiting_human", waitingOn: null })], [false, false, false], "malformed waits");
		for (const state of ["paused", "held", "done", "failed"]) strictEqual(waits({ state, waitingOn: { children: 1, background: [MONITOR] } }), false, state);
		deepStrictEqual([waits(waitingHuman([MONITOR]), { pendingQuestions: [{ id: "ask-1" }] }), waits(waitingHuman([MONITOR]), { pendingDialogs: [{ id: "d-1" }] })],
			[false, false], "an open question or dialog is a person's wait");
		deepStrictEqual([waits(waitingHuman([MONITOR]), { pendingQuestions: [], pendingDialogs: [] }), waits(waitingHuman([MONITOR]), { pendingQuestions: null })], [true, true]);
	} },
	// Work 567c0b80 cause 1: the engine runs the next turn of the same run, so a read between turns is no stop.
	{ name: "stall-567-session-waiting-counts-every-active-engine-state", run: ({ work: { sessionWaiting } }) => {
		const waits = (lifecycle: unknown) => sessionWaiting({ isStreaming: false, lifecycle } as never);
		deepStrictEqual(Object.values(BETWEEN_TURNS).map(waits), [true, true, true]);
		deepStrictEqual([waits({ state: "running" }), waits({ state: "running", waitingOn: null })], [true, true]);
		strictEqual(waits(ENGINE_PAUSED_STOP), false, "a paused run with nothing live is a stop");
	} },
	{ name: "stall-567-a-read-between-engine-turns-keeps-the-work-and-a-real-stop-still-asks-main", run: async (m) => {
		const seen: Record<string, unknown> = {};
		const expected: Record<string, unknown> = {};
		for (const [key, lifecycle] of Object.entries(BETWEEN_TURNS)) {
			seen[key] = view(await settledIn(m, lifecycle, { notice: false, reportSeq: null }));
			expected[key] = RUNNING;
		}
		seen["df9b799d seq 8"] = view(await settledIn(m, ENGINE_PAUSED_STOP, { notice: false, reportSeq: null }));
		expected["df9b799d seq 8"] = [...STOPPED.slice(0, 2), A2_ON_START];
		deepStrictEqual(seen, expected);
	} },
	// Work 567c0b80 cause 2: main's instruct with `no_report` (payload report "none") needs no report, so a quiet work is judged on the
	// command before it, which the work answered with a wait, and that wait stands (bug 767). The same instruct without the flag still asks main.
	{ name: "stall-567-a-no-report-instruct-is-not-the-command-a-quiet-work-answers", run: async (m) => {
		deepStrictEqual({
			noReport: await afterSilentInstruct(m, { instructions: "wait for a later instruction", report: "none" }),
			proseOnly: await afterSilentInstruct(m, { instructions: "wait for a later instruction; no answer needed" }),
		}, { noReport: ["waiting", []], proseOnly: ["unknown", [[3, "A2"]]] });
	} },
	{ name: "stall-567-asks-no-report-is-a-merge-notice-or-report-none", run: ({ notice: { asksNoReport, isGatewayNotice } }) => {
		deepStrictEqual([asksNoReport({ notice: "merge", instructions: "merged" }), asksNoReport({ instructions: "x", report: "none" })], [true, true]);
		deepStrictEqual([asksNoReport({ instructions: "x" }), asksNoReport({ instructions: "x", report: "all" }), asksNoReport({ notice: "other" }),
			asksNoReport(null), asksNoReport([]), asksNoReport("none"), asksNoReport(undefined)], [false, false, false, false, false, false, false]);
		strictEqual(isGatewayNotice({ instructions: "x", report: "none" }), false, "a no-report instruct is still main's own command");
	} },
];

export const load = async (src: string, _root: string): Promise<Modules> => ({
	classifier: await import(join(src, "housekeeping/reconcile/work.ts")),
	work: await import(join(src, "work.ts")),
	store: await import(join(src, "store.ts")),
	client: await import(join(src, "omo/client.ts")),
	text: await import(join(src, "server-text.ts")),
	watch: await import(join(src, "work-watch.ts")),
	notice: await import(join(src, "merge/notice.ts")),
});
