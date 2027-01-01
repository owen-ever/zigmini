import { MAX_LISTED, workQuestions } from "./main-question-guard.ts";
import { createHash, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { goesAgain, OmoCommandError, type OmoClient, type OmoEvent, type OmoStatus } from "./omo/client.ts";
import { whileAttached } from "./omo/generations.ts";
import { entryNotFound, PAGE_BYTES, readBackward, readForward, type TailRead } from "./omo/session-entries.ts";
import { DecisionStoreError, Store, workNotice, WorkStoreError, type Decision, type LedgerState, type MainInput, type StoredEvent, type WorkCommand, type WorkItem, type WorkModelReason, type WorkReport, type WorkUpdateKind } from "./store.ts";
import { nativeReplyEntry, type NativeReplyEntry, type NativeReplyObserver } from "./reply-notifications.ts";
import { notificationHistory } from "./notification-history.ts";
import { OWNED_STOP_KEY, ownedQuiet, ownedStopReceipt } from "./work-watch.ts";
import { holdSession, stopSession as stopEngineSession } from "./engine/owned-execution.ts";
import { sessionFileThinkingLevel, sessionThinkingLevel } from "./thinking-scope.ts";
import type { AuditLine, AuditSink } from "./housekeeping/audit.ts";
import { reconcileWorkId, type ReconcileItem } from "./housekeeping/collectors/reconcile-work.ts";
import { say } from "./server-text.ts";
import { COMMAND_REFUSED, RECONCILE_CONFIRM_SUMMARIES, RECONCILE_STALLED_ALERT } from "./work-watch.ts";
import { classify, retryableRefusal, type ReconcileEvidence, type ReconcileVerdict } from "./housekeeping/reconcile/work.ts";
import { classifyStall, sessionRecordReader, stallCandidate, stallDueAt, STALL_MS, type SessionRecord } from "./housekeeping/reconcile/stall.ts";
import { holdView, holdWork, WorkHoldError, type StopRule } from "./work-hold.ts";
import { answered, UnansweredError } from "./work-recovery.ts";
import { homedir } from "node:os";
import { branchChanges, carries } from "./merge/classify.ts";
import { asksNoReport, HEAVY_INPUT_NOTICE, isGatewayNotice } from "./merge/notice.ts";
import { answersOnly, reportRuleOf, unreadNotesRefusal, userMessageKey, userMessagePayload, userPictures } from "./work-user.ts";
import { heavyOwned, readSessionHeader, type HeavyHolder, type Kind } from "./heavy-slots.ts";
import { LIFECYCLE_ACTIVE } from "./engine/session-record.ts";
import { MERGE_QUEUE_SETTING, MergeQueue, MergeQueueError, noticePayload, repoIdentity, type MergeEntry, type MergeNotice, type MergeWait, type QueueDeps, type QueueGroup, type WaitingPhase } from "./merge/queue.ts";
import { WORK_BRANCHES_SETTING, WorkBranches, type WorkBranch } from "./merge/work-branches.ts";
import { originalInput, originalInputProtected, workCommandReceiptId, type OriginalInputV1 } from "./engine/original-input.ts";
import { ScheduleProposalError, type ScheduleProposals } from "./schedule/proposals.ts";
import { HeavyOrderError, orderRequest, type HeavyOrder } from "./heavy-order.ts";
import { WorkCheckError, type WorkChecks } from "./work-check.ts";
import { idleProviderRetry, PROVIDER_RETRY_RPC, ProviderRetryQueue, providerRetry, sameProviderRetry, type ProviderRetry, type ProviderRetryDisplay } from "./engine/provider-retry.ts";
import { parseWorkEnvelope, workEnvelope, workMode, workPrompt, type WorkMode } from "./work-envelope.ts";
import { insideFolder } from "./runtime/platform.ts";
import { MAIN_WAITS_WANTED } from "./main-waits.ts";

const ACK_TIMEOUT_MS = 30_000;
/** Bug 655: how long recovery and the queue of long reads wait for one engine answer before they go on without it. */
const READ_TIMEOUT_MS = 30_000;
/** Bug 655: a work recovery could not read is read again after this delay, doubled after each further miss up to the cap. */
const RECHECK_FIRST_MS = 30_000;
const RECHECK_MAX_MS = 600_000;
/** Bug 720: how often the engine is asked whether it takes commands again, for an end event that never came. */
const HOLD_CHECK_MS = 1_000;
const reportKinds = new Set<WorkUpdateKind>(["progress", "waiting", "question", "completed", "failed", "cancelled"]);
type Rpc = Pick<OmoClient, "command" | "send" | "currentStatus">;
type RecordValue = Record<string, unknown>;
type Session = { sessionId: string; durableSessionId?: string; sessionPath?: string; status: string };
type State = {
	isStreaming?: boolean; steering?: string[]; followUp?: string[];
	ordered?: { text: string; mode?: string; clientInputId?: string }[];
	pendingQuestions?: OmoEvent[]; atomicQueuedResume?: boolean; queueEpoch?: string; sessionId?: string;
	/** The session's open select, confirm, input and editor dialogs (bug 453); absent on an engine that does not list them. */
	pendingDialogs?: OmoEvent[];
	originalInputProtectionVersion?: unknown;
	/**
	 * The engine's session lifecycle (`state`: running, waiting_children, waiting_background, waiting_human, ...) and what it waits
	 * on (`waitingOn`: `children` count, `background` sources with their `activeCount`, `human` requests).
	 */
	lifecycle?: { state?: unknown; waitingOn?: unknown } | null;
	/** The engine's ledger of answered UI requests, newest 64 (bug 426). */
	answeredUiRequests?: unknown;
	/** Improvement 349: the model (`{ provider, id }`) and thinking level the engine applies to the session now. */
	model?: unknown;
	thinkingLevel?: unknown;
};
/** main's own instruct to a work (its owner input): not a watcher status request and not a gateway notice. */
function ownerInstruct(command: WorkCommand): boolean {
	return command.kind === "instruct" && !(record(command.payload) && command.payload.watcher === "status_request") && !isGatewayNotice(command.payload);
}
/** A user Stop: a cancel in interrupt mode. It is no prompt, so the engine takes it at any time. */
function userStop(command: WorkCommand): boolean {
	return command.kind === "cancel" && record(command.payload) && command.payload.mode === "interrupt";
}
/**
 * Bug 720: the refusal proves that nothing of the command ran, so it goes again by itself. Unlike the hub, a work also sends again what an
 * engine refused that does not have the session (any more), but once: refused so twice in a row (`before`), sending does not help.
 */
function notTaken(error: unknown, before: string | null): boolean {
	return goesAgain(error) !== null || (error instanceof OmoCommandError && error.code === "unknown_session" && before !== "unknown_session");
}
/** A user Stop was sent after the last owner instruct the session took before `command`: the newer of the two is the Stop. */
function stoppedSince(store: Store, command: WorkCommand): boolean {
	return store.lastWorkCommand(command.workId, (c) => (userStop(c) && c.delivery !== "pending") ||
		(ownerInstruct(c) && c.delivery === "accepted"), command.seq)?.kind === "cancel";
}
/**
 * Bug 768: the newest command that may have lifted the hold of an ended work: an owner instruct or a cancel. Whatever the engine answered,
 * the session may run again, so a hold from before does not count as the hold after this command.
 */
function lastLift(store: Store, workId: string): number {
	return store.lastWorkCommand(workId, (c) => (ownerInstruct(c) || (c.kind === "cancel" && !userStop(c))) &&
		["accepted", "rejected", "unknown"].includes(c.delivery))?.seq ?? 0;
}
/** The session files that the engine lists as open, or null when that is no list. */
function openSessions(listed: unknown): Set<Session["sessionPath"]> | null {
	if (!record(listed) || !Array.isArray(listed.sessions)) return null;
	return new Set((listed.sessions as Session[]).filter((session) => session.status === "open").map((session) => session.sessionPath));
}
/** Bug 768: the observations that the session of the ended work was held after that command, and before it that the hold was sent. */
const ENDED_HOLD_KEY = "ended-hold:", ENDED_HOLD_SENT_KEY = "ended-hold-sent:";
/** Bug 768: the observation that the engine answered the release of that hold. */
const ENDED_HOLD_LIFTED_KEY = "ended-hold-lifted:";
/**
 * Bug 768: the number (lastLift) of the last hold that was sent for the ended work and that the engine has not lifted since. Not judged by
 * the commands after it: one that was lost before or during the release leaves the session held, and nothing sent into it is read.
 */
function sentHold(store: Store, workId: string): number | null {
	const noted = (key: string, seq: number) => store.workUpdateBySource(workId, `${key}${seq}`) !== null;
	const hold = store.lastWorkCommand(workId, (c) => noted(ENDED_HOLD_SENT_KEY, c.seq))?.seq ?? 0;
	return noted(ENDED_HOLD_SENT_KEY, hold) && !noted(ENDED_HOLD_LIFTED_KEY, hold) ? hold : null;
}
/**
 * Bug 343: the session is not streaming but waits for its child tasks or background work (terminal sessions, eval cells,
 * monitors). The run goes on; it is neither stopped nor done.
 * Work 567c0b80: a `running` lifecycle with isStreaming false is the gap between two engine turns of the same run (a queued
 * notification or a rule re-injection turn is about to start), so every active engine state counts as the run going on.
 */
export function sessionWaiting(state: State): boolean {
	const lifecycle = state.lifecycle?.state;
	if (typeof lifecycle === "string" && LIFECYCLE_ACTIVE.has(lifecycle)) return true;
	// Bug 475: the engine ranks a person's wait above child and background waits, and a turn of a run that called ask_user_question
	// ends in a question wait even after the answer came. With no question or dialog open, the run still goes on while the child
	// tasks or background work it names are live.
	return lifecycle === "waiting_human" && !state.pendingQuestions?.length && !state.pendingDialogs?.length && liveWaits(state.lifecycle?.waitingOn);
}
function liveWaits(waitingOn: unknown): boolean {
	if (!record(waitingOn)) return false;
	return (typeof waitingOn.children === "number" && waitingOn.children > 0) || (Array.isArray(waitingOn.background) &&
		waitingOn.background.some((source) => record(source) && typeof source.activeCount === "number" && source.activeCount > 0));
}
export function dialogReceipts(value: unknown): { uiRequestId: string; answerId?: string }[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) => record(item) && typeof item.uiRequestId === "string"
		? [{ uiRequestId: item.uiRequestId, ...(typeof item.answerId === "string" ? { answerId: item.answerId } : {}) }] : []);
}
type Entry = NativeReplyEntry & { id: string; type: string; customType?: string; data?: unknown };
export interface WorkSessionOwner {
	readonly conv: string;
	readonly scope: `work:${string}`;
	readonly sessionId: string;
	readonly sessionPath: string;
}
type Binding = {
	sessionId: string; generation: number; questions: Set<string>; owner: WorkSessionOwner; originalInput?: boolean;
	retryPhase: "idle" | "running" | "settling" | "reading_idle"; retryRevision: number;
	/** Bug 768: the session's engine has no hold; it is asked once per binding. */
	holdRefused?: boolean;
	/** Bug 768: the command that the engine was asked to run, until it put it into the conversation: the hold of an ended work waits for that. */
	unread?: string;
	/** Bug 720: set while the engine refuses this session's prompts, so no command but a Stop is sent to it. */
	hold?: ReturnType<typeof setTimeout>;
	/** Bug 887: when the last turn began (ms). */
	turnAt?: number;
	/** Bug 943: how many turn starts and ends the engine told on this binding. */
	turns: number;
};
/**
 * An open_session under way and everyone who waits for its binding. `missed`: the engine left it unanswered past the bound, so the
 * next caller sends the open again for the same waiters (bug 655).
 */
type Opening = ReturnType<typeof Promise.withResolvers<Binding>> & { missed: boolean };
/** The last get_state of a bound work session: native isStreaming, when it was read, and which commands it showed. */
type StateRead = { isStreaming: boolean; waiting: boolean; quiet: boolean | null; stateReadAt: string; matched: ReadonlySet<string> };
export interface WorkRequest {
	operation: "start" | "send" | "list" | "get" | "cancel" | "close" | "report" | "publish" | "precomment" | "merge" | "retitle" | "schedule_list" | "schedule_propose" | "heavy_order" | "check" | "hold";
	requestKey: string;
	sourceSessionPath: string;
	payload: RecordValue;
}
/** The requests of main after which a work has something to do, or main a time to be woken. */
const HANDS_OVER: ReadonlySet<WorkRequest["operation"]> = new Set(["start", "send", "check"]);
export interface WorkRouterOptions {
	/** Bug 720: how often a session that refuses commands is asked again (default HOLD_CHECK_MS). */
	holdCheckMs?: number;
	replies?: NativeReplyObserver;
	sessionDir: string;
	permissionPreset: string;
	/** Invoked only for newly committed events. Task 6 also uses this boundary for report-turn metadata. */
	onPublished(event: StoredEvent): void;
	onUpdate?(work: WorkItem): void;
	/** Improvement 349: a new model row was recorded for the work (its card shows the model). */
	onModelChanged?(work: WorkItem): void;
	/** Improvement 504: main changed the work's display title; only displays refresh, nothing is sent to the work. */
	onRetitled?(work: WorkItem): void;
	onError?(error: unknown): void;
	/** Synchronous: bind acknowledged authority, then sync this snapshot before replayed UI is forwarded. */
	onBound?(owner: WorkSessionOwner, pendingQuestions: readonly OmoEvent[]): void;
	/** Bug 453: the waiting questions and dialogs of a bound session's state read (null: the engine did not list them). */
	onPendingUi?(owner: WorkSessionOwner, pendingQuestions: readonly OmoEvent[] | null, pendingDialogs: readonly OmoEvent[] | null): void;
	/** Bug 453: an interrupt was sent; the work's open dialogs end with it. */
	onInterrupted?(owner: WorkSessionOwner): void;
	/** Synchronous: release this exact old binding; never infer an owner from a later event. */
	onUnbound?(owner: WorkSessionOwner, reason: "parked" | "closed" | "disconnected" | "stopped"): void;
	/** Bug 754: whether the session is still in the engine an update leaves. It is quiet there because it moves. */
	moving?(sessionId: string): boolean;
	onUiEvent?(owner: WorkSessionOwner, event: OmoEvent): void;
	/** Bug 426: the session's answered UI requests, read with its state; a dialog card whose answer reply was lost is delivered here. */
	onDialogAnswers?(owner: WorkSessionOwner, receipts: readonly { uiRequestId: string; answerId?: string }[]): void;
	/** Bug 419: a `zgw.git_guard_cleared` record of the session (read with its entries): the git guard cards it names close. */
	onGitGuardCleared?(owner: WorkSessionOwner, value: unknown): void;
	/** Bug 236: OMO queued an instruction (not a watcher status request) behind the work's running turn. */
	onInstructionQueued?(owner: WorkSessionOwner): void;
	onDecisionsChanged?(): void;
	/** Bug 794: `turnEndSeq` is the newest event when the turn-end signal came, before the session was read. */
	onSettled?(owner: WorkSessionOwner, turnEndSeq: number): void;
	/** Every event of a currently bound work session, for the work watcher's live signals. */
	onWorkEvent?(workId: string, event: OmoEvent): void;
	/** Bug 654: the session entries a reconciliation read since the last one, before its onRuntime. */
	onEntriesRead?(workId: string, entries: readonly unknown[]): void;
	/** A reconciliation read the work session's native isStreaming. */
	onRuntime?(workId: string, streaming: boolean): void;
	/** Agent isolation todo 18: the engine lifecycle a state read returned (the watcher's evidence that owned execution stopped). */
	onLifecycle?(workId: string, lifecycle: unknown): void;
	onProviderRetry?(workId: string, value: ProviderRetryDisplay): void;
	/** The Hub's incremental main ledger. Without it, a main report is checked against the session read from its end. */
	mainLedger?(conv: string, sessionId: string): Promise<LedgerState | null>;
	/** Work 5417268e: the pictures of a message of the user, by their names in the media folder, as the engine takes them. */
	pictures?(names: readonly string[]): readonly { type: "image"; data: string; mimeType: string }[];
	/** Production uses the locked 30s bound. Tests may exercise the timeout at a shorter bound. */
	ackTimeoutMs?: number;
	/** Active child tasks of a work, from the watcher's live signals; null or absent = unknown, which never allows a closure. */
	children?(workId: string): number | null;
	/** OMO's child-task list of a work session (`omo.task.list`, the `omo.task.updated` tasks), asked at every bind. */
	onChildTasks?(workId: string, tasks: readonly unknown[]): void;
	/** Housekeeping audit log: one line per reconcile closure (or refused closure) and per new confirm alert. */
	audit?: AuditSink;
	/** The reconcile items changed; housekeeping rescans its reconcile-work collector. */
	onReconciled?(): void;
	/** Improvement 470: the turn of a completed, failed or cancelled work ended; housekeeping looks at its worktree. */
	onWorkEnded?(workId: string): void;
	/** Bug 335 stall time (STALL_MS, 24 hours, in production). Tests may use a shorter one. */
	stallMs?: number;
	/** Bug 931: when the watcher lets a quiet work be closed for standing still; null while it can't tell, so the stall time decides. */
	stopRule?(workId: string): StopRule | null;
	/** Bug 931: main said why a work stands still, or took it back. The watcher judges the work before main gets its answer. */
	onHeld?(): void;
	/** The merge turn's git answers (work 3680071a); production asks git in the repository. */
	mergeGit?: Pick<QueueDeps, "repoOf" | "branchChanges"> & Partial<Pick<QueueDeps, "carries">>;
	/** Improvement 477 todo 8: main's schedule list and proposals (the tools zgw_schedule_list and zgw_schedule_propose). */
	schedules?: Pick<ScheduleProposals, "list" | "propose">;
	/** Improvement 514 todo 22: main's heavy-slot order (the tool zgw_heavy_order). */
	heavyOrder?: Pick<HeavyOrder, "apply">;
	/** Work 0f5a41be: main has just handed a work something (HANDS_OVER). Its answer waits for this, so main's session knows of the work before its turn can end. */
	onHandedOver?(): Promise<void>;
	/** Work 0f5a41be: main's booked checks (the tool zgw_work_check) and what the watcher sees, for the rows of zgw_work_list. */
	checks?: Pick<WorkChecks, "apply" | "watch">;
}
export class RoutingError extends Error {
	/** `extra`: fields the refusal answers beside its code (work 013ff0d3: the mode work_mode_required needs). */
	constructor(readonly code: string, readonly status = 409, readonly extra: RecordValue = {}) { super(code); }
}
function record(value: unknown): value is RecordValue { return typeof value === "object" && value !== null && !Array.isArray(value); }
function text(value: unknown): value is string { return typeof value === "string" && value.trim().length > 0; }
function required(value: unknown): string { if (!text(value)) throw new RoutingError("invalid_work_request", 400); return value; }

