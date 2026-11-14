import type { ReconcileEvidence, ReconcileVerdict } from "./work.ts";

/**
 * Bug 335: a long-stalled unfinished work that no row of the evidence table (./work.ts) decides, e.g. a work whose last
 * command was received and answered with a progress report, after which the engine connection was cut. Once nothing real
 * happened in the work for the stall time (operator decision 2026-11-14: 24 hours), the WorkRouter reads the whole work
 * session and this check decides from that record. The stall time only opens the session read; a closure always needs the
 * session evidence below, so time alone never closes a work (the 2026-11-04 rule in ./work.ts). Goal achievement is judged
 * by rules from the record (operator decision 2026-11-14), never by a model. Pure: the evaluation time comes in as `now`.
 */
export const STALL_MS = 24 * 60 * 60 * 1000;

/** Keep verdicts of `classify` the stall check takes over: no row matched, or a row waited only for the child count. */
const TAKEOVER: ReadonlySet<string> = new Set(["no_row", "children_unknown"]);
/** Session lifecycle states (senpi SessionLifecycleState) in which a run, a sub-task or a background process still runs. */
const ACTIVE: ReadonlySet<string> = new Set(["running", "waiting_children", "waiting_background"]);
/** States in which nothing runs: the run ended, waits for a human, or is held. Any other value is unknown. */
const ENDED: ReadonlySet<string> = new Set(["waiting_human", "paused", "held", "done", "failed", "cancelled"]);
const DONE_TODO: ReadonlySet<string> = new Set(["completed", "abandoned"]);

export interface SessionEntry {
	readonly type: string;
	readonly customType?: string;
	readonly data?: unknown;
	readonly timestamp?: unknown;
}

export interface SessionRecord {
	/** Latest real activity: a message (command, model reply, tool result) or a work report. Null when none has a time. */
	readonly lastActivityAt: string | null;
	/** The state of the latest session-lifecycle entry; null when the session has none. */
	readonly lifecycle: string | null;
	/** The latest todo list: open tasks (not completed or abandoned) and done tasks; null without a list. */
	readonly todo: { readonly open: number; readonly done: number } | null;
	readonly lastReport: { readonly kind: string; readonly commandSeq: number; readonly at: string | null } | null;
}

export interface StallResult {
	readonly verdict: ReconcileVerdict;
	/** When the evaluation must run again (epoch ms); null when no later time can change the verdict by itself. */
	readonly recheckAt: number | null;
}

function object(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

const at = (iso: string) => Date.parse(iso);

/** A classify keep the stall check may take over: the latest command is a received instruction and the session is idle. */
export function stallCandidate(verdict: ReconcileVerdict, e: ReconcileEvidence): boolean {
	const latest = e.latest;
	return verdict.kind === "keep" && TAKEOVER.has(verdict.why) && latest !== null && latest.kind !== "cancel" &&
		latest.delivery === "accepted" && e.session.kind === "readable" && !e.session.isStreaming;
}

export function stallDueAt(storeActivityAt: string, stallMs: number = STALL_MS): number {
	return at(storeActivityAt) + stallMs;
}

export function sessionRecord(entries: readonly SessionEntry[], workId: string): SessionRecord {
	let lastActivityAt: string | null = null;
	let lifecycle: string | null = null;
	let todo: SessionRecord["todo"] = null;
	let lastReport: SessionRecord["lastReport"] = null;
	for (const entry of entries) {
		const time = typeof entry.timestamp === "string" && Number.isFinite(at(entry.timestamp)) ? entry.timestamp : null;
		const data = object(entry.data) ? entry.data : null;
		const report = entry.type === "custom" && entry.customType === "zgw.work_report";
		if ((entry.type === "message" || report) && time !== null && (lastActivityAt === null || at(time) > at(lastActivityAt))) lastActivityAt = time;
		if (entry.type !== "custom" || data === null) continue;
		if (entry.customType === "session-lifecycle" && typeof data.state === "string") lifecycle = data.state;
		if (entry.customType === "senpi.todo-state" && Array.isArray(data.phases)) todo = countTodo(data.phases);
		if (report && data.work_id === workId && typeof data.kind === "string" && Number.isSafeInteger(data.command_seq)) {
			lastReport = { kind: data.kind, commandSeq: data.command_seq as number, at: time };
		}
	}
	return { lastActivityAt, lifecycle, todo, lastReport };
}

function countTodo(phases: readonly unknown[]): { open: number; done: number } {
	let open = 0;
	let done = 0;
	for (const phase of phases) {
		if (!object(phase) || !Array.isArray(phase.tasks)) continue;
		for (const task of phase.tasks) {
			if (object(task) && typeof task.status === "string" && DONE_TODO.has(task.status)) done++;
			else open++;
		}
	}
	return { open, done };
}

/**
 * Decides a stall candidate from its whole-session record (null: the session could not be read). Rows:
 * - S1 close (failed, reconcile_stalled): no activity for the stall time, nothing runs (lifecycle ended), no child task,
 *   and the goal is not done (the todo list has open tasks, or there is no list).
 * - S2 confirm (reconcile_confirm_stalled): stalled, but the child count or the lifecycle is unknown, or every todo task is
 *   done without a completed report. Main asks the operator.
 */
export function classifyStall(e: ReconcileEvidence, record: SessionRecord | null, storeActivityAt: string, now: number, stallMs: number = STALL_MS): StallResult {
	const latest = e.latest!;
	if (record === null) return { verdict: keep("stall_session_unread"), recheckAt: null };
	const last = Math.max(at(storeActivityAt), record.lastActivityAt === null ? -Infinity : at(record.lastActivityAt));
	if (now - last < stallMs) return { verdict: keep("stall_recent_activity"), recheckAt: last + stallMs };
	if (record.lifecycle !== null && ACTIVE.has(record.lifecycle)) return { verdict: keep("stall_still_running"), recheckAt: null };
	const ambiguous = e.children === null ? "children_unknown"
		: record.lifecycle === null || !ENDED.has(record.lifecycle) ? "lifecycle_unknown"
		: record.todo !== null && record.todo.open === 0 && record.todo.done > 0 ? "todo_done_without_report"
		: null;
	const evidence: Record<string, unknown> = {
		row: ambiguous === null ? "S1" : "S2",
		commandId: latest.id,
		commandSeq: latest.seq,
		kind: latest.kind,
		delivery: latest.delivery,
		session: e.session,
		lastActivityAt: new Date(last).toISOString(),
		stalledMs: now - last,
		stallMs,
		lifecycle: record.lifecycle,
		children: e.children,
		todo: record.todo,
		lastReport: record.lastReport,
		...(ambiguous === null ? {} : { ambiguous }),
	};
	return {
		verdict: ambiguous === null
			? { kind: "close", status: "failed", reason: "reconcile_stalled", evidence }
			: { kind: "confirm", reason: "reconcile_confirm_stalled", evidence },
		recheckAt: null,
	};
}

function keep(why: string): ReconcileVerdict {
	return { kind: "keep", why };
}
