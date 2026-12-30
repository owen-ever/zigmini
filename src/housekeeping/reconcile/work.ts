import type { WorkCommand, WorkStatus } from "../../store.ts";

/**
 * Evidence-only reconcile classifier for unfinished works (bug 282, .omo/plans/submitted-work-gc.md "State transition
 * table", renamed by .omo/plans/housekeeping.md "Names"). Pure: no clock, no store, no OMO client. Timestamps are
 * compared only with each other, never with the current time, so no age can ever decide a closure. A keep this table gives a
 * long-stalled work goes on to the session-record check in ./stall.ts (bug 335), where age only opens the session read.
 */

export type ReconcileReason = "reconcile_cancel_unreachable" | "reconcile_session_closed" | "reconcile_stalled";
export type ReconcileConfirmReason = "reconcile_confirm_undelivered" | "reconcile_confirm_no_report" | "reconcile_confirm_unreachable" | "reconcile_confirm_stalled";

export type ReconcileSession =
	/**
	 * waiting: the engine lifecycle waits for child tasks or background work (bug 343); the run goes on. quiet: the watcher's evidence
	 * that every owned execution ended (src/work-watch.ts ownedQuiet; agent isolation todo 18), null when the read had no lifecycle.
	 */
	| { readonly kind: "readable"; readonly isStreaming: boolean; readonly waiting: boolean; readonly quiet: boolean | null; readonly stateReadAt: string }
	| { readonly kind: "refused"; readonly retryable: boolean; readonly error: string }
	| { readonly kind: "unread" };

export interface ReconcileCommand extends Pick<WorkCommand, "id" | "seq" | "kind" | "delivery" | "error" | "createdAt" | "acceptedAt"> {
	/** The admission of this command failed in the current OMO generation. */
	readonly admissionFailed: boolean;
	/** Found in the session queue or user entries; null when the session was not read. */
	readonly inSession: boolean | null;
	/** The work reported on this command's seq. */
	readonly reported: boolean;
}

export interface ReconcileEvidence {
	readonly status: WorkStatus;
	readonly latest: ReconcileCommand | null;
	/** The earlier `unknown` command a pending latest command waits behind (src/work.ts transmit), if any. */
	readonly blockedBy: (Pick<WorkCommand, "id" | "seq" | "delivery"> & { readonly inSession: boolean | null }) | null;
	readonly omoReady: boolean;
	/** True only when this generation's dispatch for the work has settled. */
	readonly evaluatedAfterDispatch: boolean;
	readonly session: ReconcileSession;
	/** A session_closed binding event of this generation (synthetic generation closes are never passed in). */
	readonly lifecycle: { readonly kind: "closed"; readonly reason: string; readonly at: string } | null;
	/** Active child tasks; null when unknown (e.g. right after a restart). */
	readonly children: number | null;
	readonly openDecisions: number;
	readonly inFlight: boolean;
	/** Work 5417268e: the user stopped the work's answer, and that stands (Store.standingAnswerStop). */
	readonly answerStopped?: boolean;
	/** Bug 931: main said why the work stands still, and that is still true (Store.standingHold). */
	readonly held?: boolean;
	/**
	 * Bug 887: when the session last became active (ms): a turn began, or it took a command. `latest` alone does not show that, since a
	 * message of the user and a gateway notice ask for no report. A session that was read at rest before then has not stopped.
	 */
	readonly activeSince?: number;
}

export type ReconcileVerdict =
	| { readonly kind: "keep"; readonly why: string }
	| { readonly kind: "close"; readonly status: "failed" | "cancelled"; readonly reason: ReconcileReason; readonly evidence: Record<string, unknown> }
	| { readonly kind: "confirm"; readonly reason: ReconcileConfirmReason; readonly evidence: Record<string, unknown> };

const RETRYABLE_CODES: ReadonlySet<string> = new Set(["host_memory_pressure", "session_closing"]);
const NOT_LOSS: ReadonlySet<string> = new Set(["handoff_parked", "generation_ended"]);
const SETTLED: ReadonlySet<WorkStatus> = new Set(["completed", "failed", "cancelled", "waiting_input"]);

/** A refusal the existing retry paths own: it carries retry_after_ms or a known transient code. */
export function retryableRefusal(code: string | null, retryAfterMs: number | null): boolean {
	return retryAfterMs !== null || (code !== null && RETRYABLE_CODES.has(code));
}

const at = (iso: string) => Date.parse(iso);