/** Improvement 504: a work's display title, as zgw_work_retitle sets it, is one line of at most this many characters. */
export const WORK_TITLE_MAX = 200;
export function workTitle(value: unknown): string {
	const title = typeof value === "string" ? value.trim() : "";
	if (!title || title.length > WORK_TITLE_MAX || /[\r\n]/.test(title)) throw new RoutingError("invalid_title", 400);
	return title;
}
function errorText(error: unknown): string {
	// Admission refusals are typed, not inferred from model output or a prose substring.
	if (error instanceof OmoCommandError) return error.code;
	return error instanceof Error ? error.message : String(error);
}
/**
 * Refused reports of a work that recovery skips: the live report call showed the worker the refusal, and only a new report helps.
 * Bug 387: so are the refusals that rest on the report's own text, the command it names or an earlier report under its id, none of
 * which ever changes. required_decisions_pending is not one: an answer lifts it.
 */
const FINAL_REPORT_REFUSALS: ReadonlySet<string> = new Set([
	"question_without_decision", "unresolved_work_commands", "invalid_replacement_details",
	"invalid_work_report", "invalid_report_source", "report_command_mismatch", "report_conflict",
]);
function refusedForGood(error: unknown): boolean {
	return error instanceof DecisionStoreError ||
		((error instanceof WorkStoreError || error instanceof RoutingError) && FINAL_REPORT_REFUSALS.has(error.code));
}
/**
 * Bug 75: a terminal report on an older command_seq is stored but does not close the work (the store's `current`
 * rule: a newer command that is not a watcher status request exists). The result tells the worker so it can re-report.
 */
export function staleTerminalReport(kind: WorkUpdateKind, commandSeq: number | null, commands: readonly WorkCommand[]) {
	if (commandSeq === null || (kind !== "completed" && kind !== "failed" && kind !== "cancelled")) return null;
	if (!commands.some((c) => c.seq > commandSeq && !workNotice(c.payload))) return null;
	const latest = Math.max(...commands.map((c) => c.seq));
	return {
		work_not_closed: { reason: "stale_command_seq", report_command_seq: commandSeq, latest_command_seq: latest },
		notice: `This ${kind} report used command_seq ${commandSeq}, but a newer command exists (latest command_seq ${latest}). ` +
			`The report was stored and the work was NOT closed. Report again with command_seq ${latest} after you have received that command. ` +
			`A completed report closes the work only with scope "work".`,
	};
}
const REPORT_RULE = "Report completed or failed with the highest command_seq of the ZGW_WORK_COMMAND envelopes you received. " +
	"After a newer main or user command, a report on an older command_seq does not close the work. " +
	"A completed report needs a scope. Scope \"instruction\": this instruction is done and the work stays open for the next one, for example after one step of several. " +
	"Scope \"work\": the goal of the whole work is met and it is closed. A work that gets no later instruction, such as a scheduled run or a scheduled check, ends with scope \"work\". " +
	"Ask the user for a decision with ask_user_question; a kind=question report alone creates no inbox question and is refused unless this work has an open question. " +
	"A required confirmation uses waitForAnswer true: the work stays paused until the user answers or cancels, and never proceeds on its own judgment. " +
	"Use waitForAnswer false only when the work may continue without the answer. " +
	"A command whose payload has \"report\": \"none\" needs no report of its own.";
const QUESTION_WITHOUT_DECISION = "No inbox question is open for this work. Ask the user with ask_user_question first " +
	"(waitForAnswer true for a required confirmation, which then needs no kind=question report; " +
	"waitForAnswer false only if the work may continue without the answer and you also report), then send kind=question again. A kind=question report alone creates no inbox question.";
const WORK_STILL_RUNNING = "This work is still working: a turn of its session runs, or it has not reported on its last instruction yet. " +
	"Wait for its report and close it then, or stop it with zgw_work_cancel. If it stopped and no report will come, say why with zgw_work_hold first: it waits for you, or another work took over the rest.";
const INVALID_REPLACEMENT_DETAILS = "This report answers a recheck, so details must be a JSON object, not a string: " +
	"{replaces_decision_id, submission_id, and replacement:{method,payload,required} or replacement_decision_id, " +
	"or no_longer_needed:\"why\" when the answer is no longer needed, or answer_consumed:true when the recheck allows it}. Send the report again with details as an object.";
/**
 * The work session events Hub owns: UI requests, question resolutions, the native permission evidence and the git guard's
 * cleared cards (bug 419). An extension dialog's receipt is the engine's reply to the answer (bug 426), not an event.
 */
export function workUiEvent(event: OmoEvent): boolean {
	return event.type === "extension_ui_request" || event.type === "question_resolved" ||
		(event.type === "extension_event" && (event.name === "zgw.native_permission_asked" || event.name === "zgw.native_permission_replied" ||
			event.name === "zgw.git_guard_cleared" || event.name === MAIN_WAITS_WANTED));
}

/**
 * Bug 442: a work session's native notice (`ui.notify`, such as the engine terminal's background-command age notice) belongs
 * to that work's record, never to its owner's chat, where it showed as an unattributed engine line. Only a scheduled OMO
 * check's error stays an alert, so main still passes it on. Null for any other frame.
 */
export function workNativeNotice(event: OmoEvent, omoCheck: () => boolean):
	{ readonly sourceKey: string; readonly summary: string; readonly details: { origin: "native_notice"; level: unknown }; readonly alert: boolean } | null {
	if (event.type !== "extension_ui_request" || event.method !== "notify") return null;
	const level = event.notifyType ?? "info";
	return {
		sourceKey: `native-notice:${typeof event.id === "string" ? event.id : crypto.randomUUID()}`,
		summary: typeof event.message === "string" ? event.message : "Native OMO notice",
		details: { origin: "native_notice", level },
		alert: level === "error" && omoCheck(),
	};
}
/** Bug 767: the turn these entries end with was cut by a model error or an abort, so the work did not go back to its wait by itself. */
function turnCut(entries: readonly Entry[]): boolean {
	const stop = [...entries].reverse().find((entry) => entry.message?.role === "assistant")?.message?.stopReason;
	return stop === "error" || stop === "aborted";
}
function envelope(command: WorkCommand): string {
	return workEnvelope({ version: 1, work_id: command.workId, command_id: command.id, command_seq: command.seq, kind: command.kind, payload: command.payload, report_rule: reportRuleOf(command.payload, REPORT_RULE) });
}
/**
 * Bug 357: a real start or instruct command (a decision answer is an instruct) is a delegated original: its receipt is the
 * exact envelope sent, without the skill command before the start of a work with a mode (work 013ff0d3). Watcher status
 * requests, merge notices (work 3680071a) and cancels are not, and an engine without the capability gets nothing.
 */
function delegatedOriginal(command: WorkCommand, message: string, protectedSession: boolean): OriginalInputV1 | null {
	if (!protectedSession || (command.kind !== "start" && command.kind !== "instruct")) return null;
	if (record(command.payload) && "watcher" in command.payload) return null;
	if (isGatewayNotice(command.payload)) return null;
	return originalInput({ inputId: command.id, origin: "delegated", receiptId: workCommandReceiptId(command.id), text: message });
}
function messageText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content.filter((p) => record(p) && p.type === "text" && typeof p.text === "string").map((p) => p.text).join("\n");
}
function queue(state: State): string[] { return [...(state.steering ?? []), ...(state.followUp ?? []), ...(state.ordered ?? []).map((q) => q.text)]; }
const TERMINAL_WORK = new Set(["completed", "failed", "cancelled"]);
/** Bug 704: the instruction of continueCut. The engine's own notice names the background commands that were cut. */
const UPDATE_CUT = "Gateway update: the previous engine process was ended at the update's deadline while this work was still running in it. " +
	"The turn that was running and every command, eval cell and watch it had started ended there, and nothing was started again. " +
	"Check the session record, the files and the repository for what was finished. Do not repeat finished steps such as commits, pushes or messages. " +
	"Start again only what is missing, go on with the work, and report on this command_seq.";
/** Work 5417268e: the same for the answer of an ended work. */
const ANSWER_CUT = "Gateway update: the previous engine process was ended at the update's deadline while you were answering the user's last message in this conversation. " +
	"Give that answer now.";
function homePath(path: string): string {
	const home = homedir();
	return home && insideFolder(home, path) ? `~${path.slice(home.length)}` : path;
}
/**
 * The heavy input notice of one run. The display command is text another process wrote, so control and line-break
 * characters become spaces and it is quoted: it stays one value inside one line. Only values fixed for the run go in, so a
 * repeated notice under the same request key is the same command (the store refuses a different payload under one key).
 */
function heavyInputPayload(run: { readonly pid: number; readonly kind: Kind; readonly command: string | null; readonly startedAt: string }): Record<string, unknown> {
	const { pid, kind, startedAt } = run;
	const command = (run.command ?? "").replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ");
	return {
		instructions: "Gateway heavy-slot notice (informational, no report needed). " +
			`Files in the folder of your running heavy command changed while it runs: kind ${kind}, command ${JSON.stringify(command)}, pid ${pid}, started ${startedAt}. ` +
			"Nothing was stopped; the command keeps running. If its result will be thrown away because of the change, stop it with " +
			`zigmini heavy cancel ${pid} (in the zigmini-gateway repository: bun run heavy cancel ${pid}).`,
		notice: HEAVY_INPUT_NOTICE,
		heavy_input: { pid, started_at: startedAt, kind, command },
	};
}
function mergeView(entry: MergeEntry) {
	return { work_id: entry.workId, title: entry.title, branch: entry.branch, phase: entry.phase, tested_sha: entry.testedSha,
		changed_files: entry.files.length, docs_only: entry.docsOnly, waiting: entry.waiting, phase_at: entry.phaseAt };
}
function groupView(group: QueueGroup) {
	return { repo: homePath(group.repo), target: group.target, holder: group.holder, order: group.order.map(mergeView) };
}

/** A durable transmission adapter. It never schedules execution or replays an uncertain prompt. */
/** Usage leak 1, 2, 4, 5 (work 90f218a9): fixed page sizes for main's work tools. */
const LIST_PAGE = 20;
const LIST_PAGE_MAX = 50;
const UNREPORTED_PAGE = 20;
const GET_PAGE = 20;
const GET_PAGE_MAX = 100;
const DECISION_PAGE = 10;

function pageLimit(value: unknown, fallback: number, max: number): number {
	return typeof value === "number" && Number.isInteger(value) && value > 0 ? Math.min(value, max) : fallback;
}
/** The same short row as the main work summary; goal and payload stay in zgw_work_get. */
function workRow(work: WorkItem) {
	return { id: work.id, title: work.title, status: work.status, status_reason: work.statusReason,
		latest_command_seq: work.latestCommandSeq, updated_at: work.updatedAt };
}

/** Improvement 349: the model and thinking level a session state says the engine applies; null when it names none. */
function appliedModel(state: State | undefined): { provider: string; modelId: string; thinkingLevel: string | null } | null {
	const model = state?.model;
	if (!record(model) || typeof model.provider !== "string" || !model.provider || typeof model.id !== "string" || !model.id) return null;
	return { provider: model.provider, modelId: model.id, thinkingLevel: typeof state?.thinkingLevel === "string" && state.thinkingLevel ? state.thinkingLevel : null };
}

/**
 * Improvement 349: the engine's reason for the newest model or thinking-level change among [records], with its time.
 * Records are session entries (`model_change` with its `reason`, `thinking_level_change`) or the engine's
 * `model_changed` event (its `source`). An automatic switch names `fallback` or `fallback-revert`; any other is "changed".
 */
export function modelChangeOf(records: readonly unknown[]): { reason: WorkModelReason; at: string | null } | null {
	for (let i = records.length - 1; i >= 0; i--) {
		const entry = records[i];
		if (!record(entry)) continue;
		const at = typeof entry.timestamp === "string" ? entry.timestamp : null;
		const cause = entry.type === "model_change" ? entry.reason : entry.type === "model_changed" ? entry.source : undefined;
		if (entry.type === "model_change" || entry.type === "model_changed") {
			return { reason: cause === "fallback" ? "fallback" : cause === "fallback-revert" ? "fallback_revert" : "changed", at };
		}
		if (entry.type === "thinking_level_change") return { reason: "changed", at };
	}
	return null;
}

export class WorkRouter {
	private readonly bindings = new Map<string, Binding>();
	private readonly opening = new Map<string, Opening>();
	private readonly flights = new Map<string, Promise<void>>();
	private readonly reconciliations = new Map<string, Promise<void>>();
	private readonly scheduled = new Set<string>();
	private readonly pendingUi = new Map<string, OmoEvent[]>();
	// Reconcile evidence of the current OMO generation (bug 282); cleared whenever the generation changes.
	private readonly refused = new Map<string, { error: string; retryable: boolean; retryAfterMs: number }>();
	private readonly admissionFailed = new Map<string, Set<string>>();
	/** Bug 704: every open work was asked for its session after the last connection; a draining engine opens none any more. */
	attached = false;
	private readonly lifecycle = new Map<string, { kind: "closed"; reason: string; at: string }>();
	private readonly lastState = new Map<string, StateRead>();
	// Improvement 349: state reads of each work in request order; an answer older than the last applied one is stale.
	private readonly modelReads = new Map<string, { issued: number; applied: number }>();
	// Bug 655: opens and evidence reads numbered in the order they were sent, and the newest one applied per work. Not modelReads: a
	// model_changed event counts there, and it must not make a state read that is still under way look old.
	private attempts = 0;
	private readonly appliedAttempts = new Map<string, number>();
	// Bug 674: per work, the attempt count when a state read's pending requests were last applied; a read numbered at or below it overlapped that one.
	private readonly uiSightings = new Map<string, number>();
	// Bug 655: one timer per work that recovery could not read or a command could not open (bug 791), and the queue that recovers works one
	// at a time. An entry is an armed timer.
	private readonly rechecks = new Map<string, ReturnType<typeof setTimeout>>();
	private recoveries: Promise<void> = Promise.resolve();
	private readonly reconciled = new Map<string, ReconcileItem>();
	// Bug 335: one stall re-check timer per work, and the last stall keep written to the audit log per work.
	private readonly stallTimers = new Map<string, ReturnType<typeof setTimeout>>();
	private readonly stallKept = new Map<string, string>();
	private readonly providerRetries = new ProviderRetryQueue((id, at) => this.options.onProviderRetry?.(id, at));
	// The longest reads this router asks for (a history from its first entry, or from the end back): one at a time, across works.
	private walks: Promise<void> = Promise.resolve();
	private readonly merges: MergeQueue;
	private readonly branches: WorkBranches;
	// Improvement 470: works whose bound session started a turn (agent_start) that has not settled yet.
	private readonly turning = new Set<string>();
	// Bug 768: the last lift (lastLift) of each ended work whose last turn is over and whose session is not held yet.
	private readonly holdsDue = new Map<string, number>();
	private generation = 0;
	private stopped = false;
	private status: OmoStatus;

	constructor(private readonly store: Store, private readonly omo: Rpc, private readonly options: WorkRouterOptions) {
		this.status = omo.currentStatus;
		this.merges = new MergeQueue({
			load: () => store.getSetting(MERGE_QUEUE_SETTING),
			save: (value) => store.setSetting(MERGE_QUEUE_SETTING, value),
			now: () => new Date().toISOString(),
			repoOf: options.mergeGit?.repoOf ?? repoIdentity,
			branchChanges: options.mergeGit?.branchChanges ?? branchChanges,
			carries: options.mergeGit?.carries ?? carries,
			active: (workId) => { const work = store.getWork(workId); return work !== null && !TERMINAL_WORK.has(work.status); },
			title: (workId) => store.getWork(workId)?.title ?? workId,
			display: homePath,
		});
		this.branches = new WorkBranches({
			load: () => store.getSetting(WORK_BRANCHES_SETTING),
			save: (value) => store.setSetting(WORK_BRANCHES_SETTING, value),
			now: () => new Date().toISOString(),
		});
	}

	/** Bug 765: what a stopped work waits for in the merge queue, for the work watcher. */
	mergeWait(workId: string, since: string): Promise<MergeWait | null> {
		return this.merges.waitOf(workId, since);
	}

	/** Improvement 470: the branches works announced with zgw_merge, for the work-worktree housekeeping collector. */
	workBranches(): WorkBranch[] {
		return this.branches.list();
	}

	forgetWorkBranch(workId: string, repo: string, branch: string): void {
		this.branches.forget(workId, repo, branch);
	}

	/** The work completed, failed or was cancelled and no turn of its session is running. */
	finished(workId: string): boolean {
		const work = this.store.getWork(workId);
		return work !== null && TERMINAL_WORK.has(work.status) && !this.turning.has(workId);
	}

	private get ready(): boolean { return !this.stopped && this.status === "ready" && this.omo.currentStatus === "ready"; }
	/** Includes finished, normally lazy sources so enabling never backfills their old replies. */
	async notificationBaseline(): Promise<void> {
		for (const work of this.allWorks()) {
			const generation = this.generation;
			const revision = this.options.replies?.revision();
			const current = () => !this.stopped && generation === this.generation &&
				this.store.getWork(work.id)?.sessionPath === work.sessionPath;
			await notificationHistory(work.sessionPath, (entry) => {
				if (!current()) throw new Error("reply_baseline_discarded");
				if (revision !== undefined) this.options.replies?.observe({ sessionPath: work.sessionPath, conv: work.ownerConv, workId: work.id, title: work.title }, [entry], revision);
			}, true);
			if (!current()) throw new Error("reply_baseline_discarded");
		}
	}
	private allWorks(): WorkItem[] { return this.store.listConversations().flatMap((conv) => this.store.listWorks(conv.id)); }
	private unsettledWorks(): WorkItem[] { return this.store.listConversations().flatMap((conv) => this.store.unsettledWorks(conv.id)); }
	private work(id: string): WorkItem { const work = this.store.getWork(id); if (!work) throw new RoutingError("work_not_found", 404); return work; }
	private current(workId: string, binding: Binding): boolean { return this.ready && binding.generation === this.generation && this.bindings.get(workId) === binding; }
	private fail(error: unknown): void { if (this.options.onError) this.options.onError(error); else console.error("work routing:", error); }
	private notify(workId: string): void {
		this.options.onDecisionsChanged?.();
		this.options.onUpdate?.(this.work(workId));
	}

	private unbind(workId: string, reason: "parked" | "closed" | "disconnected" | "stopped"): void {
		const binding = this.bindings.get(workId);
		if (!binding) return;
		this.bindings.delete(workId);
		this.providerRetries.clear(workId);
		this.options.onProviderRetry?.(workId, null);
		// A parked or closed session's last state is not evidence about the work any more.
		this.lastState.delete(workId);
		this.pendingUi.delete(binding.sessionId);
		this.options.onUnbound?.(binding.owner, reason);
	}

	async handleHttp(req: Request, localListener: boolean, token: string): Promise<Response> {
		if (!localListener) return Response.json({ error: "not_found" }, { status: 404 });
		if (req.headers.has("origin")) return Response.json({ error: "forbidden_origin" }, { status: 403 });
		const expected = Buffer.from(`Bearer ${token}`);
		const actual = Buffer.from(req.headers.get("authorization") ?? "");
		if (!token || actual.length !== expected.length || !timingSafeEqual(actual, expected)) return Response.json({ error: "unauthorized" }, { status: 401 });
		if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
		try {
			const body: unknown = await req.json().catch(() => null);
			if (!record(body) || !record(body.payload) || !text(body.requestKey) || !text(body.sourceSessionPath) || !isAbsolute(body.sourceSessionPath) ||
				!["start", "send", "list", "get", "cancel", "close", "check", "hold", "report", "publish", "precomment", "merge", "retitle", "schedule_list", "schedule_propose", "heavy_order"].includes(String(body.operation))) throw new RoutingError("invalid_work_request", 400);
			// The extension, not the model, supplies this unambiguous session/tool-call key.
			let key: unknown;
			try { key = JSON.parse(body.requestKey); } catch { throw new RoutingError("invalid_request_key", 400); }
			if (!Array.isArray(key) || key.length !== 2 || key[0] !== body.sourceSessionPath || !text(key[1])) throw new RoutingError("invalid_request_key", 400);
			const request = body as unknown as WorkRequest;
			const answer = await this.request(request);
			// What was handed over is stored, so a failure here is logged and never answered as a failed call.
			if (HANDS_OVER.has(request.operation)) await this.options.onHandedOver?.().catch((error: unknown) => this.fail(error));
			return Response.json(answer);
		} catch (error) {
			if (error instanceof RoutingError) return Response.json({ error: error.code, ...error.extra }, { status: error.status });
			if (error instanceof ScheduleProposalError) return Response.json({ error: error.code, ...(error.findings ? { findings: error.findings } : {}) }, { status: error.status });
			if (error instanceof HeavyOrderError) return Response.json({ error: error.code }, { status: error.status });
			if (error instanceof WorkCheckError || error instanceof WorkHoldError) return Response.json({ error: error.code, detail: error.detail }, { status: error.status });
			if (error instanceof WorkStoreError) return Response.json({ error: error.code, ids: error.ids,
				...(error.code === "question_without_decision" ? { detail: QUESTION_WITHOUT_DECISION } : {}),
				...(error.code === "work_still_running" ? { detail: WORK_STILL_RUNNING } : {}),
				...(error.code === "invalid_replacement_details" ? { detail: INVALID_REPLACEMENT_DETAILS } : {}) },
			{ status: error.code === "invalid_replacement_details" ? 400 : 409 });
			if (error instanceof DecisionStoreError) return Response.json({ error: error.code }, {
				status: error.code === "decision_not_found" ? 404 : error.code.startsWith("invalid_") ? 400 : 409,
			});
			this.fail(error);
			return Response.json({ error: "work_unavailable", detail: errorText(error) }, { status: 503 });
		}
	}

	/**
	 * Usage leak 1, 5: the decisions a caller can still act on, bounded. The oldest open decisions (at most
	 * DECISION_PAGE; decisions_remaining counts the rest), plus the newest DECISION_PAGE decisions a replacement
	 * report may name: Store.replaceDecisionFromReport replaces only a decision whose latest operation is a recheck
	 * or permission request, with a non-superseded decision newer than it.
	 */
	private actionableDecisions(scope: string): { decisions: Decision[]; decisions_remaining: number } {
		const open = this.store.openDecisions(scope);
		const awaiting = open.filter((decision) => {
			const mode = this.store.latestDecisionOperation(decision.id)?.data.request.mode;
			return mode === "recheck" || mode === "request_permission";
		});
		const since = awaiting[0]?.createdAt;
		const candidates = since === undefined ? [] : this.store.replacementCandidates(scope, since, DECISION_PAGE);
		return { decisions: [...open.slice(0, DECISION_PAGE), ...candidates],
			decisions_remaining: Math.max(0, open.length - DECISION_PAGE) };
	}

	/** Bug 428: a work row names the decisions that hold back its completion; they are work cards, not main's decisions. */
	private listRow(work: WorkItem) {
		const blocking = this.store.requiredWorkDecisionIds(work.id);
		const model = this.store.currentWorkModel(work.id);
		return { ...workRow(work), ...holdView(this.store, work.id), model: model ? { provider: model.provider, model_id: model.modelId, thinking_level: model.thinkingLevel } : null,
			watch: this.options.checks?.watch(work) ?? null,
			...(blocking.length > 0 ? { blocking_decisions: blocking.slice(0, DECISION_PAGE) } : {}) };
	}

	/** Improvement 349: a ticket for one state read of [workId], taken when the read is sent. */
	private modelRead(workId: string): number {
		const reads = this.modelReads.get(workId) ?? { issued: 0, applied: 0 };
		reads.issued++;
		this.modelReads.set(workId, reads);
		return reads.issued;
	}

	/**
	 * Improvement 349: records the model the engine applied to the work session, from its state (get_state, the state
	 * open_session returns, or a `model_changed` event), never from the gateway's model setting. An answer older than one
	 * already applied records nothing. [starting] marks the session opened for the work's start command; [records] (session
	 * entries or the event) carry the engine's reason.
	 */
	private observeModel(workId: string, ticket: number, state: State | undefined, records: readonly unknown[], starting: boolean): void {
		const reads = this.modelReads.get(workId);
		if (!reads || ticket <= reads.applied) return;
		reads.applied = ticket;
		const applied = appliedModel(state);
		if (!applied) return;
		const last = this.store.currentWorkModel(workId);
		const change = modelChangeOf(records);
		const now = new Date().toISOString();
		const row = this.store.recordWorkModel(workId, { ...applied,
			reason: last === null && starting ? "start" : change?.reason ?? null,
			// The engine's entry time unless it is older than the last row or in the future; otherwise the read time.
			at: change?.at && change.at >= (last?.at ?? "") && change.at <= now ? change.at : now });
		if (row) this.options.onModelChanged?.(this.work(workId));
	}

	private async owner(sourceSessionPath: string): Promise<{ role: "main"; conv: string; sessionId: string } | { role: "work"; work: WorkItem; sessionId: string }> {
		const { sessions } = await this.omo.command<{ sessions: Session[] }>("list_sessions", { include_workers: true });
		if (this.stopped) throw new RoutingError("work_router_stopped", 503);
		if (!this.ready) throw new RoutingError("omo_not_ready", 503);
		const session = sessions.find((s) => s.status === "open" && s.sessionPath === sourceSessionPath);
		if (!session) throw new RoutingError("source_session_not_current", 403);
		const identity = await whileAttached(this.omo, session, () => this.omo.command<{ role?: string; conv?: string; workId?: string; sessionPath?: string }>(
			"extension_request", { sessionId: session.sessionId, name: "zgw.work_identity" }));
		if (this.stopped) throw new RoutingError("work_router_stopped", 503);
		if (!this.ready) throw new RoutingError("omo_not_ready", 503);
		if (identity.sessionPath !== sourceSessionPath) throw new RoutingError("source_session_mismatch", 403);
		if (identity.role === "main" && identity.conv && this.store.getConversation(identity.conv)?.threadId === sourceSessionPath) {
			return { role: "main", conv: identity.conv, sessionId: session.sessionId };
		}
		if (identity.role === "work" && identity.workId) {
			const work = this.work(identity.workId);
			// After a gateway restart, recovery rebinds works one at a time; a work session that
			// reports first is bound here on its own fixed path instead of being refused (bug 5).
			const binding = work.sessionPath === sourceSessionPath ? this.bindings.get(work.id) ?? await this.ensure(work) : null;
			if (binding?.sessionId === session.sessionId) return { role: "work", work, sessionId: session.sessionId };
		}
		throw new RoutingError("source_role_forbidden", 403);
	}

	/**
	 * The inputs of main's current run. A user input carried unconsumed from an earlier completed turn (e.g. a prompt rejected
	 * during compaction) is not this run's steer: it must not keep a report-only turn open or stand for the operator now.
	 */
	private liveMainInputs(conv: string): StoredEvent[] {
		const completed = this.store.lastSeq(conv, "turn.completed");
		return this.store.mainTurn(conv)?.inputs.filter((input) => input.seq > completed || this.store.mainInputConsumed(input)) ?? [];
	}

	/**
	 * Work 013ff0d3: the mode of a live operator message sent with one that no work of this conversation was started with since
	 * that message, so main's start without a mode is refused and the mode is never lost silently. A start already stored under
	 * this request key is a replay, which the store answers (request_key_conflict when it differs). A start counts only when it is
	 * stored strictly later than the message: main starts that work only after it read the message, so a start of the same
	 * millisecond answers an earlier message.
	 */
	private neededMode(conv: string, requestKey: string): WorkMode | null {
		const sent = this.liveMainInputs(conv).flatMap((input) => {
			const data = input.data as MainInput;
			const message = data.origin === "user" ? this.store.getEvent(data.input_ref.message_seq) : null;
			const mode = workMode((message?.data as RecordValue | undefined)?.mode);
			return message && mode ? [{ mode, at: message.ts }] : [];
		});
		return sent.find(({ mode, at }) => !this.store.workStartedWith(conv, requestKey, mode, at))?.mode ?? null;
	}