export function classify(e: ReconcileEvidence): ReconcileVerdict {
	const latest = e.latest;
	const closedAt = closeEvent(e, latest);
	const state = e.session.kind === "readable" && (closedAt === null || at(e.session.stateReadAt) >= closedAt) ? e.session : null;

	if (!e.omoReady) return keep("omo_not_ready");
	if (!e.evaluatedAfterDispatch) return keep("dispatch_not_settled");
	if (state?.isStreaming === true) return keep("streaming");
	if (state?.waiting === true) return keep("session_waiting");
	if (e.children !== null && e.children > 0) return keep("children_active");
	if (e.openDecisions > 0) return keep("open_decisions");
	if (e.inFlight) return keep("dispatch_in_flight");
	if (e.answerStopped) return keep("answer_stopped");
	if (e.held) return keep("held");
	if (SETTLED.has(e.status)) return keep("status_settled");
	if (e.session.kind === "refused" && e.session.retryable) return keep("retryable_refusal");
	if (latest === null) return keep("no_command");
	// Agent isolation todo 18: a session Stop leaves the lifecycle `paused`, which ranks above background waits, so an execution that
	// survived a cancel still runs there. Such a cancel is neither stopped nor undelivered; the watcher's Stop evidence owns it.
	if (latest.kind === "cancel" && state?.quiet === false) return keep("owned_running");

	const row = pick(e, latest, closedAt, state);
	if (row === null) return keep("no_row");
	if (e.children === null && row.name !== "A1" && row.name !== "A4") return keep("children_unknown");

	const evidence: Record<string, unknown> = {
		row: row.name,
		commandId: latest.id,
		commandSeq: latest.seq,
		kind: latest.kind,
		delivery: latest.delivery,
		error: latest.error,
		session: e.session,
		lifecycle: e.lifecycle,
		...(row.name === "A4" ? { blockedBy: e.blockedBy } : {}),
	};
	return row.verdict === "close"
		? { kind: "close", status: row.status, reason: row.reason, evidence }
		: { kind: "confirm", reason: row.reason, evidence };
}

type Row =
	| { readonly name: "D1" | "D2"; readonly verdict: "close"; readonly status: "failed" | "cancelled"; readonly reason: ReconcileReason }
	| { readonly name: "A1" | "A2" | "A3" | "A4"; readonly verdict: "confirm"; readonly reason: ReconcileConfirmReason };

function pick(e: ReconcileEvidence, latest: ReconcileCommand, closedAt: number | null, state: Extract<ReconcileSession, { kind: "readable" }> | null): Row | null {
	const closed = closedAt !== null;
	const refusedHard = e.session.kind === "refused" && !e.session.retryable;
	const idle = state !== null && !state.isStreaming && at(state.stateReadAt) > Math.max(at(latest.acceptedAt ?? latest.createdAt), e.activeSince ?? 0);
	const readAfterCreated = state !== null && at(state.stateReadAt) >= at(latest.createdAt);
	const absent = (inSession: boolean | null) => inSession === false && readAfterCreated;

	// An idle read closes a cancel only when it also shows every owned execution ended; a closed or unreachable session runs nothing.
	if (latest.kind === "cancel" && latest.delivery !== "accepted" && ((idle && state.quiet === true) || refusedHard || closed))
		return { name: "D1", verdict: "close", status: "cancelled", reason: "reconcile_cancel_unreachable" };
	if (closed && !latest.reported)
		return latest.kind === "cancel"
			? { name: "D2", verdict: "close", status: "cancelled", reason: "reconcile_cancel_unreachable" }
			: { name: "D2", verdict: "close", status: "failed", reason: "reconcile_session_closed" };
	if (refusedHard || latest.delivery === "rejected") return { name: "A3", verdict: "confirm", reason: "reconcile_confirm_unreachable" };
	if (((latest.delivery === "pending" && latest.admissionFailed) || latest.delivery === "unknown") && absent(latest.inSession))
		return { name: "A1", verdict: "confirm", reason: "reconcile_confirm_undelivered" };
	if (latest.delivery === "pending" && latest.error === null && e.blockedBy?.delivery === "unknown" && absent(e.blockedBy.inSession))
		return { name: "A4", verdict: "confirm", reason: "reconcile_confirm_undelivered" };
	if (latest.delivery === "accepted" && latest.kind !== "cancel" && idle && !latest.reported)
		return { name: "A2", verdict: "confirm", reason: "reconcile_confirm_no_report" };
	return null;
}

/** The close event counts only when it is real loss and was observed after the latest command was created. */
function closeEvent(e: ReconcileEvidence, latest: ReconcileCommand | null): number | null {
	if (e.lifecycle === null || latest === null || NOT_LOSS.has(e.lifecycle.reason)) return null;
	const closedAt = at(e.lifecycle.at);
	return closedAt > at(latest.createdAt) ? closedAt : null;
}

function keep(why: string): ReconcileVerdict {
	return { kind: "keep", why };
}