	async request(request: WorkRequest): Promise<unknown> {
		if (this.stopped) throw new RoutingError("work_router_stopped", 503);
		if (!this.ready) throw new RoutingError("omo_not_ready", 503);
		const generation = this.generation;
		const owner = await this.owner(request.sourceSessionPath);
		if (this.stopped) throw new RoutingError("work_router_stopped", 503);
		if (!this.ready || generation !== this.generation) throw new RoutingError("omo_not_ready", 503);
		const p = request.payload;
		if (request.operation === "merge") {
			if (owner.role !== "work") throw new RoutingError("role_forbidden", 403);
			return this.merge(owner.work, p);
		}
		if (request.operation === "report") {
			if (owner.role === "main") {
				if (p.work_id !== null || p.owner_conv !== owner.conv || !record(p.report) ||
					p.report.kind !== "question" || p.report.work_id !== null || p.report.owner_conv !== owner.conv ||
					!record(p.report.details) || typeof p.report.details.replaces_decision_id !== "string") {
					throw new RoutingError("role_forbidden", 403);
				}
				const old = this.store.getDecision(p.report.details.replaces_decision_id);
				if (!old || old.ownerConv !== owner.conv || old.workId !== null) throw new RoutingError("decision_owner_mismatch", 403);
				const live = () => !this.stopped && this.ready && generation === this.generation &&
					this.store.getConversation(owner.conv)?.threadId === request.sourceSessionPath;
				const found = await this.mainReport(owner.conv, owner.sessionId, request.sourceSessionPath, p.entry_id, p.report.command_id, live);
				if (!found || !live()) throw new RoutingError("source_session_not_current", 403);
				const entry = found.entry;
				if (!entry || entry.type !== "custom" || entry.customType !== "zgw.work_report" || !record(entry.data) ||
					entry.data.report_id !== request.requestKey || !isDeepStrictEqual(entry.data, p.report)) throw new RoutingError("report_entry_mismatch");
				const before = this.store.recentEvents(owner.conv, 1).at(-1)?.seq ?? 0;
				try {
					const decision = this.store.recordMainDecisionReport(owner.conv, request.sourceSessionPath, entry.data, found.userMessages);
					for (const event of this.store.eventsOf(owner.conv, ["action.request", "action.resolved"], before)) this.options.onPublished(event);
					return { decision };
				} catch (error) {
					// Bug 743: main reads this refusal in its tool result, so the turn end must not tell it again.
					if (error instanceof DecisionStoreError) this.store.noteMainReportRefused(owner.conv, entry.data, error);
					throw error;
				} finally {
					this.options.onDecisionsChanged?.();
				}
			}
			if (p.work_id !== owner.work.id) throw new RoutingError("work_owner_mismatch", 403);
			const live = () => !this.stopped && this.bindings.get(owner.work.id)?.sessionId === owner.sessionId;
			const reported = (e: Entry) => e.id === p.entry_id && e.type === "custom" && e.customType === "zgw.work_report";
			const read = await this.reportEntries(owner.sessionId, this.store.workEntryCursor(owner.work.id), reported, live);
			if (!read || !live()) throw new RoutingError("source_session_not_current", 403);
			const { entries } = read;
			const entry = entries.find(reported);
			if (!entry && read.stop === "limit") throw new RoutingError("report_entry_unread");
			if (!entry || !record(entry.data) || entry.data.report_id !== request.requestKey || !isDeepStrictEqual(entry.data, p.report)) throw new RoutingError("report_entry_mismatch");
			const sessionOwner: WorkSessionOwner = { conv: owner.work.ownerConv, scope: `work:${owner.work.id}`, sessionPath: owner.work.sessionPath, sessionId: owner.sessionId };
			for (const native of entries) {
				if (native.type === "custom" && (native.customType === "zgw.native_permission_asked" || native.customType === "zgw.native_permission_replied")) {
					this.store.recordNativePermissionEvidence(sessionOwner, native.customType === "zgw.native_permission_asked" ? "asked" : "replied", native.data);
				}
				// Bug 419: a card the work's later git settled closes before a completed report is judged.
				if (native.type === "custom" && native.customType === "zgw.git_guard_cleared") this.options.onGitGuardCleared?.(sessionOwner, native.data);
			}
			const update = this.report(owner.work, entry);
			// The owning worker needs exact durable IDs for an explicit replacement
			// report. Return only its own decisions, without adding a tool or role.
			return { update, ...this.actionableDecisions(`work:${owner.work.id}`),
				...staleTerminalReport(update.kind, update.commandSeq, update.commandSeq === null ? [] : this.store.workCommandsAfter(owner.work.id, update.commandSeq)) };
		}
		if (owner.role !== "main") throw new RoutingError("role_forbidden", 403);
		if (this.store.getConversation(owner.conv)?.threadId !== request.sourceSessionPath) throw new RoutingError("source_session_not_current", 403);
		if (request.operation === "schedule_list" || request.operation === "schedule_propose") {
			// IS-6: only the gateway's own main conversation; a registered agent's conversation also answers with role main.
			if (owner.conv !== "main") throw new RoutingError("role_forbidden", 403);
			const schedules = this.options.schedules;
			if (!schedules) throw new RoutingError("schedules_unavailable", 503);
			if (request.operation === "schedule_list") return schedules.list();
			try {
				return schedules.propose({ conv: owner.conv, requestKey: request.requestKey }, p);
			} finally {
				this.options.onDecisionsChanged?.();
			}
		}
		if (request.operation === "heavy_order") {
			// Improvement 514 todo 22: only the gateway's own main conversation, and only in a turn that holds the operator's own
			// message. A turn started by a work report, a notice, a schedule or another agent cannot reorder heavy commands.
			if (owner.conv !== "main") throw new RoutingError("role_forbidden", 403);
			const order = this.options.heavyOrder;
			if (!order) throw new RoutingError("heavy_order_unavailable", 503);
			const parsed = orderRequest(p);
			const operator = this.liveMainInputs(owner.conv).map((input) => input.data as MainInput)
				.filter((input): input is Extract<MainInput, { origin: "user" }> => input.origin === "user").at(-1);
			if (!operator) throw new RoutingError("operator_message_required", 403);
			return order.apply(parsed, operator.input_ref.message_seq);
		}
		if (request.operation === "start") {
			// Work 013ff0d3: a send mode starts the work's session with its skill (workPrompt); the payload keeps the mode. "none" is
			// main's answer that this start is another work than the one a waiting send-mode message asked for; it is not stored.
			if (p.mode !== undefined && p.mode !== "none" && workMode(p.mode) === null) throw new RoutingError("invalid_work_mode", 400);
			const mode = workMode(p.mode);
			const needed = mode === null && p.mode !== "none" ? this.neededMode(owner.conv, request.requestKey) : null;
			if (needed !== null) {
				throw new RoutingError("work_mode_required", 409, { mode: needed, detail: `The operator's message in this turn was sent with send mode "${needed}". ` +
					`Call zgw_work_start again with mode "${needed}" for the work that message asks for, or with mode "none" when this start is a different work.` });
			}
			const cwd = required(p.cwd);
			if (!isAbsolute(cwd)) throw new RoutingError("invalid_cwd", 400);
			const thinkingLevel = await this.mainThinkingLevel(owner.conv, owner.sessionId, request.sourceSessionPath);
			const result = this.store.createWork({ ownerConv: owner.conv, title: required(p.title), goal: required(p.goal), cwd,
				sessionPath: join(this.options.sessionDir, `zgw-work-${createHash("sha256").update(request.requestKey).digest("hex")}.jsonl`),
				thinkingLevel, requestKey: request.requestKey, sourceSessionPath: request.sourceSessionPath, payload: { instructions: required(p.instructions), ...(mode === null ? {} : { mode }) } });
			if (result.command.delivery === "pending") this.schedule(result.work.id);
			return result;
		}
		if (request.operation === "precomment") {
			// Same boundary as the bridge tool: one non-empty line of at most 200 characters.
			const body = typeof p.text === "string" ? p.text.trim() : "";
			if (!body || body.length > 200 || /[\r\n]/.test(body)) throw new RoutingError("invalid_precomment", 400);
			const event = this.store.appendEvent(owner.conv, "message.precomment", { text: body });
			this.options.onPublished(event);
			return { recorded: true, message_id: event.seq };
		}
		if (request.operation === "list") {
			// Usage leak 1, 2, 6: every listing is bounded: short rows, actionable decisions only, history in pages.
			const filter = p.filter ?? "active";
			if (filter !== "all" && filter !== "active" && filter !== "unreported") throw new RoutingError("invalid_filter", 400);
			if (filter === "all") {
				const page = this.store.workPage(owner.conv, p.cursor === undefined || p.cursor === null ? null : String(p.cursor), pageLimit(p.limit, LIST_PAGE, LIST_PAGE_MAX));
				if (!page) throw new RoutingError("invalid_cursor", 400);
				return { works: page.works.map((w) => this.listRow(w)), total: page.total, next_cursor: page.more ? page.works.at(-1)!.id : null };
			}
			const unreported = this.store.unreportedWorkUpdates(owner.conv);
			const merges = await this.merges.status();
			this.sendNotices(merges.notices);
			return {
				...(filter === "active" ? { works: this.store.openWorks(owner.conv).map((w) => this.listRow(w)) } : {}),
				unreported: unreported.slice(0, UNREPORTED_PAGE), unreported_remaining: Math.max(0, unreported.length - UNREPORTED_PAGE),
				...this.actionableDecisions(`conv:${owner.conv}`),
				merge_queue: merges.groups.map(groupView),
			};
		}
		if (request.operation === "publish") {
			if (!Array.isArray(p.update_ids) || !p.update_ids.length || !p.update_ids.every(text)) throw new RoutingError("invalid_publish", 400);
			const fresh = p.update_ids.some((id) => this.store.getWorkUpdate(id)?.reportedEventSeq === null);
			const events = this.store.publishWorkUpdates(owner.conv, p.update_ids, required(p.text));
			if (fresh) for (const event of events) this.options.onPublished(event);
			const live = this.liveMainInputs(owner.conv);
			return {
				events,
				terminate: live.some((input) => this.store.mainInputConsumed(input))
					&& live.every((input) => (input.data as MainInput).origin === "work_update"),
			};
		}
		const work = this.work(required(p.work_id));
		if (work.ownerConv !== owner.conv) throw new RoutingError("work_owner_mismatch", 403);
		if (request.operation === "check") {
			if (!this.options.checks) throw new RoutingError("work_check_unavailable", 503);
			return this.options.checks.apply(work, p);
		}
		if (request.operation === "retitle") {
			// Improvement 504: only the display title changes. No command, wake, status change or session change follows.
			const title = workTitle(p.title);
			if (title === work.title) return { work_id: work.id, title, previous_title: work.title, changed: false };
			const renamed = this.store.retitleWork(work.id, title);
			console.log(`work ${work.id} retitled: ${JSON.stringify(work.title)} -> ${JSON.stringify(title)}`);
			this.options.onRetitled?.(renamed);
			return { work_id: work.id, title, previous_title: work.title, changed: true };
		}
		if (request.operation === "close") {
			// Bug 767: main says that the goal is met. No command goes to the work, so its session is not woken.
			const summary = required(p.summary);
			const closed = { work_id: work.id, status: "completed", previous_status: work.status };
			if (work.status === "completed") return { ...closed, changed: false };
			// A running turn would go on behind a card that says completed. Between two turns of one run only the lifecycle says that it runs.
			const binding = this.bindings.get(work.id);
			const state = binding && await this.omo.command<State>("get_state", { sessionId: binding.sessionId });
			if (state?.isStreaming === true || state?.lifecycle?.state === "running") throw new WorkStoreError("work_still_running", [work.id]);
			// The read crosses an asynchronous boundary, as in a send that supersedes a command.
			if (this.stopped) throw new RoutingError("work_router_stopped", 503);
			if (this.store.getConversation(owner.conv)?.threadId !== request.sourceSessionPath) throw new RoutingError("source_session_not_current", 403);
			this.userNotesFirst(work, p.read_user_note);
			this.complete(work, `closed-by-main:${request.requestKey}`, summary);
			return { ...closed, changed: true };
		}
		if (request.operation === "hold") {
			// Bug 931: main says why the work stands still. Nothing is sent to the work, so its session is not woken.
			this.userNotesFirst(work, p.read_user_note);
			holdWork(this.store, work, p);
			this.options.onHeld?.();
			// The rest can be done already: then the work is closed by now.
			return { work_id: work.id, status: this.work(work.id).status, hold: null, ...holdView(this.store, work.id) };
		}
		if (request.operation === "get") {
			let reconciliationError: string | null = null;
			try { await this.reconcile(work.id); } catch (error) { reconciliationError = errorText(error); }
			if (this.stopped) throw new RoutingError("work_router_stopped", 503);
			// Usage leak 4: the latest commands and reports only; older reports page with `before`.
			const limit = pageLimit(p.limit, GET_PAGE, GET_PAGE_MAX);
			const page = this.store.workUpdatePage(work.id, p.before === undefined || p.before === null ? null : String(p.before), limit, p.include_observations === true);
			if (!page) throw new RoutingError("invalid_cursor", 400);
			const { commands, total } = this.store.workCommandPage(work.id, limit);
			return { work: this.work(work.id), ...holdView(this.store, work.id), commands, commands_total: total,
				updates: page.updates, updates_total: page.total, next_before: page.more ? page.updates[0]!.id : null,
				questions: workQuestions(this.store.questionDecisions(`work:${work.id}`, MAX_LISTED), new Set(this.store.requiredWorkDecisionIds(work.id))), reconciliationError };
		}
		if (request.operation === "send" && p.no_report !== undefined && typeof p.no_report !== "boolean") throw new RoutingError("invalid_no_report", 400);
		// Bug 931: a work that is told to wait has nothing to report.
		if (request.operation === "send" && p.wait !== undefined && (typeof p.wait !== "boolean" || (p.wait && p.no_report === false))) throw new RoutingError("invalid_wait", 400);
		if (request.operation === "send" && p.retry_command_id !== undefined) {
			if (p.instructions !== undefined || p.supersedes_command_id !== undefined || p.no_report !== undefined || p.wait !== undefined) throw new RoutingError("invalid_retry", 400);
			const command = this.store.getWorkCommand(required(p.retry_command_id));
			if (!command || command.workId !== work.id || command.delivery !== "pending") throw new RoutingError("command_not_pending");
			this.schedule(work.id);
			return { work, command };
		}
		const kind = request.operation === "cancel" ? "cancel" : "instruct";
		const payload: RecordValue = kind === "cancel" ? { reason: required(p.reason), mode: p.mode ?? "cooperative" } : { instructions: required(p.instructions) };
		if (kind === "cancel" && payload.mode !== "cooperative" && payload.mode !== "interrupt") throw new RoutingError("invalid_cancel_mode", 400);
		// Work 567c0b80: main's instruction that needs no answer ("wait for a later instruction"); reconcile and the watcher keep
		// judging the command before it.
		if (kind === "instruct" && (p.no_report === true || p.wait === true)) payload.report = "none";
		// Bug 931: a no-report instruction can also be a mere notice, so the wait has its own mark (Store.insertWorkCommand keeps it as a hold).
		if (kind === "instruct" && p.wait === true) payload.wait = true;
		// A replay returns the durable command even if its target has subsequently completed or been superseded.
		let existing = this.store.workCommandOf(work.id, request.requestKey);
		if (p.supersedes_command_id !== undefined) payload.supersedes_command_id = required(p.supersedes_command_id);
		if (!existing && kind === "instruct") {
			const target = this.store.workCommandById(work.id, p.supersedes_command_id);
			if (p.supersedes_command_id !== undefined) {
				if (!target || !["unknown", "pending", "rejected"].includes(target.delivery)) throw new RoutingError("invalid_supersede");
				if (target.delivery !== "pending") {
					const binding = await this.ensure(work);
					const state = await this.omo.command<State>("get_state", { sessionId: binding.sessionId });
					if (queue(state).some((value) => this.matches(value, target))) throw new RoutingError("superseded_command_in_live_queue");
				}
			}
			if (this.store.unsettledWorkCommands(work.id).some((c) => c.delivery === "unknown" && c.id !== target?.id)) throw new RoutingError("prior_command_unknown");
		}
		// get_state above crosses an asynchronous boundary. A late ACK, another replacement,
		// or a main rotation can arrive there. Revalidate before accepting any new DB command.
		if (this.stopped) throw new RoutingError("work_router_stopped", 503);
		if (this.store.getConversation(owner.conv)?.threadId !== request.sourceSessionPath) throw new RoutingError("source_session_not_current", 403);
		existing ??= this.store.workCommandOf(work.id, request.requestKey);
		if (!existing && kind === "instruct") {
			if (p.supersedes_command_id !== undefined) {
				const target = this.store.workCommandById(work.id, p.supersedes_command_id);
				if (!target || !["unknown", "pending", "rejected"].includes(target.delivery)) throw new RoutingError("invalid_supersede");
			}
			if (this.store.unsettledWorkCommands(work.id).some((c) => c.delivery === "unknown" && c.id !== p.supersedes_command_id)) throw new RoutingError("prior_command_unknown");
		}
		if (!existing) this.userNotesFirst(work, p.read_user_note);
		const command = this.store.addWorkCommand(work.id, { kind, requestKey: request.requestKey, sourceSessionPath: request.sourceSessionPath, payload });
		// The replacement command is a durable intent record before touching the old command. Recovery finishes this
		// step from its payload, so a crash here never silently replays the original or loses the user's replacement.
		this.applySupersede(command);
		if (command.delivery === "pending") this.schedule(work.id);
		return { work: this.work(work.id), command };
	}

	/**
	 * The work watcher's status request: one instruct command through the normal command path. The deterministic key
	 * makes a repeat return the same command. Skipped while OMO is away or a command is still unsettled.
	 */
	requestStatus(workId: string, requestKey: string, instructions: string): WorkCommand | null {
		if (!this.ready) return null;
		const work = this.work(workId);
		if (["completed", "failed", "cancelled"].includes(work.status)) return null;
		if (this.store.unsettledWorkCommands(workId).length > 0) return null;
		const command = this.store.addWorkCommand(workId, {
			kind: "instruct", requestKey, sourceSessionPath: work.sessionPath, payload: { instructions, watcher: "status_request" },
		});
		if (command.delivery === "pending") this.schedule(workId);
		this.notify(workId);
		return command;
	}

	/**
	 * Work 5417268e: main decides nothing about a work before it read what the user did there. The number of the newest note it was shown
	 * proves that it read them, so a refusal main never received marks nothing as read, and a note that came meanwhile refuses again.
	 */
	private userNotesFirst(work: WorkItem, read: unknown): void {
		if (read !== undefined && !Number.isSafeInteger(read)) throw new RoutingError("invalid_read_user_note", 400);
		const notes = this.store.unreadUserNotes(work.ownerConv, work.id);
		const unread = notes.filter(({ id }) => typeof read !== "number" || id > read);
		if (unread.length > 0) throw new RoutingError("unread_user_notes", 409, unreadNotesRefusal(notes));
		for (const { id } of notes) this.store.readUserNote(id);
	}

	/** Whether a turn of the work's session runs now. */
	answering(workId: string): boolean {
		return this.turning.has(workId) || this.lastState.get(workId)?.isStreaming === true;
	}

	/** Whether the engine can take a message for the work: it opens no session whose work folder is gone. */
	reachable(work: WorkItem): boolean {
		return this.bindings.has(work.id) || existsSync(work.cwd);
	}

	/**
	 * Work 5417268e: a message the user wrote in the work's own conversation. It is stored before anything is sent, and the same `id` again
	 * gives the command of the first time. An ended work answers it and stays ended, unless the user reopens it.
	 */
	userMessage(workId: string, message: { readonly id: string; readonly text: string; readonly images: readonly string[]; readonly reopen: boolean }): WorkCommand {
		if (this.stopped) throw new RoutingError("work_router_stopped", 503);
		const work = this.work(workId);
		const requestKey = userMessageKey(workId, message.id);
		const known = this.store.workCommandOf(workId, requestKey);
		if (known) return known;
		if (!this.reachable(work)) throw new RoutingError("folder_missing");
		const over = TERMINAL_WORK.has(work.status), reopen = over && message.reopen;
		const command = this.store.addUserCommand(workId, reopen ? "reopen" : "message", { kind: "instruct", requestKey, sourceSessionPath: work.sessionPath,
			payload: userMessagePayload({ text: message.text, images: message.images, ended: over && !reopen ? work.status : null, reopen }) });
		this.schedule(workId);
		this.notify(workId);
		return command;
	}

	/** Work 5417268e: the user stops the whole work: its turn, its background work and its sub tasks. The watcher closes it as cancelled. */
	userStop(workId: string, id: string): WorkCommand {
		if (this.stopped) throw new RoutingError("work_router_stopped", 503);
		const work = this.work(workId);
		const requestKey = JSON.stringify(["user-stop", workId, id]);
		const known = this.store.workCommandOf(workId, requestKey);
		if (known) return known;
		if (TERMINAL_WORK.has(work.status)) throw new RoutingError("work_ended");
		const command = this.store.addUserCommand(workId, "stop_work", { kind: "cancel", requestKey, sourceSessionPath: work.sessionPath,
			payload: { reason: "The user stopped the whole work in its own conversation.", mode: "interrupt", author: "user" } });
		this.schedule(workId);
		this.notify(workId);
		return command;
	}

	/**
	 * Work 5417268e: the user stops only the answer that is being written. The engine's hold ends the running turn and starts none by itself (an
	 * active goal, a watch, a sub task). The next message or instruction lifts it, like the hold of an ended work (bug 768), and nothing of the
	 * work is lost.
	 */
	async stopAnswer(workId: string): Promise<void> {
		const binding = this.bindings.get(this.work(workId).id);
		const turns = binding?.turns;
		const state = binding && await this.omo.command<State>("get_state", { sessionId: binding.sessionId });
		if (!binding || state?.isStreaming !== true || !this.current(workId, binding)) throw new RoutingError("not_running");
		const note = this.store.noteAnswerStopped(workId);
		this.noteHold(workId, ENDED_HOLD_SENT_KEY, lastLift(this.store, workId), "answer_stop_hold_sent");
		try {
			if (!(await holdSession(this.omo, binding.sessionId))) throw new RoutingError("stop_unsupported", 503);
		} catch (error) {
			this.store.dropAnswerStopped(note);
			this.store.observeWork(workId, "running", "answer_stop_failed");
			// Bug 943: a turn ended or began since "it runs" was read, so that may not be true any more: the session is read again.
			if (this.current(workId, binding) && binding.turns !== turns) void this.reconcile(workId).then(() => this.schedule(workId)).catch((late) => this.fail(late));
			throw error;
		} finally {
			this.notify(workId);
		}
	}

	private noteHold(workId: string, key: string, lift: number, summary: string): void {
		this.store.recordWorkUpdate(workId, { sourceKey: `${key}${lift}`, kind: "observation", commandSeq: null, summary, details: { command_seq: lift } });
	}

	/**
	 * Bug 704: the work was going on when its session ended: not finished, not waiting for the user, and not stopped by a cancel or a
	 * Stop. A command taken into a running turn leaves the work `submitted` until that turn ends. Work 5417268e: an ended work goes on
	 * while the turn of the last message it answers is not over (unheldEnd).
	 */
	private goesOn(workId: string): boolean {
		const work = this.work(workId);
		const last = this.store.lastWorkCommand(workId, (command) => !isGatewayNotice(command.payload));
		if (TERMINAL_WORK.has(work.status)) return last !== null && answersOnly(last.payload) && this.unheldEnd(work) !== null;
		return ["submitted", "running", "waiting"].includes(work.status) && last?.kind !== "cancel";
	}

	/**
	 * After the draining generation released sessions: opens the works of `waiting` (a decision waits on them) and, bug 704, the works
	 * that were going on. Nothing else opens those, so their watches and kept notices stayed silent. One at a time, and a work that
	 * cannot be opened never holds back the others.
	 */
	async reopenReleased(waiting: ReadonlySet<string>): Promise<void> {
		const goingOn = this.unsettledWorks().filter((work) => !this.bindings.has(work.id) && this.goesOn(work.id)).map((work) => work.id);
		for (const workId of new Set([...waiting, ...goingOn])) {
			// An instruction the draining engine refused (host_draining) still waits, and an open alone does not send it.
			await this.reconcile(workId).then(() => this.schedule(workId))
				.catch((error) => this.fail(new Error(`runtime release work ${workId}: ${errorText(error)}`)));
		}
	}

	/**
	 * Bug 704: the update's overlap deadline ended the old engine with this work still running in it. One instruction reopens the session
	 * on the new engine. It is stored before anything is sent, and the ended session was the work's only binding, so a gateway restart
	 * delivers the stored one and never adds a second.
	 */
	private continueCut(workId: string): void {
		const work = this.work(workId);
		this.store.addWorkCommand(workId, { kind: "instruct", requestKey: `update-cut:${workId}:${work.latestCommandSeq}`, sourceSessionPath: work.sessionPath,
			payload: TERMINAL_WORK.has(work.status) ? { instructions: ANSWER_CUT, watcher: "update_cut", report: "none", ended: work.status }
				: { instructions: UPDATE_CUT, watcher: "update_cut" } });
		this.notify(workId);
	}

	/**
	 * Work 3680071a: the merge turn of a work session (tool zgw_merge). Notices to the other works of the group go out as
	 * informational instruct commands through the normal command path.
	 */
	private async merge(work: WorkItem, p: RecordValue): Promise<unknown> {
		const repo = typeof p.repo === "string" && isAbsolute(p.repo) ? p.repo : work.cwd;
		const target = typeof p.target === "string" && p.target.trim() ? p.target.trim() : "dev";
		const group = { repo, target };
		let result: RecordValue;
		let notices: MergeNotice[];
		try {
			if (p.action === "announce") {
				const out = await this.merges.announce(work.id, { ...group, branch: required(p.branch), phase: p.phase as WaitingPhase,
					testedSha: typeof p.tested_sha === "string" && p.tested_sha.trim() ? p.tested_sha.trim() : null });
				this.branches.remember({ workId: work.id, repo: out.entry.repo, target: out.entry.target, branch: out.entry.branch });
				result = { entry: mergeView(out.entry) };
				notices = out.notices;
			} else if (p.action === "claim") {
				const out = await this.merges.claim(work.id, group);
				result = { granted: out.granted, reason: out.reason, position: out.position, entry: mergeView(out.entry),
					holder: out.holder && out.holder.workId !== work.id ? mergeView(out.holder) : null, ahead: out.ahead.map(mergeView) };
				notices = out.notices;
			} else if (p.action === "release") {
				if (p.outcome !== "merged" && p.outcome !== "aborted") throw new RoutingError("invalid_merge_outcome", 400);
				const out = await this.merges.release(work.id, { ...group, outcome: p.outcome,
					mergedSha: typeof p.merged_sha === "string" && p.merged_sha.trim() ? p.merged_sha.trim() : null });
				result = { released: true, outcome: p.outcome };
				notices = out.notices;
			} else if (p.action === "withdraw") {
				const out = await this.merges.withdraw(work.id, group);
				result = { removed: out.removed };
				notices = out.notices;
			} else if (p.action === "status") {
				const out = await this.merges.status();
				result = { merge_queue: out.groups.map(groupView) };
				notices = out.notices;
			} else {
				throw new RoutingError("invalid_merge_action", 400);
			}
		} catch (error) {
			if (error instanceof MergeQueueError) throw new RoutingError(error.code);
			throw error;
		}
		this.sendNotices(notices);
		return { ...result, notices_sent: notices.map((notice) => ({ to: notice.to, kind: notice.kind })) };
	}

	private sendNotices(notices: readonly MergeNotice[]): void {
		for (const notice of notices) this.sendNotice(notice.to, `merge-notice:${notice.key}`, noticePayload(notice, homePath));
	}

	/**
	 * Improvement 514: tells the owning open work once per run (pid and start time) that files in the folder of its running
	 * heavy command changed. A sub-task's command belongs to its root work (heavyOwned); main's commands and commands of no
	 * work get nothing. The request key makes a later snapshot, also after a gateway restart, add nothing. The slot watch calls
	 * this from its timer: a notice that cannot be stored is reported and tried again at the next change of the slots.
	 */
	notifyHeavyInputs(holders: readonly HeavyHolder[]): void {
		const changed = holders.filter((holder) => holder.inputChangedAt !== null);
		if (changed.length === 0) return;
		const snapshot = { holders: changed, waiting: [], ended: [] };
		for (const work of this.unsettledWorks()) {
			for (const { pid, kind, command, startedAt } of heavyOwned(snapshot, work.sessionPath, (path) => readSessionHeader(path).id).holding) {
				if (kind === null || startedAt === null) continue;
				try {
					this.sendNotice(work.id, `heavy-input:${pid}:${startedAt}`, heavyInputPayload({ pid, kind, command, startedAt }));
				} catch (error) {
					this.fail(error);
				}
			}
		}
	}

	/** Adds one informational gateway notice to an open work and delivers it; a request key already sent adds nothing. */
	private sendNotice(workId: string, requestKey: string, payload: Record<string, unknown>): void {
		const target = this.store.getWork(workId);
		if (!target || TERMINAL_WORK.has(target.status)) return;
		const command = this.store.addWorkCommand(workId, { kind: "instruct", requestKey, sourceSessionPath: target.sessionPath, payload });
		if (command.seq <= target.latestCommandSeq) return;
		if (command.delivery === "pending") this.schedule(workId);
		this.notify(workId);
	}

	private applySupersede(command: WorkCommand): void {
		if (!record(command.payload) || typeof command.payload.supersedes_command_id !== "string") return;
		const old = this.store.getWorkCommand(command.payload.supersedes_command_id);
		if (!old || old.workId !== command.workId) throw new RoutingError("invalid_supersede");
		if (old.delivery === "accepted") throw new RoutingError("superseded_command_already_accepted");
		this.store.setWorkCommandDelivery(old.id, "superseded", { disposition: `replaced_by:${command.id}` });
	}

	private schedule(workId: string): void {
		if (this.stopped || this.scheduled.has(workId)) return;
		this.scheduled.add(workId);
		setImmediate(() => {
			this.scheduled.delete(workId);
			if (!this.stopped) void this.dispatch(workId).catch((error) => this.fail(error));
		});
	}

	/** Resolves at the transmission boundary, not at worker completion. */
	async dispatch(workId: string): Promise<void> {
		if (!this.ready) return;
		const previous = this.flights.get(workId);
		if (previous) return previous;
		const generation = this.generation;
		// T1: reconcile runs once the flight is gone, so it sees this generation's settled dispatch.
		const flight: Promise<void> = this.transmit(workId)
			.finally(() => { if (this.flights.get(workId) === flight) this.flights.delete(workId); })
			.finally(() => this.reconcileAfterDispatch(workId, generation));
		this.flights.set(workId, flight);
		return flight;
	}

	private async transmit(workId: string): Promise<void> {
		const generation = this.generation;
		for (;;) {
			if (!this.ready || generation !== this.generation) return;
			for (const replacement of this.store.unsettledWorkCommands(workId).filter((c) => c.delivery === "pending")) this.applySupersede(replacement);
			const current = this.store.unsettledWorkCommands(workId);
			const held = this.bindings.get(workId)?.hold !== undefined;
			const command = current.find((c) => c.delivery === "pending" && (userStop(c) ||
				(!held && (c.kind === "cancel" || !current.some((prior) => prior.seq < c.seq && ["sending", "unknown", "pending"].includes(prior.delivery))))));
			if (!command) {
				// Bug 768: in the same line as the commands, so a hold never overtakes or follows an instruction into the session.
				if (await this.holdEnded(workId)) continue;
				return;
			}
			let binding: Binding;
			try { binding = await this.ensure(this.work(workId)); }
			catch (error) {
				if (!this.stopped) {
					if (generation === this.generation) {
						this.refuse(workId, error);
						const failed = this.admissionFailed.get(workId) ?? new Set<string>();
						this.admissionFailed.set(workId, failed.add(command.id));
						// Bug 791: nothing else would try again. A try that already waits keeps its grown delay: this can be the dispatch after it failed.
						if (this.refused.get(workId)?.retryable && !this.rechecks.has(workId)) this.recheck(workId, generation, RECHECK_FIRST_MS);
					}
					this.store.setWorkCommandDelivery(command.id, "pending", { error: errorText(error) });
					this.notify(workId);
				}
				return; // Admission failure: no prompt was sent. A recheck tries again when the refusal can pass.
			}
			if (!this.current(workId, binding)) return;
			// It may have been explicitly replaced while open_session was in flight.
			if (this.store.getWorkCommand(command.id)?.delivery !== "pending") continue;
			this.store.setWorkCommandDelivery(command.id, "sending");
			const interrupt = userStop(command);
			if (interrupt) this.endWaiting(command);
			const text = envelope(command);
			const message = workPrompt(text, command.kind, command.payload);
			const original = interrupt ? null : delegatedOriginal(command, text, binding.originalInput === true);
			// Agent isolation todo 18: an interrupt is a user Stop of the whole work session; its answer is the engine's receipt for each
			// execution the session owns (the turn, background shells, watches, eval cells, child tasks).
			// Operator decision q1 (one Stop state): the Stop holds the work session's automatic turns until its owner's own input. main's
			// controlling instruct is that input: the hold is released right before it is sent. A watcher status request, a merge notice or
			// another cancel never releases it.
			// Bug 768: the same for the hold of an ended work. Judged by the hold that was sent, not by its answer: a hold whose answer was lost
			// holds too, an instruction sent into it is never carried out, and releasing a session that is not held does nothing.
			// A cancel lifts this hold too, or the ended work would never read what it has to clean up, but not a person's Stop.
			const stopped = stoppedSince(this.store, command), hold = sentHold(this.store, workId);
			const cleanUp = command.kind === "cancel" && !interrupt && !stopped;
			const lift = ownerInstruct(command) ? stopped || hold !== null
				: cleanUp && hold !== null;
			if ((cleanUp || answersOnly(command.payload)) && TERMINAL_WORK.has(this.work(workId).status)) binding.unread = command.id;
			const pictures = this.options.pictures?.(userPictures(command.payload)) ?? [];
			const send = () => this.omo.command<RecordValue>("prompt", {
				sessionId: binding.sessionId, message, streamingBehavior: "steer", clientInputId: command.id,
				...(original ? { originalInput: original } : {}), ...(pictures.length > 0 ? { images: pictures } : {}),
			});
			const call = interrupt ? stopEngineSession(this.omo, binding.sessionId, "session") as Promise<RecordValue>
				: lift ? this.omo.command("resume_session", { sessionId: binding.sessionId, mode: "release" }).then(() => {
					if (hold !== null) this.noteHold(workId, ENDED_HOLD_LIFTED_KEY, hold, "ended_session_hold_lifted");
					return send();
				}) : send();
			if (interrupt) {
				for (const id of binding.questions) this.omo.send({ type: "extension_ui_response", sessionId: binding.sessionId, id, cancelled: true });
				this.options.onInterrupted?.(binding.owner);
				this.store.recordWorkUpdate(workId, { sourceKey: `interrupt:${command.id}`, kind: "observation", commandSeq: command.seq,
					summary: "Turn interruption requested; child cleanup is unconfirmed", details: { command_id: command.id, cleanupConfirmed: false } });
				this.store.observeWork(workId, "unknown", "interrupt_unconfirmed");
			}
			let timer: ReturnType<typeof setTimeout> | undefined;
			const receipt = call.then((data) => {
				if (this.stopped) return;
				this.store.setWorkCommandDelivery(command.id, "accepted", { disposition: interrupt ? "stop_receipt" : typeof data?.disposition === "string" ? data.disposition : "prompt_ack" });
				if (interrupt) this.recordStopReceipt(workId, binding, command, data);
				this.notify(workId);
				if (!interrupt && data?.disposition === "queued" && this.current(workId, binding)) {
					if (command.kind === "instruct" && !(record(command.payload) && command.payload.watcher === "status_request") && !isGatewayNotice(command.payload)) {
						this.options.onInstructionQueued?.(binding.owner);
					}
					void this.omo.command<State>("get_state", { sessionId: binding.sessionId })
						.then((state) => { if (this.current(workId, binding)) this.resumeQueuedCommand(workId, binding, state); })
						.catch((error) => this.fail(error));
				}
			}, (error: unknown) => {
				if (this.stopped) return;
				// Bug 720: a refusal after the answer time finds the command unknown, and an unknown one is never sent again.
				const again = !interrupt && notTaken(error, command.error) && this.store.getWorkCommand(command.id)?.delivery === "sending";
				const refused = this.store.setWorkCommandDelivery(command.id, again ? "pending" : error instanceof OmoCommandError ? "rejected" : "unknown", { error: errorText(error) });
				if (again) this.holdCommands(workId, binding);
				if (refused.delivery === "rejected") this.tellRefused(refused);
				if (!(error instanceof OmoCommandError)) this.store.observeWork(workId, "unknown", "prompt_receipt_unknown");
				this.notify(workId);
			});
			await Promise.race([receipt, new Promise<void>((resolve) => {
				timer = setTimeout(() => {
					if (!this.stopped) {
						const delivery = this.store.setWorkCommandDelivery(command.id, "unknown", { error: "ack_timeout" });
						if (delivery.delivery === "unknown") this.store.observeWork(workId, "unknown", "ack_timeout");
						this.notify(workId);
					}
					resolve();
				}, this.options.ackTimeoutMs ?? ACK_TIMEOUT_MS);
			})]).finally(() => clearTimeout(timer));
			// Keep listening for a late ACK, but it can update only the captured command, never the next one.
			void receipt.catch((error) => this.fail(error));
		}
	}

	/** Bug 768: the last lift (lastLift) of an ended work whose session was not held after it. A newer instruction reopens the work, so there is none then. */
	private unheldEnd(work: WorkItem): number | null {
		if (!TERMINAL_WORK.has(work.status)) return null;
		const lift = lastLift(this.store, work.id);
		return this.store.workUpdateBySource(work.id, `${ENDED_HOLD_KEY}${lift}`) ? null : lift;
	}

	/**
	 * Bug 768: the last turn of an ended work is over. The engine would go on by itself (an active goal, a watch, a sub task) while
	 * the card says the work ended, so its session is held until main's next instruction.
	 */
	private endTurnOver(workId: string): void {
		const lift = this.unheldEnd(this.work(workId)), { holdRefused, unread } = this.bindings.get(workId) ?? {};
		// A cancel that the engine took runs a turn of its own. Until the session read it, the session is idle or an earlier turn ends.
		if (lift === null || holdRefused || (unread !== undefined && this.store.getWorkCommand(unread)?.delivery === "accepted")) return;
		this.holdsDue.set(workId, lift);
		void this.dispatch(workId).catch((error) => this.fail(error));
	}

	/**
	 * Bug 768: the hold was refused because the engine closed the session while the hold was on its way. Nothing runs there any more, so that is no
	 * error. Only believed when the engine does not list the session as open. The hold is not noted: a session that is open again is held at the
	 * next connection.
	 */
	private async closedOnTheWay(workId: string, error: unknown): Promise<boolean> {
		if (!(error instanceof OmoCommandError) || error.code !== "session_not_attached") return false;
		const open = await answered(this.omo.command("list_sessions", { include_workers: true }), "list_sessions", READ_TIMEOUT_MS)
			.then(openSessions, () => null); // The refusal itself is reported then.
		return open !== null && !open.has(this.work(workId).sessionPath);
	}

	/** Sends the hold that is due, if any. A failed one is not recorded, so the next end of a turn or the next connection sends it again. */
	private async holdEnded(workId: string): Promise<boolean> {
		const lift = this.holdsDue.get(workId);
		this.holdsDue.delete(workId);
		const binding = this.bindings.get(workId);
		if (!binding || lift === undefined || this.unheldEnd(this.work(workId)) !== lift) return false;
		this.noteHold(workId, ENDED_HOLD_SENT_KEY, lift, "ended_session_hold_sent");
		const held = holdSession(this.omo, binding.sessionId).then((taken) => {
			if (this.stopped) return;
			if (taken) this.noteHold(workId, ENDED_HOLD_KEY, lift, "ended_session_held");
			else {
				binding.holdRefused = true;
				console.error(`work ${workId}: this engine cannot hold the session of an ended work`);
			}
		});
		await answered(held, `hold of work ${workId}`, this.options.ackTimeoutMs ?? ACK_TIMEOUT_MS)
			.catch(async (error) => { if (!(await this.closedOnTheWay(workId, error))) this.fail(error); });
		return true;
	}

	/**
	 * Bug 720: a Stop goes past the commands that wait. Sent after it, one of them would start the work again that was just stopped, so
	 * the Stop ends them.
	 */
	private endWaiting(stop: WorkCommand): void {
		for (const waiting of this.store.unsettledWorkCommands(stop.workId)) {
			if (waiting.delivery === "pending" && waiting.seq < stop.seq) this.store.setWorkCommandDelivery(waiting.id, "superseded", { disposition: `stopped_by:${stop.id}` });
		}
	}

	/**
	 * Bug 720: the engine refuses this session's prompts until its summary ended or the next engine has the session. compaction_end and the
	 * end of the binding let the commands go. Either event can be missed (a dropped link), so the engine's own state does it too.
	 */
	private holdCommands(workId: string, binding: Binding): void {
		const every = this.options.holdCheckMs ?? HOLD_CHECK_MS;
		const timer = setTimeout(async () => {
			const state = await answered(this.omo.command<{ isCompacting?: boolean }>("get_state", { sessionId: binding.sessionId }), "get_state", every)
				.catch((error: unknown) => error instanceof OmoCommandError ? error : null);
			if (!this.current(workId, binding) || binding.hold !== timer) return;
			if (state === null || (!(state instanceof OmoCommandError) && state.isCompacting === true)) return this.holdCommands(workId, binding);
			// The engine no longer has the session, and the event that says so was missed: the next command opens it again.
			if (state instanceof OmoCommandError && state.code === "unknown_session") this.unbind(workId, "parked");
			this.releaseCommands(workId, binding);
		}, every);
		timer.unref?.();
		binding.hold = timer;
	}

	private releaseCommands(workId: string, binding: Binding): void {
		clearTimeout(binding.hold);
		binding.hold = undefined;
		this.schedule(workId);
	}

	/** Bug 720: reconcile judges the newest command only, and not while the work runs, so a refusal for good is told to main here, at once. */
	private tellRefused(command: WorkCommand): void {
		const evidence = { commandId: command.id, commandSeq: command.seq, kind: command.kind, delivery: command.delivery, error: command.error };
		this.alertMain(command.workId, reconcileWorkId({ reason: "reconcile_confirm_unreachable", commandId: command.id }), command.seq,
			say(COMMAND_REFUSED, { seq: command.seq, error: command.error ?? "-" }), evidence, { source: "watcher", requiresUserAction: false });
	}

	/**
	 * Bug 369: the level a new work starts at is main's actual current level. The live engine state is the source; when it
	 * cannot be read, main's session file holds the last level the engine recorded. With neither, the work is refused:
	 * starting it at a default or a shared remembered level would silently change the level the user chose.
	 */
	private async mainThinkingLevel(conv: string, sessionId: string, sessionPath: string): Promise<string> {
		let cause: string;
		try {
			const state = await this.omo.command<{ thinkingLevel?: unknown; thinkingSelection?: unknown; thinkingLevelSource?: unknown }>("get_state", { sessionId });
			// Bug 432: while main runs on a fallback rung, main's level is the one its session file recorded.
			const live = sessionThinkingLevel(state, sessionPath);
			if (live) return live;
			cause = "state_without_level";
		} catch (error) {
			cause = errorText(error);
		}
		const recorded = sessionFileThinkingLevel(sessionPath);
		if (recorded) {
			console.error(`work start (${conv}): main thinking level read from its session file (${recorded}); live state unavailable: ${cause}`);
			return recorded;
		}
		console.error(`work start (${conv}) refused: main thinking level unavailable (live state: ${cause}; session file: no level entry)`);
		throw new RoutingError("main_thinking_level_unavailable", 503);
	}

	private async ensure(work: WorkItem): Promise<Binding> {
		if (!this.ready) throw new RoutingError("omo_not_ready", 503);
		const existing = this.bindings.get(work.id);
		if (existing) return existing;
		const prior = this.opening.get(work.id);
		if (prior && !prior.missed) return prior.promise;
		const generation = this.generation;
		const saved = this.store.getSetting("omo.model");
		const model: { provider: string; modelId: string } | null = saved ? JSON.parse(saved) : null;
		// Improvement 349: the open answers with the state the engine applied; only the start command's open is the work's start.
		const ticket = this.modelRead(work.id);
		const last = this.store.latestWorkCommand(work.id);
		const starting = last === null || (last.kind === "start" && last.delivery === "pending");
		// Bug 655: an open sent again keeps the waiters of the unanswered one (a command's dispatch may be among them).
		const opening: Opening = { ...(prior ?? Promise.withResolvers<Binding>()), missed: false };
		const attempt = ++this.attempts;
		const sent = this.omo.command<{ sessionId: string; attached?: boolean; state?: State }>("open_session", {
			sessionPath: work.sessionPath, cwd: work.cwd, permissionPreset: this.options.permissionPreset, kind: "worker", promptSurface: "app", retain_on_disconnect: true, auto_title: false,
			// Native applies these only on first creation, never on a persisted resume.
			...(model ? { provider: model.provider, modelId: model.modelId } : {}),
			// Bug 369: the level this work's session starts at (main's level when the work was created).
			...(work.thinkingLevel ? { thinkingLevel: work.thinkingLevel } : {}),
			context: { zgw_role: "work", zgw_work: work.id, zgw_conv: work.ownerConv },
		}).then((opened) => {
			if (!this.ready || generation !== this.generation) throw new Error("stale_open_session");
			// Bug 655: another attempt's open was answered first. Its binding stays; if that session closed since, this answer is about it.
			const bound = this.bindings.get(work.id);
			if (bound) return bound;
			if (!this.applies(work.id, attempt)) throw new Error("stale_open_session");
			const owner: WorkSessionOwner = {
				conv: work.ownerConv, scope: `work:${work.id}`,
				sessionId: opened.sessionId, sessionPath: work.sessionPath,
			};
			const binding: Binding = { sessionId: opened.sessionId, generation, questions: new Set(), owner,
				retryPhase: opened.state?.isStreaming === true ? "running" : "idle", retryRevision: 0, turns: 0 };
			binding.originalInput = originalInputProtected(opened.state);
			this.bindings.set(work.id, binding);
			this.observeModel(work.id, ticket, opened.state, [], starting);
			this.refused.delete(work.id);
			this.admissionFailed.delete(work.id);
			this.lifecycle.delete(work.id);
			this.options.onBound?.(owner, opened.state?.pendingQuestions ?? []);
			const replay = this.pendingUi.get(opened.sessionId) ?? [];
			this.pendingUi.delete(opened.sessionId);
			for (const event of replay) this.onEvent(event);
			this.learnChildren(work.id, binding, opened.state?.sessionId);
			// Bug 674: the refusal of the open sent again already ended this open's waiters, so nothing would read the session it opened.
			if (this.opening.get(work.id)?.promise !== opening.promise) void this.recover(work.id, generation);
			return binding;
		});
		this.opening.set(work.id, opening);
		const settled = () => {
			if (this.opening.get(work.id)?.promise === opening.promise) this.opening.delete(work.id);
			if (this.opening.size === 0) this.pendingUi.clear();
		};
		void sent.then((binding) => {
			settled();
			opening.resolve(binding);
		}, (error: unknown) => {
			// While the open sent again is under way, only that one may refuse the waiters.
			const newest = this.opening.get(work.id);
			if (newest !== opening && newest?.promise === opening.promise) return;
			settled();
			opening.reject(error);
		});
		return opening.promise;
	}

	/** Bug 655: whether the answer to [attempt] may be applied to the work: not when a newer attempt's answer already was. */
	private applies(workId: string, attempt: number): boolean {
		if (attempt < (this.appliedAttempts.get(workId) ?? 0)) return false;
		this.appliedAttempts.set(workId, attempt);
		return true;
	}

	/**
	 * Bug 282 (F3 F-1): a bind starts with the child-task count unknown, and an idle work without sub-tasks sends no later
	 * `omo.task.updated` (its snapshot at session start arrives before the open ACK, while the session is unbound). So every
	 * bind asks OMO once, by the durable session id. An answer without a task list (an OMO without `omo.task.list`,
	 * not_found) or no answer leaves the count unknown, which keeps closures off. Known children re-run the T1 evaluation.
	 */
	private learnChildren(workId: string, binding: Binding, durableSessionId: string | undefined): void {
		if (typeof durableSessionId !== "string") return;
		void this.omo.command<unknown>("extension_request", { sessionId: binding.sessionId, name: "omo.task.list", data: { parent_session_id: durableSessionId } })
			.then((answer) => {
				if (!this.current(workId, binding) || !record(answer) || !Array.isArray(answer.tasks)) return;
				this.options.onChildTasks?.(workId, answer.tasks);
				this.schedule(workId);
			}, (error: unknown) => {
				// A refusal (no such request on this OMO) is OMO's answer that it cannot tell: the count stays unknown.
				if (!(error instanceof OmoCommandError)) this.fail(error);
			});
	}

	/**
	 * Entries appended after `since`, read forward in pages (bug 573); from the first entry when there is no cursor yet or native
	 * no longer has it.
	 */
	private async entriesAfter(sessionId: string, since: string | null, live: () => boolean): Promise<Entry[] | null> {
		if (since !== null) {
			try {
				return await readForward<Entry>(this.omo, sessionId, since, live);
			} catch (error) {
				if (!entryNotFound(error)) throw error;
			}
		}
		return this.walk(live, (turn) => readForward<Entry>(this.omo, sessionId, null, turn));
	}

	/**
	 * Runs one long read when the one before it ended. Bug 655: a read the engine stopped answering gives its place up after
	 * READ_TIMEOUT_MS and still ends when it is answered. The bound is per page, not per read, so a long history that keeps coming
	 * keeps its place: `live` is asked before every page.
	 */
	private walk<T>(live: () => boolean, read: (turn: () => boolean) => Promise<T>): Promise<T> {
		const place = Promise.withResolvers<void>();
		let timer: ReturnType<typeof setTimeout> | undefined;
		const run = this.walks.then(() => read(() => {
			clearTimeout(timer);
			timer = setTimeout(place.resolve, READ_TIMEOUT_MS);
			return live();
		}));
		const ended = () => {
			clearTimeout(timer);
			place.resolve();
		};
		void run.then(ended, ended);
		this.walks = place.promise;
		return run;
	}

	/**
	 * Bug 573: the entries a live work report is checked against. The page after the cursor when it holds the report (the usual
	 * case); otherwise the newest pages back to the report: recovery may already have read past it, or the cursor is missing,
	 * unknown to native, or more than one page old. `stop` is "limit" when the report was not within TAIL_READ_BYTES of the end.
	 */
	private async reportEntries(sessionId: string, cursor: string | null, reported: (entry: Entry) => boolean, live: () => boolean): Promise<{ entries: Entry[]; stop: TailRead } | null> {
		if (cursor !== null) {
			try {
				const page = await this.omo.command<{ entries: Entry[] }>("get_entries", { sessionId, since: cursor, maxBytes: PAGE_BYTES });
				if (page.entries.some(reported)) return { entries: page.entries, stop: "enough" };
			} catch (error) {
				if (!entryNotFound(error)) throw error;
			}
		}
		const pages: (readonly Entry[])[] = [];
		const stop = await this.walk(live, (turn) => readBackward<Entry>(this.omo, sessionId, (page) => { pages.push(page); return page.some(reported); }, turn));
		return stop && { entries: pages.reverse().flat(), stop };
	}

	/**
	 * A main report entry and main's user texts, from the Hub's ledger when one is attached. Null when stale. Without a ledger the
	 * session is read from the end (bug 573) until the entry and the user message that carried its decision command are read: the
	 * store accepts the report only when one user message has that command's text as a line, and that message precedes the report.
	 */
	private async mainReport(conv: string, sessionId: string, sessionPath: string, entryId: unknown, commandId: unknown, live: () => boolean): Promise<{ entry: Entry | undefined; userMessages: string[] } | null> {
		if (!this.options.mainLedger) {
			const operation = typeof commandId === "string" ? this.store.decisionOperation(commandId) : null;
			const input = typeof operation?.data.mainInputSeq === "number" ? this.store.getEvent(operation.data.mainInputSeq) : null;
			const expected = record(input?.data) && typeof input.data.text === "string" ? input.data.text : null;
			let entry: Entry | undefined;
			const userMessages: string[] = [];
			const stop = await this.walk(live, (turn) => readBackward<Entry>(this.omo, sessionId, (page) => {
				for (const candidate of page) {
					if (candidate.id === entryId) entry = candidate;
					if (candidate.type === "message" && candidate.message?.role === "user") userMessages.push(messageText(candidate.message?.content));
				}
				return entry !== undefined && expected !== null && userMessages.some((message) => message.split("\n").includes(expected));
			}, turn));
			return stop && { entry, userMessages };
		}
		const ledger = await this.options.mainLedger(conv, sessionId);
		if (!ledger || ledger.sessionPath !== sessionPath) return null;
		const stored = typeof entryId === "string" ? this.store.ledgerEntry(sessionPath, entryId) : null;
		return {
			entry: stored ? { id: stored.entryId, type: stored.type, customType: stored.customType ?? undefined, data: stored.data } : undefined,
			userMessages: this.store.ledgerUserTexts(sessionPath),
		};
	}

	private matches(value: unknown, command: WorkCommand): boolean {
		const e = parseWorkEnvelope(value);
		return e !== null && e.work_id === command.workId && e.command_id === command.id && e.command_seq === command.seq && e.kind === command.kind && isDeepStrictEqual(e.payload, command.payload);
	}

	private report(work: WorkItem, entry: Entry, cursor?: string) {
		const data = entry.data;
		if (!record(data) || data.work_id !== work.id || !text(data.report_id) || !text(data.summary) || !reportKinds.has(data.kind as WorkUpdateKind) || !Number.isSafeInteger(data.command_seq)) throw new RoutingError("invalid_work_report", 400);
		let source: unknown;
		try { source = JSON.parse(data.report_id); } catch { throw new RoutingError("invalid_report_source", 400); }
		if (!Array.isArray(source) || source.length !== 2 || source[0] !== work.sessionPath || !text(source[1])) throw new RoutingError("invalid_report_source", 400);
		const command = typeof data.command_seq === "number" ? this.store.workCommandAt(work.id, data.command_seq) : null;
		if (!command || command.id !== data.command_id) throw new RoutingError("report_command_mismatch");
		const known = this.store.workUpdateBySource(work.id, data.report_id);
		// Bug 767: only scope "work" ends the work. An engine session older than the scope sends none; that is its instruction done, except in a
		// scheduled run or an engine check, which get no later instruction. A report stored as completed before the scope existed keeps its kind
		// when it is read again.
		const scope = data.scope ?? (this.store.isScheduledWork(work.id) || this.store.isOmoCheckWork(work.id) ? "work" : "instruction");
		const done = data.kind === "completed" && scope !== "work" && known?.kind !== "completed";
		const details = data.details ?? null;
		const report: WorkReport = { sourceKey: data.report_id, kind: done ? "waiting" : data.kind as WorkUpdateKind, commandSeq: command.seq, summary: data.summary,
			details: done ? { ...(record(details) ? details : { details }), instruction_done: true } : details };
		return this.commit(work, known === null, () => this.store.recordWorkUpdate(work.id, report, cursor));
	}

	/** Closes a work whose goal is met without a report of its own. */
	private complete(work: WorkItem, sourceKey: string, summary: string): void {
		this.commit(work, true, () => this.store.completeWork(work.id, sourceKey, summary));
		this.options.onWorkEnded?.(work.id);
		// Bug 768: no turn runs whose end would hold the session.
		this.endTurnOver(work.id);
	}

	/** Bug 931: the work that took over the rest of this one is done, and this one is at rest (src/work-watch.ts heldVerdict). */
	completeHandedOver(work: WorkItem, summary: string): void {
		this.complete(work, `closed-by-handover:${this.store.standingHold(work.id)!.toWork}`, summary);
	}

	/** Makes a store change that can end the work and passes on what it changed; `fresh` is false for a report stored before. */
	private commit<T>(work: WorkItem, fresh: boolean, change: () => T): T {
		const before = this.store.recentEvents(work.ownerConv, 1).at(-1)?.seq ?? 0;
		let result: T;
		try {
			result = change();
			if (fresh) {
				for (const event of this.store.eventsOf(work.ownerConv, ["action.request", "action.resolved"], before)) this.options.onPublished(event);
			}
		} finally {
			this.options.onDecisionsChanged?.();
		}
		if (fresh) this.options.onUpdate?.(this.work(work.id));
		if (fresh && TERMINAL_WORK.has(this.work(work.id).status)) {
			void this.merges.workEnded().then((notices) => this.sendNotices(notices)).catch((error) => this.fail(error));
		}
		return result;
	}

	/** Bug 767: a work that waits lost no turn with its session, so its wait stands. Any other unfinished work is unknown now. */
	private sessionLost(work: WorkItem, reason: "session_closed" | "omo_disconnected"): void {
		if (work.status !== "waiting") this.store.observeWork(work.id, "unknown", reason);
	}

	async reconcile(workId: string): Promise<void> {
		const prior = this.reconciliations.get(workId);
		if (prior) return prior;
		const run = this.readEvidence(workId).finally(() => { if (this.reconciliations.get(workId) === run) this.reconciliations.delete(workId); });
		this.reconciliations.set(workId, run);
		return run;
	}

	/**
	 * Reads a work's session after the engine came back, then lets its commands go. Never rejects. One work at a time, rechecks
	 * included: concurrent reads of large work sessions overflow the native per-connection queue and the bridge frontend budget,
	 * dropping this connection. Bug 655: so one work holds the others back for READ_TIMEOUT_MS at most.
	 */
	private recover(workId: string, generation: number, recheckMs = RECHECK_FIRST_MS): Promise<void> {
		this.recoveries = this.recoveries.then(() => this.recoverNow(workId, generation, recheckMs));
		return this.recoveries;
	}

	private async recoverNow(workId: string, generation: number, recheckMs: number): Promise<void> {
		if (!this.ready || generation !== this.generation) return;
		let read: Promise<void> | undefined;
		try {
			// The schedule belongs to the read, not to the wait: a late answer lets the work's commands go too.
			read = this.ensure(this.work(workId)).then(() => this.reconcile(workId)).then(() => this.schedule(workId));
			await answered(read, `work ${workId}`, READ_TIMEOUT_MS);
		} catch (error) {
			if (generation === this.generation) {
				if (error instanceof UnansweredError) {
					// No answer is no evidence: the work stays unread and unjudged. The next attempt must send its own command.
					const opening = this.opening.get(workId);
					if (opening) opening.missed = true;
					else this.reconciliations.delete(workId);
					this.recheck(workId, generation, recheckMs);
					// Bug 674: a refusal after the bound is evidence too, unless a read or open of the work sent after the bound was applied first.
					const missed = this.attempts;
					void read?.catch((late: unknown) => {
						if (generation !== this.generation || (this.appliedAttempts.get(workId) ?? 0) > missed) return;
						this.refusedRead(workId, generation, recheckMs, late);
						this.fail(late);
					});
				} else this.refusedRead(workId, generation, recheckMs, error);
			}
			this.fail(error);
		}
	}

	/** T2: a refused recovery read is reconcile evidence; dispatch still runs so T1 evaluates it. Only a refusal for now is sent again. */
	private refusedRead(workId: string, generation: number, recheckMs: number, error: unknown): void {
		this.refuse(workId, error);
		this.schedule(workId);
		// A refusal after the bound comes when the recheck of the missed read already waits.
		if (this.refused.get(workId)?.retryable) this.recheck(workId, generation, recheckMs);
		else this.endRecheck(workId);
	}

	/**
	 * Bug 655: nothing else reads a quiet work again on this connection, so the router does. An applied read cancels it. Bug 791: never
	 * before the time the engine asked for with its refusal.
	 */
	private recheck(workId: string, generation: number, leastMs: number): void {
		const delayMs = Math.max(leastMs, this.refused.get(workId)?.retryAfterMs ?? 0);
		clearTimeout(this.rechecks.get(workId));
		const timer = setTimeout(() => {
			this.rechecks.delete(workId);
			const work = this.store.getWork(workId);
			if (work && !TERMINAL_WORK.has(work.status)) void this.recover(workId, generation, Math.min(delayMs * 2, RECHECK_MAX_MS));
		}, delayMs);
		timer.unref?.();
		this.rechecks.set(workId, timer);
	}

	private endRecheck(workId: string): void {
		clearTimeout(this.rechecks.get(workId));
		this.rechecks.delete(workId);
	}

	private resumeQueuedCommand(workId: string, binding: Binding, state: State): void {
		if (state.atomicQueuedResume !== true || state.isStreaming !== false || !state.queueEpoch) return;
		const input = state.ordered?.find((item) => item.mode === "steer") ?? state.ordered?.[0];
		if (!input?.clientInputId) return;
		const command = this.store.getWorkCommand(input.clientInputId);
		if (!command || command.workId !== workId || command.delivery !== "accepted" || !this.matches(input.text, command)) return;
		// An ended work goes on for the cancel that lifted its hold only (bug 768). That one waits here when the hold still stopped a turn as it came.
		const work = this.work(workId);
		if (TERMINAL_WORK.has(work.status) && this.unheldEnd(work) !== command.seq) return;
		binding.unread = command.id;
		void this.omo.command("resume_queued_input", {
			sessionId: binding.sessionId, clientInputId: command.id, queueEpoch: state.queueEpoch,
		}).catch((error) => this.fail(error));
	}
	/**
	 * Agent isolation todo 18: stores the engine's Stop receipt of an interrupt (one item per owned execution, stopped or failed) as
	 * the observation the watcher judges the cancel by, then reads the session state so a lifecycle after the receipt is observed even
	 * when the Stop changed nothing the engine announces.
	 */
	private recordStopReceipt(workId: string, binding: Binding, command: WorkCommand, answer: unknown): void {
		const receipt = ownedStopReceipt(answer);
		this.store.recordWorkUpdate(workId, { sourceKey: `${OWNED_STOP_KEY}${command.id}`, kind: "observation", commandSeq: command.seq,
			summary: receipt.failed.length > 0 ? "owned_stop_failed" : "owned_stop_received",
			details: { stopped: receipt.stopped, failed: receipt.failed } });
		void this.omo.command<State>("get_state", { sessionId: binding.sessionId }).then((state) => {
			if (!this.current(workId, binding)) return;
			if (typeof state.isStreaming === "boolean") this.options.onRuntime?.(workId, state.isStreaming);
			this.options.onLifecycle?.(workId, state.lifecycle);
		}).catch((error) => this.fail(error));
	}

	private async readEvidence(workId: string): Promise<void> {
		const work = this.work(workId);
		const binding = await this.ensure(work);
		let replyRevision = this.options.replies?.revision();
		const ticket = this.modelRead(workId);
		const attempt = ++this.attempts;
		const retryRevision = binding.retryRevision;
		const turns = binding.turns;
		const [entries, state] = await Promise.all([
			this.entriesAfter(binding.sessionId, this.store.workEntryCursor(workId), () => {
				replyRevision = this.options.replies?.revision();
				return this.current(workId, binding);
			}),
			this.omo.command<State>("get_state", { sessionId: binding.sessionId }),
		]);
		const stateReadAt = new Date().toISOString();
		if (!entries || !this.current(workId, binding)) return;
		// Bug 943: a turn began or ended since the commands were sent, so the answers tell what was true before that: read again.
		if (binding.turns !== turns) return this.readEvidence(workId);
		if (!this.applies(workId, attempt)) return;
		// Bug 655: the work is read now, so an earlier refusal says nothing about it any more and no recheck is due.
		this.refused.delete(workId);
		this.endRecheck(workId);
		this.observeModel(workId, ticket, state, entries, false);
		if (replyRevision !== undefined) this.options.replies?.observe({ sessionPath: work.sessionPath, conv: work.ownerConv, workId, title: work.title }, entries, replyRevision);
		const receipts = dialogReceipts(state.answeredUiRequests);
		if (receipts.length > 0) this.options.onDialogAnswers?.(binding.owner, receipts);
		// Bug 674: a read sent before an earlier read's answer was applied is no second sighting of the requests waiting without a card
		// (src/work-watch.ts humanRequests): the gateway had no turn to card them in between. A recovery read sent again after
		// READ_TIMEOUT_MS overlaps the one it replaced, and the UI replay that brings their cards comes only after the recovery.
		const sighting = attempt > (this.uiSightings.get(workId) ?? 0);
		this.uiSightings.set(workId, this.attempts);
		if (sighting) this.options.onPendingUi?.(binding.owner, Array.isArray(state.pendingQuestions) ? state.pendingQuestions : null,
			Array.isArray(state.pendingDialogs) ? state.pendingDialogs : null);
		for (const entry of entries) {
			if (entry.type === "custom" && (entry.customType === "zgw.native_permission_asked" || entry.customType === "zgw.native_permission_replied")) {
				this.store.recordNativePermissionEvidence(binding.owner,
					entry.customType === "zgw.native_permission_asked" ? "asked" : "replied", entry.data);
			}
			if (entry.type === "custom" && entry.customType === "zgw.git_guard_cleared") this.options.onGitGuardCleared?.(binding.owner, entry.data);
		}
		const evidence = [...queue(state), ...entries.filter((e) => e.type === "message" && e.message?.role === "user").map((e) => messageText(e.message?.content))];
		// While an update moves the session, the engine it leaves reads idle: a work taken for stopped then is not opened again after the
		// release. The next engine shows whether it goes on.
		const moving = this.options.moving?.(binding.sessionId) === true;
		if (state.isStreaming === true || (state.isStreaming === false && !moving)) {
			const matched = new Set(this.store.currentWorkCommands(workId).filter((command) => evidence.some((value) => this.matches(value, command))).map((command) => command.id));
			this.lastState.set(workId, { isStreaming: state.isStreaming, waiting: sessionWaiting(state), quiet: ownedQuiet(state.lifecycle), stateReadAt, matched });
		}
		for (const command of this.store.unsettledWorkCommands(workId)) {
			if (evidence.some((value) => this.matches(value, command))) this.store.setWorkCommandDelivery(command.id, "accepted", { disposition: "command_envelope" });
		}
		this.resumeQueuedCommand(workId, binding, state);
		let deferred = entries.length;
		for (const [index, entry] of entries.entries()) {
			if (entry.type !== "custom" || entry.customType !== "zgw.work_report") continue;
			try {
				this.report(work, entry, entry.id);
			} catch (error) {
				// The live report call already showed the worker this refusal; recovery skips the entry.
				// Unresolved commands retain their receipt state; completion needs a new valid report.
				if (refusedForGood(error)) continue;
				if (!(error instanceof WorkStoreError) || error.code !== "required_decisions_pending") throw error;
				deferred = Math.min(deferred, index);
			}
		}
		// Everything before the first deferred report is applied; that report is read again next time.
		const applied = entries[deferred - 1];
		if (applied) this.store.setWorkEntryCursor(workId, applied.id);
		const observed = this.work(workId);
		if (state.isStreaming === true && ["submitted", "running", "unknown"].includes(observed.status)) {
			this.store.observeWork(workId, "running", "streaming_state");
		} else if (state.isStreaming === false && sessionWaiting(state)) {
			if (["submitted", "running", "unknown"].includes(observed.status)) this.store.observeWork(workId, "running", "session_waiting");
		} else if (state.isStreaming === false && !moving) {
			const latest = this.store.latestWorkCommand(workId);
			if (observed.status === "running" || (observed.status === "submitted" && latest && ["sending", "accepted", "unknown"].includes(latest.delivery))) {
				// Bug 767: a work that reported that it waits goes on waiting after a turn that asked it for nothing (a notice, a wake of its own).
				const cut = turnCut(entries), wait = cut ? null : this.store.standingWait(workId);
				// Work 5417268e: a work whose answer the user stopped waits for the user, also after it answered a later message.
				if (wait === null && !cut && this.store.standingAnswerStop(workId) !== null) this.store.observeWork(workId, "waiting", "answer_stopped");
				else if (wait === null) this.store.observeWork(workId, "unknown", "runtime_not_running");
				else this.store.observeWork(workId, this.store.requiredWorkDecisionIds(workId).length > 0 ? "waiting_input" : "waiting", wait.summary);
			}
		}
		this.options.onEntriesRead?.(workId, entries);
		// Bug 768: the end report was read only now, or the gateway was away when its turn ended.
		if (state.isStreaming === false) this.endTurnOver(workId);
		// Absence, idle, and queue emptiness never authorize a replay.
		if (binding.retryRevision === retryRevision && binding.retryPhase === "idle") this.observeProviderRetry(workId, binding, idleProviderRetry(state));
		if (typeof state.isStreaming === "boolean") this.options.onRuntime?.(workId, state.isStreaming);
		this.options.onLifecycle?.(workId, state.lifecycle);
		this.notify(workId);
	}

	private providerRetryGate(workId: string): "allowed" | "held" | "ended" {
		const work = this.store.getWork(workId);
		if (!work || TERMINAL_WORK.has(work.status)) return "ended";
		const latest = this.store.currentWorkCommands(workId).filter(command => !isGatewayNotice(command.payload)).at(-1);
		if (latest?.kind === "cancel") return "ended";
		if (work.status === "waiting_input" || this.store.unresolvedWorkDecisions(workId) !== 0 ||
			latest?.delivery !== "accepted") return "held";
		return "allowed";
	}

	private observeProviderRetry(workId: string, binding: Binding, candidate: ProviderRetry | null): void {
		this.providerRetries.observe(workId, candidate && this.providerRetryGate(workId) === "allowed" ? candidate : null,
			retry => this.retryProvider(workId, binding, retry));
	}

	private mayRetryProvider(workId: string, binding: Binding, gate = this.providerRetryGate(workId)): boolean {
		return this.current(workId, binding) && !this.turning.has(workId) && !this.flights.has(workId) && gate === "allowed";
	}

	private async readProviderRetryAtIdle(workId: string, binding: Binding): Promise<void> {
		const revision = binding.retryRevision;
		const current = () => this.current(workId, binding) && binding.retryRevision === revision;
		try {
			const state = await this.omo.command<State>("get_state", { sessionId: binding.sessionId });
			if (current()) this.observeProviderRetry(workId, binding, idleProviderRetry(state));
		} finally {
			if (current()) {
				binding.retryPhase = "idle";
				this.options.onProviderRetry?.(workId, this.providerRetries.at(workId));
			}
		}
	}

	private async retryProvider(workId: string, binding: Binding, retry: ProviderRetry): Promise<void> {
		if (!this.current(workId, binding) || !this.providerRetries.current(workId, retry)) return;
		const before = this.providerRetryGate(workId);
		if (before === "ended") return this.providerRetries.clear(workId);
		if (!this.mayRetryProvider(workId, binding, before)) return;
		const state = await this.omo.command<State>("get_state", { sessionId: binding.sessionId });
		if (!this.current(workId, binding) || !this.providerRetries.current(workId, retry)) return;
		const current = idleProviderRetry(state);
		if (current && sameProviderRetry(current, retry)) {
			const after = this.providerRetryGate(workId);
			if (after === "ended") return this.providerRetries.clear(workId);
			if (this.mayRetryProvider(workId, binding, after) && this.providerRetries.claimDispatch(workId, retry)) {
				const revision = binding.retryRevision;
				const result = await this.omo.command<unknown>("extension_request", { sessionId: binding.sessionId, name: PROVIDER_RETRY_RPC, data: retry });
				if (this.current(workId, binding) && binding.retryRevision === revision && this.providerRetries.current(workId, retry) &&
					record(result) && result.kind === "started") this.options.onProviderRetry?.(workId, "started");
			}
			return;
		}
		if (current) return this.observeProviderRetry(workId, binding, current);
		// Clear only when the idle durable failure itself is gone; let agent_start handle an already-streaming turn.
		if (state.isStreaming === false) {
			const durable = providerRetry(state.lifecycle);
			if (!durable || !sameProviderRetry(durable, retry)) this.providerRetries.clear(workId);
		}
	}

	onEvent(event: OmoEvent): boolean {
		if (!this.ready) return false;
		const ui = workUiEvent(event);
		const found = [...this.bindings].find(([, binding]) => binding.sessionId === event.sessionId);
		if (!found) {
			// Retain replay frames only during an acknowledged-open attempt. A frame cannot bind
			// itself: only the later matching open ACK may select and forward this buffer.
			if (ui && event.sessionId && this.opening.size > 0) {
				const replay = this.pendingUi.get(event.sessionId) ?? [];
				replay.push(event);
				this.pendingUi.set(event.sessionId, replay);
			}
			return false;
		}
		const [workId, binding] = found;
		if (!this.current(workId, binding)) return false;
		// Bug 943: a state read sent before this boundary is not applied. The settle of a closing session does not count: it cannot be read.
		if (event.type === "agent_start" || (event.type === "agent_settled" && event.reason !== "session_closed")) binding.turns++;
		// Native sends agent_settled before the idle boundary that commits failure/retry facts.
		// Keep an error provisional until a state read started at idle; normal dispatch still uses agent_settled.
		if (event.type === "agent_start") {
			binding.turnAt = Date.now();
			binding.retryPhase = "running";
			binding.retryRevision++;
			this.providerRetries.clear(workId);
			this.options.onProviderRetry?.(workId, null);
		} else if (event.type === "agent_end" && binding.retryPhase === "idle") {
			binding.retryPhase = "running";
			binding.retryRevision++;
		} else if (event.type === "agent_settled" && event.reason !== "session_closed" && binding.retryPhase === "running") {
			binding.retryPhase = "settling";
			this.options.onProviderRetry?.(workId, "settling");
		} else if (event.type === "agent_idle" && binding.retryPhase === "settling") {
			binding.retryPhase = "reading_idle";
			void this.readProviderRetryAtIdle(workId, binding).catch(error => this.fail(error));
		}
		this.options.onWorkEvent?.(workId, event);
		if (event.type === "compaction_end" && binding.hold !== undefined) this.releaseCommands(workId, binding);
		// Improvement 349: the engine applied a model switch. It sends model_changed only after every admission hook accepted
		// the switch, with the model and thinking level now in force. Its thinking_level_changed is not used: a switch sends
		// one before its admission and can still roll back, so a thinking-only change is recorded by the next reconcile.
		if (event.type === "model_changed") this.observeModel(workId, this.modelRead(workId), { model: event.model, thinkingLevel: event.thinkingLevel }, [event], false);
		if (this.options.replies && event.type === "entry_appended") {
			const entry = nativeReplyEntry(event.entry);
			const work = this.work(workId);
			if (entry) this.options.replies.observe({ sessionPath: work.sessionPath, conv: work.ownerConv, workId, title: work.title },
				[entry], this.options.replies.revision());
		}
		const notice = workNativeNotice(event, () => this.store.isOmoCheckWork(workId));
		if (notice) {
			const { sourceKey, summary, details } = notice;
			if (notice.alert) {
				// This is an alert, not command receipt or proof the whole verification failed.
				const update = this.store.recordWatchAlert(workId, { sourceKey, commandSeq: null, summary,
					details: { ...details, requiresUserAction: true } });
				if (update) this.options.onUpdate?.(this.work(workId));
			} else {
				this.store.recordWorkUpdate(workId, { sourceKey, commandSeq: null, summary, details, kind: "observation" });
			}
			return true;
		}
		if (ui) this.options.onUiEvent?.(binding.owner, event);
		if (event.type === "agent_start") this.turning.add(workId);
		if (event.type === "agent_settled" || event.type === "session_parked" || event.type === "session_closed") this.turning.delete(workId);
		// Bug 768: the engine says which command a message of the conversation is.
		if (event.type === "message_end" && record(event.message) && event.message.clientInputId === binding.unread) binding.unread = undefined;
		// Bug 768: not agent_settled, which does not come while the engine goes on by itself. A turn that is tried again is not over.
		if (event.type === "agent_end" && event.willRetry !== true) this.endTurnOver(workId);
		if (event.type === "agent_start") {
			this.store.observeWork(workId, "running", "agent_start");
			this.notify(workId);
		}
		if (event.type === "extension_ui_request" && typeof event.id === "string" && event.method !== "notify") binding.questions.add(event.id);
		if (event.type === "question_resolved" && typeof event.id === "string") binding.questions.delete(event.id);
		if (event.type === "session_parked" || event.type === "session_closed") {
			const cut = event.cutByUpdate === true && this.goesOn(workId);
			this.unbind(workId, cut || event.type === "session_parked" || event.reason === "handoff_parked" ? "parked" : "closed");
			if (cut) this.continueCut(workId);
			else if (event.type === "session_closed" && event.reason !== "handoff_parked") {
				this.sessionLost(this.work(workId), "session_closed");
				this.notify(workId);
			}
			// Parked (handoff_parked) is not failure, and a generation slot removal is not this session's loss.
			if (!cut && event.type === "session_closed" && typeof event.reason === "string" && event.reason !== "handoff_parked" &&
				event.reason !== "generation_ended" && event.synthetic !== true) {
				this.lifecycle.set(workId, { kind: "closed", reason: event.reason, at: new Date().toISOString() });
			}
			this.schedule(workId); // T4
		}
		// senpi publishes agent_settled (reason session_closed) before it seals a session closed or
		// parked mid-turn; that session can no longer be read, and its lifecycle event follows.
		else if (event.type === "agent_settled" && event.reason !== "session_closed") {
			const turnEndSeq = this.store.newestSeq();
			void this.reconcile(workId).then(() => {
				if (this.current(workId, binding)) this.options.onSettled?.(binding.owner, turnEndSeq);
				if (this.finished(workId)) this.options.onWorkEnded?.(workId);
				this.schedule(workId); // T3
			}).catch((error) => this.fail(error));
		}
		return true;
	}

	/**
	 * Main's recovery goes first (src/work-recovery.ts recoverWorks); work reconciliation never blocks main input. Bug 655: "ready"
	 * always finishes, because the work watcher starts after it.
	 */
	async onStatus(status: OmoStatus): Promise<void> {
		if (this.stopped) return;
		if (status === "ready" && this.omo.currentStatus !== "ready") return;
		this.status = status;
		if (status !== "ready") {
			const attached = new Set(this.bindings.keys());
			this.generation++;
			this.attached = false;
			for (const workId of [...this.bindings.keys()]) this.unbind(workId, "disconnected");
			this.clearEvidence();
			this.opening.clear();
			this.pendingUi.clear();
			const affected: string[] = [];
			const works = new Map(this.unsettledWorks().map((work) => [work.id, work]));
			for (const id of attached) if (!works.has(id)) works.set(id, this.work(id));
			for (const work of works.values()) {
				const commands = this.store.currentWorkCommands(work.id);
				for (const command of commands) {
					if (command.delivery === "sending") this.store.setWorkCommandDelivery(command.id, "unknown", { error: "omo_disconnected" });
				}
				const latest = commands.at(-1);
				if (attached.has(work.id) || ["running", "waiting", "waiting_input", "unknown"].includes(work.status) ||
					(latest && ["sending", "accepted", "unknown"].includes(latest.delivery))) {
					// Bug 671: a work that waits for an answer still does: its questions are the gateway's, not the connection's. Marked cut off, it
					// lost the wait as soon as the operator answered, and the watcher asked it for its state before the answer reached it.
					if (work.status !== "waiting_input" || this.store.unresolvedWorkDecisions(work.id) === 0) this.sessionLost(work, "omo_disconnected");
					affected.push(work.id);
				}
			}
			// Bug 113: one decision refresh for the whole status change, not one per affected work.
			if (affected.length > 0) this.options.onDecisionsChanged?.();
			for (const workId of affected) this.options.onUpdate?.(this.work(workId));
			return;
		}
		const generation = this.generation;
		let listed: unknown;
		try {
			listed = await answered(this.omo.command("list_sessions", { include_workers: true }), "list_sessions", READ_TIMEOUT_MS);
		} catch (error) { this.fail(error); }
		if (!this.ready || generation !== this.generation) return;
		const works = this.unsettledWorks();
		for (const work of works) {
			try {
				for (const command of this.store.unsettledWorkCommands(work.id)) if (command.delivery === "sending") this.store.setWorkCommandDelivery(command.id, "unknown", { error: "gateway_restarted" });
			} catch (error) { this.fail(error); }
		}
		const settled = (work: WorkItem) => TERMINAL_WORK.has(work.status) && this.store.unsettledWorkCommands(work.id).length === 0;
		for (const work of works) {
			if (!this.ready || generation !== this.generation) return;
			try { if (!settled(work)) await this.recover(work.id, generation); }
			catch (error) { this.fail(error); }
		}
		if (!this.ready || generation !== this.generation) return;
		this.attached = true;
		// Bug 768: a work may have ended while nobody could hold its session. Only a session that is open now can go on by itself.
		const open = openSessions(listed);
		for (const work of this.allWorks()) {
			if (generation !== this.generation) return;
			if (open?.has(work.sessionPath) && this.unheldEnd(work) !== null) await this.recover(work.id, generation);
		}
		// A completed report may precede the final assistant reply. Enabled notifications must recover that tail even when command
		// delivery already reached its terminal state. Only this visits works that ended, so it waits until the others are back.
		if (this.options.replies?.settings().mode !== "all-replies") return;
		for (const work of this.allWorks()) {
			if (!this.ready || generation !== this.generation) return;
			if (!settled(work)) continue;
			try {
				const revision = this.options.replies.revision();
				await notificationHistory(work.sessionPath, (entry) => {
					if (!this.ready || generation !== this.generation ||
						this.store.getWork(work.id)?.sessionPath !== work.sessionPath) throw new Error("reply_history_discarded");
					this.options.replies?.observe({ sessionPath: work.sessionPath, conv: work.ownerConv, workId: work.id, title: work.title }, [entry], revision);
				});
			} catch (error) { this.fail(error); }
		}
	}

	/** Stops local delivery only. Retained OMO workers are not cancelled or closed by gateway shutdown. */
	stop(): void {
		if (this.stopped) return;
		this.stopped = true;
		this.generation++;
		for (const workId of [...this.bindings.keys()]) this.unbind(workId, "stopped");
		this.clearEvidence();
		this.pendingUi.clear();
	}

	/** The router's current reconcile closures and pending confirms, for the housekeeping reconcile-work collector. */
	reconcileItems(): ReconcileItem[] {
		return [...this.reconciled.values()].filter((item) => this.stillClosed(item) ||
			(item.kind === "confirm" && !["completed", "failed", "cancelled"].includes(this.store.getWork(item.workId)?.status ?? "completed")));
	}

	/** A closure stays listed until the work is reopened (a new instruct) or otherwise leaves that closed state. */
	private stillClosed(item: ReconcileItem): boolean {
		return item.kind === "close" && this.store.getWork(item.workId)?.statusReason === item.reason;
	}

	private clearEvidence(): void {
		this.refused.clear();
		this.admissionFailed.clear();
		this.lifecycle.clear();
		this.lastState.clear();
		for (const timer of this.stallTimers.values()) clearTimeout(timer);
		this.stallTimers.clear();
		for (const timer of this.rechecks.values()) clearTimeout(timer);
		this.rechecks.clear();
		this.stallKept.clear();
	}

	private refuse(workId: string, error: unknown): void {
		const typed = error instanceof OmoCommandError;
		const data = typed && record(error.errorData) ? error.errorData : null;
		const retryAfterMs = typeof data?.retry_after_ms === "number" ? data.retry_after_ms : null;
		this.refused.set(workId, { error: errorText(error), retryable: retryableRefusal(typed ? error.code : null, retryAfterMs), retryAfterMs: retryAfterMs ?? 0 });
	}

	/** When the session's last turn began, or it took the last command that the read does not show; 0 without either (ReconcileEvidence.activeSince). */
	private activeSince(workId: string, commands: readonly WorkCommand[], shown: ReadonlySet<string>): number {
		return Math.max(this.bindings.get(workId)?.turnAt ?? 0,
			...commands.flatMap(({ id, acceptedAt }) => acceptedAt === null || shown.has(id) ? [] : [Date.parse(acceptedAt)]));
	}

	/** Evidence for the classifier, exactly as the field comments of ReconcileEvidence define it. */
	private collect(workId: string, generation: number): ReconcileEvidence | null {
		const work = this.store.getWork(workId);
		if (!work) return null;
		const commands = this.store.currentWorkCommands(workId);
		// Bug 475: a merge notice (work 3680071a) or main's no-report instruct (work 567c0b80) asks for no report, so the command a work
		// answers is the one before it, as the work watcher judges. A report on a later such seq answers that command too, as the
		// store's `current` rule reads it.
		const latest = commands.filter((c) => !asksNoReport(c.payload)).at(-1);
		const reported = latest !== undefined && this.store.workReportsSince(workId, latest.seq).length > 0;
		const state = this.lastState.get(workId);
		const inSession = (id: string) => state ? state.matched.has(id) : null;
		const blocked = latest?.delivery === "pending" ? commands.filter((c) => c.seq < latest.seq && c.delivery === "unknown").at(-1) : undefined;
		const refused = this.refused.get(workId);
		return {
			status: work.status,
			latest: latest ? {
				id: latest.id, seq: latest.seq, kind: latest.kind, delivery: latest.delivery, error: latest.error, createdAt: latest.createdAt, acceptedAt: latest.acceptedAt,
				admissionFailed: this.admissionFailed.get(workId)?.has(latest.id) ?? false, inSession: inSession(latest.id), reported,
			} : null,
			blockedBy: blocked ? { id: blocked.id, seq: blocked.seq, delivery: blocked.delivery, inSession: inSession(blocked.id) } : null,
			omoReady: this.ready,
			evaluatedAfterDispatch: generation === this.generation,
			session: refused ? { kind: "refused", retryable: refused.retryable, error: refused.error }
				: state ? { kind: "readable", isStreaming: state.isStreaming, waiting: state.waiting, quiet: state.quiet, stateReadAt: state.stateReadAt } : { kind: "unread" },
			lifecycle: this.lifecycle.get(workId) ?? null,
			children: this.options.children?.(workId) ?? null,
			openDecisions: this.store.unresolvedWorkDecisions(workId),
			inFlight: this.flights.has(workId),
			answerStopped: this.store.standingAnswerStop(workId) !== null,
			held: this.store.standingHold(workId) !== null,
			activeSince: state ? this.activeSince(workId, commands, state.matched) : 0,
		};
	}

	/** T1. Never sends a command; a cancel that is not accepted gets one fresh read first. */
	private async reconcileAfterDispatch(workId: string, generation: number): Promise<void> {
		try {
			if (!this.ready || generation !== this.generation) return;
			const latest = this.store.latestWorkCommand(workId);
			const open = !["completed", "failed", "cancelled"].includes(this.store.getWork(workId)?.status ?? "completed");
			if (open && latest?.kind === "cancel" && latest.delivery !== "accepted") {
				try { await this.reconcile(workId); } catch (error) { if (generation === this.generation) this.refuse(workId, error); }
			}
			const evidence = this.collect(workId, generation);
			if (!evidence) return;
			const verdict = classify(evidence);
			if (stallCandidate(verdict, evidence) && this.providerRetries.at(workId) === null) await this.stallCheck(workId, generation, evidence, verdict);
			else this.applyVerdict(workId, evidence, verdict);
		} catch (error) { this.fail(error); }
	}

	/**
	 * Bug 335: a stalled work no evidence row decides. Before the stall time one timer re-runs the evaluation; after it the
	 * work session is read from its newest entry back until the record is known (bug 573) and decides
	 * (src/housekeeping/reconcile/stall.ts). A record not known within TAIL_READ_BYTES is unread: the work is kept, nothing is sent.
	 */
	private async stallCheck(workId: string, generation: number, evidence: ReconcileEvidence, verdict: ReconcileVerdict): Promise<void> {
		// Bug 931: the watcher knows whether something explains the stop. It asks again itself (stopOver) when the time of a stop is over.
		const rule = this.options.stopRule?.(workId) ?? null;
		const stallMs = rule?.stallMs ?? this.options.stallMs ?? STALL_MS;
		const later = stallDueAt(this.storeActivity(workId), this.options.stallMs ?? STALL_MS);
		if (Date.now() < (rule?.closeAt ?? later)) {
			if (Date.now() < later) this.armStall(workId, later);
			this.applyVerdict(workId, evidence, verdict);
			return;
		}
		let record: SessionRecord | null = null;
		let readError: string | null = null;
		try {
			const binding = await this.ensure(this.work(workId));
			const reader = sessionRecordReader(workId);
			const stop = await this.walk(() => this.current(workId, binding), (turn) => readBackward<Entry>(this.omo, binding.sessionId, (page) => reader.page(page), turn));
			if (stop === "limit") readError = "session_read_limit";
			else if (stop) record = reader.record();
		} catch (error) { readError = errorText(error); }
		if (!this.ready || generation !== this.generation) return;
		// The read takes time: decide from the evidence as it is now, and only while it is still a stall candidate.
		const fresh = this.collect(workId, generation);
		if (!fresh) return;
		const base = classify(fresh);
		if (!stallCandidate(base, fresh)) return this.applyVerdict(workId, fresh, base);
		const result = classifyStall(fresh, record, this.storeActivity(workId), Date.now(), stallMs);
		if (result.recheckAt !== null) this.armStall(workId, result.recheckAt);
		if (result.verdict.kind === "keep") this.auditStallKeep(workId, fresh, result.verdict.why, record, readError);
		this.applyVerdict(workId, fresh, result.verdict);
	}

	/** The latest activity the store knows: the latest command's acceptance (or creation) and the work's latest own report. */
	private storeActivity(workId: string): string {
		const latest = this.store.latestWorkCommand(workId);
		const times = [latest?.acceptedAt ?? latest?.createdAt ?? this.work(workId).createdAt, this.store.latestWorkReport(workId)?.receivedAt ?? ""].filter(Boolean);
		return new Date(Math.max(...times.map((time) => Date.parse(time)))).toISOString();
	}

	private armStall(workId: string, at: number): void {
		const previous = this.stallTimers.get(workId);
		if (previous) clearTimeout(previous);
		const timer = setTimeout(() => {
			this.stallTimers.delete(workId);
			this.stopOver(workId);
		}, Math.max(0, at - Date.now()));
		timer.unref?.();
		this.stallTimers.set(workId, timer);
	}

	/** The time of a stalled work is over: its state is read again, and the evidence decides (stallCheck). */
	stopOver(workId: string): void {
		if (!this.ready) return;
		void this.reconcile(workId).then(() => this.schedule(workId), (error: unknown) => {
			this.refuse(workId, error);
			this.schedule(workId);
		});
	}

	/** A stalled work past the stall time that is kept: one audit line per work, reason and command. */
	private auditStallKeep(workId: string, evidence: ReconcileEvidence, why: string, session: SessionRecord | null, error: string | null): void {
		const latest = evidence.latest!;
		const key = `${why}:${latest.id}`;
		if (this.stallKept.get(workId) === key) return;
		this.stallKept.set(workId, key);
		this.audit({ id: `reconcile:stall_keep:${latest.id}`, target: workId, verdict: "keep", method: null, ok: true, ...(error === null ? {} : { error }),
			evidence: { why, commandId: latest.id, commandSeq: latest.seq, children: evidence.children, session: evidence.session,
				storeActivityAt: this.storeActivity(workId), record: session } });
	}

	private applyVerdict(workId: string, evidence: ReconcileEvidence, verdict: ReconcileVerdict): void {
		const latest = evidence.latest;
		if (verdict.kind === "keep" || !latest) {
			const held = this.reconciled.get(workId);
			if (held && !this.stillClosed(held)) {
				this.reconciled.delete(workId);
				this.options.onReconciled?.();
			}
			return;
		}
		const id = reconcileWorkId({ reason: verdict.reason, commandId: latest.id });
		const item = (status: ReconcileItem["status"]): ReconcileItem => ({ workId, title: this.work(workId).title, kind: verdict.kind, reason: verdict.reason,
			status, commandId: latest.id, commandSeq: latest.seq, evidence: verdict.evidence, at: new Date().toISOString() });
		if (verdict.kind === "close") {
			// Nobody else tells main that a work it still waits for is closed for standing still; notify() below wakes main with this alert.
			const closed = this.store.closeByReconcile(workId, latest.seq, verdict.status, verdict.reason, verdict.evidence,
				verdict.reason === "reconcile_stalled" ? say(RECONCILE_STALLED_ALERT) : undefined);
			this.audit({ id, target: workId, verdict: "act", evidence: verdict.evidence, method: "state", ok: closed !== null, ...(closed ? {} : { error: "close_refused" }) });
			if (!closed) return;
			this.reconciled.set(workId, item(closed.status));
			this.notify(workId);
			this.options.onReconciled?.();
			return;
		}
		const summary = RECONCILE_CONFIRM_SUMMARIES[verdict.reason] ? say(RECONCILE_CONFIRM_SUMMARIES[verdict.reason]!) : verdict.reason;
		this.reconciled.set(workId, item(evidence.status));
		this.alertMain(workId, id, latest.seq, summary, verdict.evidence, { source: "watcher", reconcile: true, requiresUserAction: true });
		this.options.onReconciled?.();
	}

	/** One alert per `id`: main is woken and the audit log gets its line only the first time. */
	private alertMain(workId: string, id: string, commandSeq: number, summary: string, evidence: Record<string, unknown>, marks: Record<string, unknown>): void {
		if (!this.store.recordWatchAlert(workId, { sourceKey: id, commandSeq, summary, details: { ...evidence, ...marks } })) return;
		this.audit({ id, target: workId, verdict: "confirm", evidence, method: null, ok: true });
		this.options.onUpdate?.(this.work(workId));
	}

	private audit(line: Pick<AuditLine, "id" | "target" | "verdict" | "evidence" | "method" | "ok" | "error">): void {
		try {
			this.options.audit?.append({ at: new Date().toISOString(), trigger: "work_event", actor: "reconcile", collector: "reconcile-work", ...line });
		} catch (error) { this.fail(error); }
	}
}
