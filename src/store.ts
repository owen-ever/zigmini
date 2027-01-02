import { Database } from "bun:sqlite";
import { AttachmentStore } from "./attachments/store.ts";
import { AgentToolPermissionError, AgentToolPermissionStore, permissionOutcome, type AgentToolGrantAnswer, type AgentToolRequestInput, type AgentToolRequestRecord, type AnswerResult, type GrantEditInput, type GrantEditResult, type OwnerPrincipal } from "./agent/tool-permissions.ts";
import type { AgentToolMigrationCard } from "./agent/tool-permissions.ts";
import type { LegacyScopeItem } from "./agent/definition.ts";
import { OWNER_GRANT_TOOLS } from "./agent/tool-catalog.ts";
import { say, type Text } from "./server-text.ts";
import { OMO_CHECK_BASELINE, omoCheckActionable, omoCheckDaytime } from "./omo-check-policy.ts";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { ConversationInfo, DecisionAnswerRequest, NotificationMode, ReplyNotification } from "./protocol.ts";
import type { NativeTurnStats } from "./turn-stats.ts";
import type { PromptCache } from "./cache-warm.ts";
import { SecurityRuntimeError, securityDecision, type AllowedValue, type HeldState, type SecurityApprover, type MessageSecurityHoldRecord as SecurityHoldRecord, type SecurityIntent, type SecurityReceipt, type ArtifactSecurityHold, type ArtifactReviewReceipt, type ArtifactReleaseReceipt, type ArtifactReadBinding, type ArtifactReviewSummary } from "./security-allow.ts";
import { CollaborationStoreError, collaborationDigest, agentRequestTerminal, agentRequestRetryable, AGENT_REQUEST_FINAL_SQL, AGENT_REQUEST_OPEN_SQL, COLLABORATION_DEFINITE_REFUSALS, collaborationNever, collaborationStageDecision, type CollaborationBinding, type AgentCancelReceipt, type CollaborationGate, type CollaborationTarget, type AgentRequestInput, type AgentRequest, type AgentActivation, type AgentReceipt, type AgentDelivery, type AgentResultInput, type AgentResult, type AgentArtifact, type AgentArtifactStage, type AgentStageInput, type ArtifactGrant, type CollaborationPermissionOutcome, type CollaborationIntent } from "./agent/collaboration-types.ts";
import { findPrivate, normalizeTerm, PUBLIC_ACCOUNT } from "./security/terms.ts";
import { heldCardInstructions, heldCardQuestion, type GuardAllow, type HeldCard } from "./security/git-guard.ts";
import { E_REF, EVENT_REF } from "./event-ref.ts";
import { testCrashPoint } from "./test-crash.ts";
import { asksNoReport, isGatewayNotice } from "./merge/notice.ts";
import { answersOnly, byUser, type UserNote, type UserNoteKind } from "./work-user.ts";
import { brokenCardRef, brokenCardSource, WORK_BROKEN_ANSWER_INSTRUCTIONS, WORK_BROKEN_SOURCE } from "./work-broken-card.ts";
import type { ProposalState, ScheduleProposal, StoredProposal } from "./schedule/proposals.ts";
import { validateRule } from "./schedule/run-time.ts";
import { SCHEDULE_LIMIT, ScheduledRunStoreError, type ClaimResult, type OccurrenceClaim, type OccurrenceKey, type OccurrenceOutcome, type OccurrenceRecord, type ScheduledOccurrence, type ScheduledRun, type ScheduledRunInput, type ScheduledRunPatch } from "./schedule/run-types.ts";

export interface SecurityBaselineTerm {
	readonly id: string;
	readonly value: string;
	readonly addedAt: string;
}

const UNTITLED_QUESTION: Text = { en: "Untitled question", ko: "제목 없는 질문" };

export class SecurityBaselineError extends Error {
	constructor(
		readonly code: "term_invalid" | "term_duplicate" | "baseline_conflict" | "scopes_invalid" | "allowlist_not_found",
		readonly reason?: "empty" | "too_short" | "loopback",
		readonly revision?: number,
	) { super(code); }
}

export interface StoredEvent {
	seq: number;
	conv: string;
	type: string;
	data: unknown;
	ts: string;
}

export type MainInputSource =
	| { origin: "user"; input_ref: { message_seq: number } }
	| { origin: "work_update"; input_ref: { update_ids: string[]; notification_id: string } }
	| { readonly origin: "agent_collaboration"; readonly input_ref: {
		readonly request_id: string; readonly activation_id: string; readonly direction: AgentActivation["direction"]; readonly message_seq: number } }
	| { readonly origin: "agent_tool_permission"; readonly input_ref: CollaborationPermissionOutcome & { readonly activation_id: string } }
	| { readonly origin: "collaboration_artifact_read"; readonly input_ref: {
		readonly holdId: string; readonly readOperationId: string; readonly continuationId: string; readonly reviewedScopeDigest: string } }
	/** Todo 23: an owner-answered stage's continuation; activation_id names the execution it continues, null for an owner turn's stage. */
	| { readonly origin: "collaboration_stage"; readonly input_ref: { readonly transferId: string; readonly continuationId: string; readonly activation_id: string | null } };

/** Preserve the discriminant when projecting a persisted input to a turn source. */
export function mainInputSource(input: MainInputSource): MainInputSource {
	switch (input.origin) {
		case "user": return { origin: input.origin, input_ref: input.input_ref };
		case "work_update": return { origin: input.origin, input_ref: input.input_ref };
		case "agent_collaboration": return { origin: input.origin, input_ref: input.input_ref };
		case "agent_tool_permission": return { origin: input.origin, input_ref: input.input_ref };
		case "collaboration_artifact_read": return { origin: input.origin, input_ref: input.input_ref };
		case "collaboration_stage": return { origin: input.origin, input_ref: input.input_ref };
		default: return collaborationNever(input);
	}
}

/** Todo 23: the stage states whose outcome is final and continues the source (an invalidated stage has no asking input left to continue). */
const STAGE_OUTCOMES: ReadonlySet<AgentArtifactStage["state"]> = new Set(["staged", "denied", "cancelled", "unknown"]);

export type MainInput = MainInputSource & {
	session_path: string;
	handoff: string | null;
	/** The exact model-bound dispatch; commands retain their native syntax instead. */
	input_id?: string;
	wire_message?: string;
	native_identity?: boolean;
	readonly authored_binding?: CollaborationBinding;
	/** Work 5417268e: the notes about what the user did in works' own conversations that this input tells main (src/work-user.ts). */
	readonly user_notes?: readonly number[];
};

export interface MainTurn {
	seq: number;
	source: MainInputSource;
	inputs: StoredEvent[];
	reportEventSeq: number | null;
}

/** Where the gateway's copy of a main session's history stands. */
export interface LedgerState {
	conv: string;
	sessionPath: string;
	durableId: string;
	/** The `since` cursor: the last entry id a read returned, in append order. Null for an empty session. */
	lastEntryId: string | null;
	lastOrd: number;
	leafId: string | null;
}

/** The parts of one native session entry the gateway reconciles against; tool output and media are not kept. */
export interface LedgerEntryInput {
	entryId: string;
	parentId: string | null;
	type: string;
	ts: string | null;
	role: string | null;
	stopReason: string | null;
	customType: string | null;
	clientInputId: string | null;
	notificationId: string | null;
	text: string | null;
	/** JSON of a `zgw.*` custom entry's data. */
	data: string | null;
}

export interface LedgerEntry extends Omit<LedgerEntryInput, "data"> {
	sessionPath: string;
	ord: number;
	data: unknown;
	appliedAt: string | null;
}

interface LedgerRow {
	session_path: string;
	entry_id: string;
	ord: number;
	parent_id: string | null;
	type: string;
	ts: string | null;
	role: string | null;
	stop_reason: string | null;
	custom_type: string | null;
	client_input_id: string | null;
	notification_id: string | null;
	text: string | null;
	data: string | null;
	applied_at: string | null;
}

function ledgerEntry(row: LedgerRow): LedgerEntry {
	return {
		sessionPath: row.session_path, entryId: row.entry_id, ord: row.ord, parentId: row.parent_id, type: row.type, ts: row.ts,
		role: row.role, stopReason: row.stop_reason, customType: row.custom_type, clientInputId: row.client_input_id,
		notificationId: row.notification_id, text: row.text, data: row.data === null ? null : JSON.parse(row.data) as unknown,
		appliedAt: row.applied_at,
	};
}

export interface Memo {
	text: string;
	width: number | null;
	height: number | null;
	images: string[];
	updatedAt: string | null;
}

export type MemoPatch = {
	readonly text?: string;
	readonly width?: number;
	readonly height?: number;
	readonly images?: string[];
};

function decodeMemoImages(serialized: string): string[] {
	const value: unknown = JSON.parse(serialized);
	if (!Array.isArray(value)) throw new TypeError("memo images must be an array");
	const images: string[] = [];
	for (const item of value) {
		if (typeof item !== "string") throw new TypeError("memo image reference must be a string");
		images.push(item);
	}
	return images;
}

export type DeviceStatus = "pending" | "approved" | "denied";

export interface DeviceRecord {
	id: string;
	name: string;
	secretHash: string;
	code: string;
	status: DeviceStatus;
	createdAt: string;
	lastSeen: string | null;
	/** Set only for devices enrolled with a QR token (plan Todo 14); devices paired with a 4-digit code have null. */
	model: string | null;
	/** Enrolled on the encrypted port; its credential counts only there. */
	encrypted: boolean;
	/** The earlier registration of the same phone, kept until the phone uses this one. */
	replaces: string | null;
}

export type EnrollRefusal = "unknown" | "used" | "expired";

interface DeviceRow {
	id: string;
	name: string;
	secret_hash: string;
	code: string;
	status: DeviceStatus;
	created_at: string;
	last_seen: string | null;
	model: string | null;
	encrypted: number;
	replaces: string | null;
}

function toDevice(r: DeviceRow): DeviceRecord {
	return { id: r.id, name: r.name, secretHash: r.secret_hash, code: r.code, status: r.status, createdAt: r.created_at, lastSeen: r.last_seen, model: r.model, encrypted: r.encrypted === 1, replaces: r.replaces };
}

export type WorkStatus = "submitted" | "running" | "waiting" | "waiting_input" | "completed" | "failed" | "cancelled" | "unknown";
export type WorkCommandKind = "start" | "instruct" | "cancel";
export type WorkDelivery = "pending" | "sending" | "accepted" | "rejected" | "unknown" | "superseded";
export type WorkUpdateKind = "progress" | "waiting" | "question" | "completed" | "failed" | "cancelled" | "observation";

export interface WorkItem {
	readonly id: string;
	readonly ownerConv: string;
	readonly title: string;
	readonly goal: string;
	readonly cwd: string;
	readonly sessionPath: string;
	readonly status: WorkStatus;
	readonly statusReason: string | null;
	readonly latestCommandSeq: number;
	readonly omoCursor: string | null;
	readonly createdAt: string;
	readonly updatedAt: string;
	/** Bug 369: main's thinking level when the work was created; its session starts there. Null for works without a main. */
	readonly thinkingLevel: string | null;
}

/** Why a work's model changed: the engine's own reason for the switch, or the work's first model. */
export type WorkModelReason = "start" | "fallback" | "fallback_revert" | "changed";

/**
 * Improvement 349: one model a work ran on, as the engine applied it (its session state), from [at] until the next row.
 * Works created before this record have no rows; nothing is guessed for them.
 */
export interface WorkModel {
	readonly provider: string;
	readonly modelId: string;
	readonly thinkingLevel: string | null;
	readonly reason: WorkModelReason | null;
	readonly at: string;
}

export interface WorkCommand {
	readonly id: string;
	readonly workId: string;
	readonly seq: number;
	readonly requestKey: string;
	readonly kind: WorkCommandKind;
	readonly payload: unknown;
	readonly delivery: WorkDelivery;
	readonly disposition: string | null;
	readonly sourceSessionPath: string;
	readonly createdAt: string;
	readonly acceptedAt: string | null;
	readonly error: string | null;
}

export interface WorkUpdate {
	readonly id: string;
	readonly workId: string;
	readonly sourceKey: string;
	readonly kind: WorkUpdateKind;
	readonly commandSeq: number | null;
	readonly summary: string;
	readonly details: unknown;
	readonly receivedAt: string;
	readonly notifiedSessionPath: string | null;
	readonly reportedEventSeq: number | null;
}

export interface WorkCommandRequest {
	readonly requestKey: string;
	readonly sourceSessionPath: string;
	readonly payload: unknown;
}

export interface WorkStartRequest extends WorkCommandRequest {
	readonly ownerConv: string;
	readonly title: string;
	readonly goal: string;
	readonly cwd: string;
	readonly sessionPath: string;
	readonly thinkingLevel?: string | null;
}

export type WorkReport = Pick<WorkUpdate, "sourceKey" | "kind" | "commandSeq" | "summary" | "details">;

export class WorkStoreError extends Error {
	constructor(readonly code: "work_not_found" | "command_not_found" | "request_key_conflict" | "report_conflict" | "invalid_report_command" | "invalid_delivery_transition" | "invalid_publish" | "publish_conflict" | "unresolved_work_commands" | "required_decisions_pending" | "question_without_decision" | "invalid_replacement_details" | "work_already_finished" | "work_still_running", readonly ids: readonly string[] = []) {
		super(code);
	}
}

const workColumns = `id, owner_conv AS ownerConv, title, goal, cwd, session_path AS sessionPath,
	status, status_reason AS statusReason, latest_command_seq AS latestCommandSeq, omo_cursor AS omoCursor,
	created_at AS createdAt, updated_at AS updatedAt, thinking_level AS thinkingLevel`;
const unfinishedWork = "status NOT IN ('completed','failed','cancelled')";
const workModelColumns = "provider, model_id AS modelId, thinking_level AS thinkingLevel, reason, at";
const commandColumns = `id, work_id AS workId, seq, request_key AS requestKey, kind, payload, delivery,
	disposition, source_session_path AS sourceSessionPath, created_at AS createdAt, accepted_at AS acceptedAt, error`;
type StoredWorkCommand = Omit<WorkCommand, "payload"> & { payload: string };
type StoredWorkUpdate = Omit<WorkUpdate, "details"> & { details: string };
const updateColumns = `id, work_id AS workId, source_key AS sourceKey, kind, command_seq AS commandSeq,
	summary, details, received_at AS receivedAt, notified_session_path AS notifiedSessionPath, reported_event_seq AS reportedEventSeq`;

function toWorkCommand(row: Omit<WorkCommand, "payload"> & { payload: string }): WorkCommand {
	return { ...row, payload: JSON.parse(row.payload) };
}

function toWorkUpdate(row: Omit<WorkUpdate, "details"> & { details: string }): WorkUpdate {
	return { ...row, details: JSON.parse(row.details) };
}

function terminalWork(status: WorkStatus): boolean {
	return status === "completed" || status === "failed" || status === "cancelled";
}

const scheduledRunColumns = `id, name, rule, content_kind AS contentKind, content, content_digest AS contentDigest, cwd,
	script_timeout_s AS scriptTimeoutS, work_limit_min AS workLimitMin, enabled, created_by AS createdBy,
	created_at AS createdAt, updated_at AS updatedAt, revision`;
// Bare names: none of them is also a work_items column, so the same list works in the join with work_items.
const occurrenceColumns = `schedule_id AS scheduleId, due_at AS dueAt, source, state, reason, detail, work_id AS workId,
	owner_slot AS ownerSlot, script_timeout_s AS scriptTimeoutS, work_limit_min AS workLimitMin, recorded_at AS recordedAt,
	started_at AS startedAt, finished_at AS finishedAt, work_cancel_sent_at AS workCancelSentAt`;
type ScheduledRunRow = Omit<ScheduledRun, "rule" | "enabled"> & { readonly rule: string; readonly enabled: number };
type OccurrenceRow = Omit<ScheduledOccurrence, "detail"> & { readonly detail: string | null };
/** An occurrence with the status of its work (null without a work), for the open/settled judgment. */
type OccurrenceWorkRow = OccurrenceRow & { readonly workStatus: WorkStatus | null };

function toScheduledRun(row: ScheduledRunRow): ScheduledRun {
	return { ...row, rule: JSON.parse(row.rule), enabled: row.enabled === 1 };
}

function toOccurrence({ detail, ...row }: OccurrenceRow): ScheduledOccurrence {
	return { ...row, detail: detail === null ? null : JSON.parse(detail) };
}

/**
 * Improvement 477: an occurrence still holds its schedule while its script runs or its work is unfinished. It then blocks
 * the next occurrence (overlap) and outlives a deleted schedule, so the work time limit keeps applying to it.
 */
function occurrenceOpen(row: OccurrenceWorkRow): boolean {
	switch (row.state) {
		case "running": return true;
		case "started": return row.workStatus !== null && !terminalWork(row.workStatus);
		case "missed": case "skipped_overlap": case "skipped_empty": case "failed": return false;
	}
}

export type DecisionMethod = "select" | "confirm" | "input" | "editor" | "question" | "unknown";
export type DecisionBinding = "live" | "expired" | "closed" | "unknown";
export type DecisionStatus = "pending" | "submitted" | "delivered" | "needs_review" | "closed";
export type DecisionRoute = "live_response" | "follow_up_command" | "collaboration_stage";

export interface Decision {
	readonly id: string;
	readonly revision: number;
	readonly ownerConv: string;
	readonly scope: string;
	readonly workId: string | null;
	readonly sourceSessionPath: string | null;
	readonly sourceRequestId: string;
	readonly sourceCommandSeq: number | null;
	readonly legacyActionId: string | null;
	readonly method: DecisionMethod;
	readonly permission: boolean;
	readonly required: boolean;
	readonly payload: unknown;
	readonly bindingState: DecisionBinding;
	readonly deadlineAt: number | null;
	readonly status: DecisionStatus;
	readonly submissionId: string | null;
	readonly submissionRevision: number | null;
	readonly submissionMode: "answer" | "resume" | null;
	readonly answer: unknown;
	readonly commandId: string | null;
	readonly answerRoute: DecisionRoute | null;
	readonly supersededBy: string | null;
	readonly reason: string | null;
	readonly createdAt: string;
	readonly updatedAt: string;
}

export interface DecisionRequest {
	readonly ownerConv: string;
	readonly scope: string;
	readonly workId?: string | null;
	readonly sourceSessionPath: string | null;
	readonly sourceRequestId: string;
	readonly sourceCommandSeq?: number | null;
	readonly legacyActionId?: string | null;
	readonly method: Exclude<DecisionMethod, "unknown">;
	readonly permission?: boolean;
	readonly required?: boolean;
	readonly payload: unknown;
	readonly bindingState: DecisionBinding;
	readonly deadlineAt?: number | null;
	/** Why a card is stored without a live wait (`closed`): `report_only` unless main released it. */
	readonly reason?: "main_released";
}

export interface DecisionSubmission {
	readonly expectedRevision: number;
	readonly submissionId: string;
	readonly mode: "answer" | "resume";
	readonly response: unknown;
	/** Positive pending-request observation by the caller, not a persisted live flag alone. */
	readonly liveBinding?: { readonly sourceSessionPath: string; readonly sourceRequestId: string };
}

export interface DecisionCounters {
	readonly pending: number;
	readonly submitted: number;
	readonly needsReview: number;
	readonly unresolved: number;
	readonly required: number;
}

export interface DecisionPage {
	readonly decisions: readonly Decision[];
	readonly nextCursor: string | null;
	readonly counters: DecisionCounters;
}

/** Operation history lives in the existing event log; recheck never overwrites answer intent. */
export interface DecisionOperation {
	readonly decisionId: string;
	readonly request: DecisionAnswerRequest;
	readonly targetScope: string;
	readonly commandId: string | null;
	readonly mainInputSeq: number | null;
}

export type DecisionOperationEvent = StoredEvent & { data: DecisionOperation };

export interface DecisionClaim {
	readonly decision: Decision;
	readonly operation: DecisionOperationEvent | null;
	readonly fresh: boolean;
}

/**
 * A required question (no idle deadline) that its owner's turn, main's or a work's, is blocked on. Input queued behind
 * that turn (main chat, or a work instruction sent as a steer) cannot reach the owner before the answer, so it does not
 * change the question's context, and a recheck must not be queued there either. Bug 236: a queued work instruction ends
 * the wait instead (releasedWorkQuestion).
 */
export function blockedQuestion(decision: Pick<Decision, "method" | "permission" | "bindingState" | "deadlineAt">): boolean {
	return decision.method === "question" && !decision.permission &&
		decision.bindingState === "live" && decision.deadlineAt === null;
}

/**
 * Bug 236 (operator decision 2026-11-05): a work's required question whose native wait the gateway ended because a newer
 * instruction was queued behind it. The question stays open in the inbox, takes its answer as a follow-up command, and a
 * newer instruction does not change its context: the step that depends on the answer still waits for it.
 */
export const INSTRUCTION_RELEASED = "instruction_released";

/**
 * Bug 401: a work's extension dialog card (the git guard card is a ctx.ui.select) answered live. Its answer went to the
 * waiting tool call, so after a recheck the work can only report that the dialog consumed it (details.answer_consumed).
 */
function consumableDialog(decision: Pick<Decision, "workId" | "method" | "permission" | "answerRoute">): boolean {
	return decision.workId !== null && decision.method === "select" && !decision.permission && decision.answerRoute === "live_response";
}

/**
 * Bug 591: a git guard card (main's or a work's). It belongs to the git tool call that waits on it, not to the conversation:
 * only that call's live dialog takes its choice. The hub marks it from the guard's title line (gitGuard); a work card stored
 * before that mark is known by the guard's tool call id, the same identity bug 419 closes guard cards by.
 */
export function gitGuardCard(decision: Pick<Decision, "method" | "permission" | "payload">): boolean {
	return decision.method === "select" && !decision.permission && object(decision.payload) &&
		(decision.payload.gitGuard === true || typeof decision.payload.toolCallId === "string");
}

/** Bug 812: a card the git guard itself raised. gitGuardCard also takes a card from before the guard's mark, which only looks like one. */
export function markedGuardCard(decision: Pick<Decision, "method" | "permission" | "payload">): boolean {
	return gitGuardCard(decision) && object(decision.payload) && decision.payload.gitGuard === true;
}

/** Improvement 822: main's git guard card as the gateway keeps it: what its guard said about it, and the values it offers to allow. */
export interface HeldGuard extends HeldCard { readonly allow: GuardAllow | null }

/** What the gateway keeps of main's git guard card; null for a work's card and every other decision. */
export function heldGuard(decision: Pick<Decision, "workId" | "method" | "permission" | "payload">): HeldGuard | null {
	return decision.workId === null && markedGuardCard(decision) && object(decision.payload) && object(decision.payload.guard)
		? decision.payload.guard as unknown as HeldGuard : null;
}

/** The question a follow-up command to the owner's session names; main's git guard card goes without the found text. */
function commandQuestion(decision: Decision): unknown {
	const held = heldGuard(decision);
	return held && object(decision.payload) ? heldCardQuestion(decision.payload.title, held) : decision.payload;
}

/**
 * Bug 739: a card of main that no session waits on any more. Its answer goes to main as a new message, so main's current session
 * takes it, whichever session asked. A permission belongs to a tool call of the session that asked, and so does a git guard card
 * the gateway does not keep itself (heldGuard).
 */
export function releasedMainCard(decision: Pick<Decision, "workId" | "method" | "permission" | "payload" | "bindingState">): boolean {
	return decision.workId === null && !decision.permission && (!gitGuardCard(decision) || heldGuard(decision) !== null) &&
		(decision.bindingState === "expired" || decision.bindingState === "closed");
}

/** Bug 847: an open card of a work: the engine's request behind it, whether a person answered it, and when it last changed (ms). */
export interface OpenWorkCard {
	readonly binding: DecisionBinding;
	readonly status: "pending" | "needs_review";
	readonly reason: string | null;
	readonly answered: boolean;
	readonly changedAt: number;
	/** The newest command of the work when it asked. */
	readonly commandSeq: number | null;
}

/**
 * Bug 931: why a work stands still, as main said it: it waits for main's next instruction (`wait`), or another work took over the rest of
 * it (`handover`). `seq` is the newest command of the work then. `restedAt`: a waiting work came to rest after it was told to wait.
 */
export interface WorkHold {
	readonly kind: "wait" | "handover";
	readonly toWork: string | null;
	readonly seq: number;
	readonly at: string;
	readonly restedAt: string | null;
}

/** Bug 591: the card's recheck asked its owner for a replacement and the gateway refused the owner's report. */
export const REPLACEMENT_REJECTED = "replacement_rejected";

export function releasedWorkQuestion(decision: Pick<Decision, "workId" | "method" | "permission" | "bindingState" | "reason">): boolean {
	return decision.workId !== null && decision.method === "question" && !decision.permission &&
		decision.bindingState === "closed" && decision.reason === INSTRUCTION_RELEASED;
}

/** blockedQuestion owned by main. */
export function blockedMainQuestion(decision: Pick<Decision, "workId" | "method" | "permission" | "bindingState" | "deadlineAt">): boolean {
	return decision.workId === null && blockedQuestion(decision);
}

/**
 * A work command the gateway sends on its own, not a main or user command: the watcher's status request and a gateway
 * notice (src/merge/notice.ts). It does not make an earlier report stale (bug 75), and it does not change an open card's context (bug 508).
 * Work 5417268e: nor does a message that an ended work only answers.
 */
export function workNotice(payload: unknown): boolean {
	return (object(payload) && payload.watcher === "status_request") || isGatewayNotice(payload) || answersOnly(payload);
}

/**
 * Bug 767: a report that finished its instruction and not the work. It is stored as `waiting` with this mark in its details, so the store
 * format and every reader of a wait stay as they are.
 */
export function instructionDone({ kind, details }: Pick<WorkUpdate, "kind" | "details">): boolean {
	return kind === "waiting" && object(details) && details.instruction_done === true;
}

/**
 * The user deleted an item from the confirmation inbox. `hide`: it was already answered or its work has ended, so only
 * the inbox stops listing it. `cancel`: the asker still waits, so it is told the question was cancelled without an answer.
 */
export interface DecisionDismissal {
	readonly decision: Decision;
	readonly mode: "hide" | "cancel";
	readonly commandId: string | null;
	readonly mainInputSeq: number | null;
}

export class DecisionStoreError extends Error {
	constructor(readonly code: "security_endpoint_required" | "decision_not_found" | "decision_conflict" | "submission_conflict" | "source_conflict" | "invalid_decision" | "invalid_decision_answer" | "invalid_decision_cursor" | "invalid_decision_transition" | "tool_grant_response_required" | "tool_grant_principal_required" | "schedule_principal_required", readonly decision: Decision | null = null,
		/** Bug 743: the refusal rests on session history that may still be read, so the same report can be accepted later. */
		readonly awaitsHistory = false) {
		super(code);
	}
}

type DecisionRow = Omit<Decision, "permission" | "required" | "payload" | "answer"> & { permission: number; required: number; payload: string; answer: string | null };
type ProposalRow = { decisionId: string; payload: string; digest: string; state: ProposalState; reason: string | null; scheduleId: string | null; createdAt: string; updatedAt: string };
const proposalColumns = (table = "scheduled_run_proposals") => [["decision_id", "decisionId"], ["payload", "payload"], ["digest", "digest"], ["state", "state"], ["reason", "reason"],
	["schedule_id", "scheduleId"], ["created_at", "createdAt"], ["updated_at", "updatedAt"]].map(([column, name]) => `${table}.${column} AS ${name}`).join(", ");
function toStoredProposal(row: ProposalRow): StoredProposal {
	return { decisionId: row.decisionId, proposal: JSON.parse(row.payload), digest: row.digest, state: row.state, reason: row.reason,
		scheduleId: row.scheduleId, createdAt: row.createdAt, updatedAt: row.updatedAt };
}
const decisionColumns = `id, revision, owner_conv AS ownerConv, scope, work_id AS workId,
	source_session_path AS sourceSessionPath, source_request_id AS sourceRequestId, source_command_seq AS sourceCommandSeq,
	legacy_action_id AS legacyActionId, method, permission, required, payload, binding_state AS bindingState,
	deadline_at AS deadlineAt, status, submission_id AS submissionId, submission_revision AS submissionRevision,
	submission_mode AS submissionMode, answer, command_id AS commandId, answer_route AS answerRoute,
	superseded_by AS supersededBy, reason, created_at AS createdAt, updated_at AS updatedAt`;
const unresolvedDecisions = "status IN ('pending','submitted','needs_review')";
/** A collaboration file read (events row `r`) that has not reported that it stopped. */
const unsettledRead = `r.type='agent.collaboration.reader' AND NOT EXISTS (SELECT 1 FROM events WHERE type='agent.collaboration.reader.settled' AND ${EVENT_REF}=json_extract(r.data,'$.readId'))`;
/** Messages an agent history search reads before it lets the gateway answer other requests. */
const HISTORY_SEARCH_PAGE = 200;
/**
 * A question whose wait ended in the work's session by timeout, with no user answer submitted. It stays answerable
 * (resume) while the work runs, but the work has gone on without it, so it does not hold back the work's completion.
 * Bug 846: neither does one held for review, after a new instruction or a recheck that brought nothing. A recheck on its way does.
 */
const expiredUnansweredQuestion = "(status IN ('pending','needs_review') AND submission_id IS NULL AND permission = 0 AND binding_state = 'expired')";
/** Bug 847: a card the work waits on: its wait is live, its answer is not confirmed (bug 427), or it holds back the work's completion. */
const awaitedDecision = `(status IN ('pending','needs_review') AND (binding_state = 'live' OR submission_id IS NOT NULL OR (required = 1 AND NOT ${expiredUnansweredQuestion})))`;

function toDecision(row: DecisionRow): Decision {
	return { ...row, permission: row.permission === 1, required: row.required === 1,
		payload: JSON.parse(row.payload), answer: row.answer === null ? null : JSON.parse(row.answer) };
}

function object(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Bug 85: a reported replacement question may omit question ids (the native tool always sets them). Every answer and
 * every client selection is keyed by id, so a missing, empty or repeated id gets the first free `q<n>` by position.
 */
export function withQuestionIds(payload: Record<string, unknown>): Record<string, unknown> {
	if (!Array.isArray(payload.questions)) return payload;
	const used = new Set<string>();
	const ids = payload.questions.map((q: unknown) => {
		const id = object(q) && typeof q.id === "string" && q.id !== "" && !used.has(q.id) ? q.id : null;
		if (id !== null) used.add(id);
		return id;
	});
	const questions = payload.questions.map((q: unknown, i: number) => {
		if (!object(q) || ids[i] !== null) return q;
		let n = i + 1;
		while (used.has(`q${n}`)) n++;
		used.add(`q${n}`);
		return { ...q, id: `q${n}` };
	});
	return { ...payload, questions };
}

/**
 * A reported replacement question is stored and shown in the shape of an ask_user_question card (title, detail,
 * options, question ids); a payload with only `questions` showed no choices on clients that need that shape.
 */
export function replacementQuestionPayload(payload: Record<string, unknown>): Record<string, unknown> {
	const withIds = withQuestionIds(payload);
	const questions = Array.isArray(withIds.questions) ? withIds.questions.filter(object) : [];
	const title = typeof withIds.title === "string" && withIds.title !== "" ? withIds.title
		: questions.map((q) => typeof q.header === "string" && q.header !== "" ? q.header : typeof q.question === "string" ? q.question : "").join(" · ");
	return { ...withIds, title, detail: typeof withIds.detail === "string" ? withIds.detail : "",
		options: Array.isArray(withIds.options) ? withIds.options : [] };
}

/**
 * Closed bindings whose question still takes an answer, delivered to the owner as a follow-up command. Bug 127:
 * async_wait_closed (a waitForAnswer false question whose native wait ended) and recheck_incomplete (a recheck turn
 * ended without a replacement; the question stands as asked). Bug 849: a refused recheck result leaves it standing too.
 * A permission is never resumed (submitDecision, info).
 */
export const RESUMABLE_CLOSED: ReadonlySet<string> = new Set(["report_only", "main_released", INSTRUCTION_RELEASED, "async_wait_closed", "recheck_incomplete", REPLACEMENT_REJECTED]);

/**
 * Bug 511: an answer the gateway stored but never sent anywhere (no live binding when it came, e.g. while a generation
 * handoff drained the owner's session). Sending it later is its first delivery, so a recheck or a reissued question takes it.
 */
export function unsentAnswer(decision: Decision): boolean {
	return !decision.permission && decision.submissionId !== null && decision.answerRoute === null &&
		object(decision.answer) && decision.answer.cancelled !== true;
}

/** Checks structural completeness, not the semantic appropriateness of a historical answer. */
function completeDecisionAnswer(method: DecisionMethod, payload: unknown, response: unknown): boolean {
	if (!object(response) || !object(payload)) return false;
	switch (method) {
		case "select": return typeof response.value === "string" && Array.isArray(payload.options) && payload.options.includes(response.value);
		case "confirm": return typeof response.confirmed === "boolean";
		case "input":
		case "editor": return typeof response.value === "string";
		case "question": {
			if (!Array.isArray(payload.questions) || payload.questions.length === 0 || !object(response.answers)) return false;
			const questions = payload.questions;
			const answers = response.answers;
			if (Object.keys(answers).some((id) => !questions.some((q: unknown) => object(q) && q.id === id))) return false;
			return questions.every((q: unknown) => {
				if (!object(q) || typeof q.id !== "string") return false;
				const answer = answers[q.id];
				if (answer === undefined && q.required === false) return true;
				if (!object(answer) || !Array.isArray(answer.selected) || !answer.selected.every((v: unknown) => typeof v === "string") ||
					(answer.text !== undefined && typeof answer.text !== "string")) return false;
				if (Object.keys(answer).some((key) => key !== "selected" && key !== "text") ||
					new Set(answer.selected).size !== answer.selected.length) return false;
				if (q.multiSelect !== true && answer.selected.length > 1) return false;
				const options = q.options;
				if (!Array.isArray(options) || !answer.selected.every((v: unknown) => options.some((o: unknown) => object(o) && o.label === v))) return false;
				return q.required === false || answer.selected.length > 0 || (typeof answer.text === "string" && answer.text.trim().length > 0);
			});
		}
		case "unknown": return false;
	}
}

// allow: SIZE_OK - this existing Store owns the shared SQLite writer; T2 explicitly owns only its scoped transaction hunks.
export class Store {
	private readonly db: Database;
	readonly attachments: AttachmentStore;
	private readonly securityReceiptListeners = new Set<() => void>();

	constructor(dataDir: string) {
		mkdirSync(dataDir, { recursive: true, mode: 0o700 });
		chmodSync(dataDir, 0o700);
		this.db = new Database(join(dataDir, "gateway.sqlite"), { create: true });
		// Independent writers serialize admission instead of failing immediately during another short transaction.
		this.db.exec("PRAGMA busy_timeout = 5000;");
		this.db.exec("PRAGMA journal_mode = WAL;");
		// Linux builds of bun:sqlite default to synchronous=FULL, which fsyncs every appended event (~80x slower,
		// and a stalled disk stalls the gateway). WAL + NORMAL cannot corrupt the database; a power cut may drop
		// only the last few commits. This also matches the macOS default.
		this.db.exec("PRAGMA synchronous = NORMAL;");
		this.db.exec("PRAGMA busy_timeout = 5000;");
		// An index built with an older list of keys no longer matches the lookups, so it is built again below.
		const ref = this.db.query<{ sql: string }, []>("SELECT sql FROM sqlite_master WHERE type='index' AND name='events_ref'").get();
		if (ref && !ref.sql.includes(EVENT_REF)) this.db.exec("DROP INDEX events_ref");
		this.db.exec(`
			CREATE TABLE IF NOT EXISTS conversations (
				id TEXT PRIMARY KEY,
				title TEXT NOT NULL,
				thread_id TEXT,
				created_at TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS events (
				seq INTEGER PRIMARY KEY AUTOINCREMENT,
				conv TEXT NOT NULL,
				type TEXT NOT NULL,
				data TEXT NOT NULL,
				ts TEXT NOT NULL
			);
			CREATE INDEX IF NOT EXISTS events_conv ON events(conv, seq);
			-- Bug 445: lookups by event type (decision operations, native permission evidence, collaboration reads) read only
			-- that type's rows. Without it each one read the whole table on the gateway's one thread.
			CREATE INDEX IF NOT EXISTS events_type ON events(type, seq);
			-- Bug 702: the events of some types in one conversation, and the events that belong to one key (src/event-ref.ts), are
			-- found without reading the rest of the conversation.
			CREATE INDEX IF NOT EXISTS events_conv_type ON events(conv, type, seq);
			CREATE INDEX IF NOT EXISTS events_ref ON events(type, ${EVENT_REF}, seq) WHERE ${EVENT_REF} IS NOT NULL;
			-- Bug 702: the inputs of one message, the receipts of one input and the copy record of one artifact are found by key,
			-- so these lookups read the same few rows however long the conversation gets.
			CREATE INDEX IF NOT EXISTS main_input_message ON events(json_extract(data, '$.input_ref.message_seq')) WHERE type='main.input';
			CREATE INDEX IF NOT EXISTS main_input_settled ON events(json_extract(data, '$.input_seq')) WHERE type IN ('main.input.ack','main.input.handled');
			CREATE INDEX IF NOT EXISTS agent_materialization ON events(json_extract(data, '$.artifactId'), seq)
				WHERE type IN ('agent.collaboration.materializing','agent.collaboration.materialized');
			CREATE TABLE IF NOT EXISTS devices (
				id TEXT PRIMARY KEY,
				name TEXT NOT NULL,
				secret_hash TEXT NOT NULL,
				code TEXT NOT NULL,
				status TEXT NOT NULL,
				created_at TEXT NOT NULL,
				last_seen TEXT
			);
			CREATE TABLE IF NOT EXISTS memo (
				id INTEGER PRIMARY KEY CHECK (id = 1),
				text TEXT NOT NULL,
				width INTEGER,
				height INTEGER,
				images TEXT NOT NULL DEFAULT '[]',
				updated_at TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS settings (
				key TEXT PRIMARY KEY,
				value TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS reminders (
				id TEXT PRIMARY KEY,
				fire_at INTEGER NOT NULL,
				data TEXT NOT NULL,
				fired_at INTEGER,
				acked_at INTEGER
			);
			CREATE INDEX IF NOT EXISTS reminders_fire ON reminders(fired_at, fire_at);
			CREATE TABLE IF NOT EXISTS reply_notifications (
				session_path TEXT NOT NULL,
				entry_id TEXT NOT NULL,
				id TEXT NOT NULL UNIQUE,
				data TEXT,
				cancelled INTEGER NOT NULL DEFAULT 0,
				PRIMARY KEY (session_path, entry_id)
			);
			-- Bug 702: most rows only record that an entry was seen (data is NULL); this index holds the real notifications alone.
			CREATE INDEX IF NOT EXISTS reply_notifications_real ON reply_notifications(cancelled, id) WHERE data IS NOT NULL;
			CREATE TABLE IF NOT EXISTS reply_notification_acks (
				id TEXT NOT NULL,
				device_id TEXT NOT NULL,
				PRIMARY KEY (id, device_id)
			);
			CREATE TABLE IF NOT EXISTS omo_ledger (
				conv TEXT PRIMARY KEY,
				session_path TEXT NOT NULL,
				durable_id TEXT NOT NULL,
				last_entry_id TEXT,
				last_ord INTEGER NOT NULL,
				leaf_id TEXT,
				synced_at TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS omo_entries (
				session_path TEXT NOT NULL,
				entry_id TEXT NOT NULL,
				ord INTEGER NOT NULL,
				parent_id TEXT,
				type TEXT NOT NULL,
				ts TEXT,
				role TEXT,
				stop_reason TEXT,
				custom_type TEXT,
				client_input_id TEXT,
				notification_id TEXT,
				text TEXT,
				data TEXT,
				applied_at TEXT,
				PRIMARY KEY (session_path, entry_id),
				UNIQUE (session_path, ord)
			);
			CREATE INDEX IF NOT EXISTS omo_entries_input ON omo_entries(session_path, client_input_id, ord) WHERE client_input_id IS NOT NULL;
			CREATE INDEX IF NOT EXISTS omo_entries_notification ON omo_entries(session_path, notification_id, ord) WHERE notification_id IS NOT NULL;
			CREATE INDEX IF NOT EXISTS omo_entries_user ON omo_entries(session_path, ord) WHERE role = 'user';
			CREATE INDEX IF NOT EXISTS omo_entries_custom ON omo_entries(session_path, custom_type, ord) WHERE type = 'custom' AND applied_at IS NULL;
			CREATE INDEX IF NOT EXISTS omo_entries_applied ON omo_entries(session_path) WHERE applied_at IS NOT NULL;
		`);
		this.trackOpenMainUsers();
		const columns = this.db.query<{ name: string }, []>("PRAGMA table_info(conversations)").all();
		if (!columns.some((c) => c.name === "omo_cursor")) this.db.exec("ALTER TABLE conversations ADD COLUMN omo_cursor TEXT");
		if (!columns.some((c) => c.name === "session_started_at")) this.db.exec("ALTER TABLE conversations ADD COLUMN session_started_at TEXT");
		if (!columns.some((c) => c.name === "handoff")) this.db.exec("ALTER TABLE conversations ADD COLUMN handoff TEXT");
		if (!columns.some((c) => c.name === "thinking_level")) this.db.exec("ALTER TABLE conversations ADD COLUMN thinking_level TEXT");
		if (!columns.some((c) => c.name === "prompt_cache")) this.db.exec("ALTER TABLE conversations ADD COLUMN prompt_cache TEXT");
		if (!columns.some((c) => c.name === "agent_id")) this.db.exec("ALTER TABLE conversations ADD COLUMN agent_id TEXT");
		if (!columns.some((c) => c.name === "hidden")) this.db.exec("ALTER TABLE conversations ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0");
		if (columns.some((c) => c.name === "persona_id")) {
			this.db.transaction(() => {
				const legacy = this.db.query<{ id: string; persona_id: string }, []>(
					"SELECT id, persona_id FROM conversations WHERE agent_id IS NULL AND persona_id IS NOT NULL ORDER BY id",
				).all();
				let collisions = 0;
				for (const row of legacy) {
					const existing = this.db.query<{ id: string }, [string]>("SELECT id FROM conversations WHERE agent_id = ?").get(row.persona_id);
					if (existing) { collisions++; continue; }
					this.db.query("UPDATE conversations SET agent_id = ? WHERE id = ?").run(row.persona_id, row.id);
				}
				if (collisions > 0) console.warn("agent_legacy_conversation_collisions", { count: collisions });
			}).immediate();
		}
		const memoColumns = this.db.query<{ name: string }, []>("PRAGMA table_info(memo)").all();
		if (!memoColumns.some((c) => c.name === "images")) this.db.exec("ALTER TABLE memo ADD COLUMN images TEXT NOT NULL DEFAULT '[]'");
		const deviceColumns = this.db.query<{ name: string }, []>("PRAGMA table_info(devices)").all();
		if (!deviceColumns.some((c) => c.name === "model")) this.db.exec("ALTER TABLE devices ADD COLUMN model TEXT");
		if (!deviceColumns.some((c) => c.name === "encrypted")) this.db.exec("ALTER TABLE devices ADD COLUMN encrypted INTEGER NOT NULL DEFAULT 0");
		if (!deviceColumns.some((c) => c.name === "replaces")) this.db.exec("ALTER TABLE devices ADD COLUMN replaces TEXT");
		// 4-digit requests an earlier version left unanswered; open requests now live in memory (src/enroll-approval.ts).
		this.db.exec("DELETE FROM devices WHERE status = 'pending'");
		this.db.exec(`
			CREATE TABLE IF NOT EXISTS enroll_tokens (
				id TEXT PRIMARY KEY,
				token_hash TEXT NOT NULL UNIQUE,
				created_at TEXT NOT NULL,
				expires_at TEXT NOT NULL,
				used_at TEXT,
				created_by TEXT NOT NULL
			);
		`);
		const tokenColumns = this.db.query<{ name: string }, []>("PRAGMA table_info(enroll_tokens)").all();
		if (!tokenColumns.some((c) => c.name === "encrypted")) this.db.exec("ALTER TABLE enroll_tokens ADD COLUMN encrypted INTEGER NOT NULL DEFAULT 0");
		// Keep the work schema upgrade all-or-nothing on existing databases.
		try {
			this.db.transaction(() => {
				this.db.exec(`
					CREATE TABLE IF NOT EXISTS work_items (
						id TEXT PRIMARY KEY, owner_conv TEXT NOT NULL, title TEXT NOT NULL, goal TEXT NOT NULL,
						cwd TEXT NOT NULL, session_path TEXT NOT NULL,
						status TEXT NOT NULL CHECK(status IN ('submitted','running','waiting','waiting_input','completed','failed','cancelled','unknown')),
						status_reason TEXT, latest_command_seq INTEGER NOT NULL DEFAULT 0, omo_cursor TEXT,
						created_at TEXT NOT NULL, updated_at TEXT NOT NULL
					);
					CREATE TABLE IF NOT EXISTS work_commands (
						id TEXT PRIMARY KEY, work_id TEXT NOT NULL REFERENCES work_items(id), seq INTEGER NOT NULL CHECK(seq > 0),
						request_key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK(kind IN ('start','instruct','cancel')),
						payload TEXT NOT NULL, delivery TEXT NOT NULL CHECK(delivery IN ('pending','sending','accepted','rejected','unknown','superseded')),
						disposition TEXT, source_session_path TEXT NOT NULL, created_at TEXT NOT NULL, accepted_at TEXT, error TEXT,
						UNIQUE(work_id, seq)
					);
					CREATE TABLE IF NOT EXISTS work_updates (
						id TEXT PRIMARY KEY, work_id TEXT NOT NULL REFERENCES work_items(id), source_key TEXT NOT NULL,
						kind TEXT NOT NULL CHECK(kind IN ('progress','waiting','question','completed','failed','cancelled','observation')),
						command_seq INTEGER, summary TEXT NOT NULL, details TEXT NOT NULL, received_at TEXT NOT NULL,
						notified_session_path TEXT, reported_event_seq INTEGER REFERENCES events(seq), UNIQUE(work_id, source_key)
					);
					CREATE INDEX IF NOT EXISTS work_updates_unreported ON work_updates(reported_event_seq, work_id);
					-- Improvement 349: the model each work ran on, one row per actual change the engine applied.
					CREATE TABLE IF NOT EXISTS work_models (
						seq INTEGER PRIMARY KEY AUTOINCREMENT, work_id TEXT NOT NULL REFERENCES work_items(id),
						provider TEXT NOT NULL, model_id TEXT NOT NULL, thinking_level TEXT,
						reason TEXT CHECK(reason IS NULL OR reason IN ('start','fallback','fallback_revert','changed')), at TEXT NOT NULL
					);
					CREATE INDEX IF NOT EXISTS work_models_by_work ON work_models(work_id, seq);
					-- Work 5417268e: what the user did in a work's own conversation, until main read it. seq is the work's newest command then.
					CREATE TABLE IF NOT EXISTS work_user_notes (
						id INTEGER PRIMARY KEY AUTOINCREMENT, work_id TEXT NOT NULL REFERENCES work_items(id),
						kind TEXT NOT NULL CHECK(kind IN ('message','reopen','stop_answer','stop_work')),
						command_id TEXT UNIQUE REFERENCES work_commands(id), seq INTEGER NOT NULL, at TEXT NOT NULL, read_at TEXT
					);
					CREATE INDEX IF NOT EXISTS work_user_notes_unread ON work_user_notes(id) WHERE read_at IS NULL;
					CREATE INDEX IF NOT EXISTS work_user_notes_messages ON work_user_notes(work_id, id) WHERE kind IN ('message','reopen');
					CREATE INDEX IF NOT EXISTS work_user_notes_stops ON work_user_notes(work_id, id) WHERE kind = 'stop_answer';
					-- Bug 931: the newest reason main gave for a work that stands still (WorkHold). Older gateways never read this table.
					CREATE TABLE IF NOT EXISTS work_holds (
						work_id TEXT PRIMARY KEY REFERENCES work_items(id), kind TEXT NOT NULL CHECK(kind IN ('wait','handover')),
						to_work TEXT REFERENCES work_items(id), seq INTEGER NOT NULL, at TEXT NOT NULL, rested_at TEXT, ended_at TEXT
					);
					-- Bug 702: finished works, settled commands and old reports only grow, so what is still open and what is newest have indexes
					-- of their own.
					CREATE INDEX IF NOT EXISTS work_items_open ON work_items(owner_conv, created_at, id) WHERE status NOT IN ('completed','failed','cancelled');
					CREATE INDEX IF NOT EXISTS work_items_finished ON work_items(owner_conv, updated_at) WHERE status IN ('completed','failed','cancelled');
					CREATE INDEX IF NOT EXISTS work_items_created ON work_items(owner_conv, created_at, id);
					CREATE INDEX IF NOT EXISTS work_items_cwd ON work_items(owner_conv, cwd);
					CREATE INDEX IF NOT EXISTS work_commands_unsettled ON work_commands(work_id, seq) WHERE delivery IN ('pending','sending','unknown');
					CREATE INDEX IF NOT EXISTS work_commands_start ON work_commands(created_at) WHERE kind = 'start';
					CREATE INDEX IF NOT EXISTS work_updates_waiting ON work_updates(work_id) WHERE reported_event_seq IS NULL AND kind != 'observation';
					CREATE INDEX IF NOT EXISTS work_updates_published ON work_updates(work_id, reported_event_seq) WHERE reported_event_seq IS NOT NULL AND kind != 'observation';
					CREATE INDEX IF NOT EXISTS work_updates_order ON work_updates(work_id);
					CREATE INDEX IF NOT EXISTS work_updates_reports ON work_updates(work_id) WHERE kind != 'observation';
					CREATE INDEX IF NOT EXISTS work_updates_answers ON work_updates(work_id, command_seq) WHERE kind != 'observation';
					CREATE INDEX IF NOT EXISTS work_updates_signals ON work_updates(work_id) WHERE kind = 'observation' AND json_extract(details, '$.source') IN ('compaction-watcher','error-watcher');
					CREATE INDEX IF NOT EXISTS work_updates_ended ON work_updates(work_id, command_seq) WHERE kind IN ('completed','failed','cancelled');
				`);
				const workItemColumns = this.db.query<{ name: string }, []>("PRAGMA table_info(work_items)").all();
				if (!workItemColumns.some((c) => c.name === "entry_cursor")) this.db.exec("ALTER TABLE work_items ADD COLUMN entry_cursor TEXT");
				if (!workItemColumns.some((c) => c.name === "thinking_level")) this.db.exec("ALTER TABLE work_items ADD COLUMN thinking_level TEXT");
			}).immediate();
		} catch (error) {
			this.db.close();
			throw error;
		}
		try {
			this.db.transaction(() => {
				this.db.exec(`
					CREATE TABLE IF NOT EXISTS decisions (
						id TEXT PRIMARY KEY, revision INTEGER NOT NULL CHECK(revision > 0),
						owner_conv TEXT NOT NULL, scope TEXT NOT NULL, work_id TEXT,
						source_session_path TEXT, source_request_id TEXT NOT NULL, source_command_seq INTEGER,
						legacy_action_id TEXT, method TEXT NOT NULL CHECK(method IN ('select','confirm','input','editor','question','unknown')),
						permission INTEGER NOT NULL CHECK(permission IN (0,1)), required INTEGER NOT NULL CHECK(required IN (0,1)),
						payload TEXT NOT NULL, binding_state TEXT NOT NULL CHECK(binding_state IN ('live','expired','closed','unknown')),
						deadline_at INTEGER, status TEXT NOT NULL CHECK(status IN ('pending','submitted','delivered','needs_review','closed')),
						submission_id TEXT UNIQUE, submission_revision INTEGER, submission_mode TEXT CHECK(submission_mode IN ('answer','resume')),
						answer TEXT, command_id TEXT, answer_route TEXT CHECK(answer_route IN ('live_response','follow_up_command')),
						superseded_by TEXT, reason TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
						CHECK(permission = 0 OR required = 1), UNIQUE(scope, source_session_path, source_request_id), UNIQUE(scope, legacy_action_id)
					);
					CREATE UNIQUE INDEX IF NOT EXISTS decisions_null_source ON decisions(scope, source_request_id) WHERE source_session_path IS NULL;
					CREATE INDEX IF NOT EXISTS decisions_inbox ON decisions(created_at DESC, id DESC) WHERE ${unresolvedDecisions};
					CREATE INDEX IF NOT EXISTS decisions_work ON decisions(work_id, required, status);
					CREATE INDEX IF NOT EXISTS decisions_work_status ON decisions(work_id, status, updated_at);
					CREATE INDEX IF NOT EXISTS decisions_updated ON decisions(updated_at);
					CREATE INDEX IF NOT EXISTS decisions_scope ON decisions(scope, created_at, id);
					CREATE INDEX IF NOT EXISTS decisions_questions ON decisions(scope, created_at, id) WHERE permission = 0;
					CREATE INDEX IF NOT EXISTS decisions_action ON decisions(legacy_action_id);
					CREATE INDEX IF NOT EXISTS decisions_request ON decisions(scope || '::' || source_request_id);
					CREATE UNIQUE INDEX IF NOT EXISTS decision_operation_submission ON events(json_extract(data, '$.request.submissionId'))
						WHERE type = 'decision.operation';
					CREATE INDEX IF NOT EXISTS decision_operation_decision ON events(json_extract(data, '$.decisionId'), seq)
						WHERE type = 'decision.operation';
					-- Bug 794: every refresh asks when a card's answer last went out, so that reads the card's own newest record only.
					CREATE INDEX IF NOT EXISTS decision_sent ON events(json_extract(data, '$.decisionId'), seq)
						WHERE type IN ('decision.operation','decision.rebound');
				`);
				this.backfillDecisions();
			}).immediate();
		} catch (error) {
			this.db.close();
			throw error;
		}
		this.toolPermissions = new AgentToolPermissionStore(this.db);
		this.toolPermissions.onCardsClosed = decisionIds => this.endRevokedCardRequests(decisionIds);
		try {
			this.toolPermissions.migrate();
		} catch (error) {
			this.db.close();
			throw error;
		}
		this.db.exec(`
			CREATE TABLE IF NOT EXISTS security_baseline_terms (
				id TEXT PRIMARY KEY, value TEXT COLLATE BINARY NOT NULL UNIQUE, data TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS security_allowed_values (
				id TEXT PRIMARY KEY, value TEXT COLLATE BINARY NOT NULL UNIQUE, data TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS security_allow_revision (
				id INTEGER PRIMARY KEY CHECK(id = 1), revision INTEGER NOT NULL
			);
			INSERT OR IGNORE INTO security_allow_revision VALUES (1, 0);
			CREATE TABLE IF NOT EXISTS security_holds (
				id TEXT PRIMARY KEY, source_key TEXT UNIQUE, intent_submission TEXT UNIQUE, data TEXT NOT NULL
			);
			CREATE INDEX IF NOT EXISTS security_holds_open ON security_holds(id) WHERE json_extract(data,'$.state.status') IN ('pending','processing','unconfirmed');
		`);
		// Improvement 477: scheduled runs and one row per occurrence. The primary key (schedule_id, due_at) makes each occurrence
		// run at most once across restarts and two gateway slots. No foreign key: a deleted schedule's unfinished occurrences stay.
		// Older gateways never read these tables, so adding them needs no data migration.
		this.db.exec(`
			CREATE TABLE IF NOT EXISTS scheduled_runs (
				id TEXT PRIMARY KEY, name TEXT NOT NULL, rule TEXT NOT NULL,
				content_kind TEXT NOT NULL CHECK(content_kind IN ('text','script')), content TEXT NOT NULL, content_digest TEXT NOT NULL,
				cwd TEXT NOT NULL, script_timeout_s INTEGER NOT NULL, work_limit_min INTEGER NOT NULL, enabled INTEGER NOT NULL,
				created_by TEXT NOT NULL CHECK(created_by IN ('web','main')), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
				revision INTEGER NOT NULL
			);
			CREATE TABLE IF NOT EXISTS scheduled_run_occurrences (
				schedule_id TEXT NOT NULL, due_at TEXT NOT NULL, source TEXT NOT NULL CHECK(source IN ('timer','manual')),
				state TEXT NOT NULL CHECK(state IN ('running','started','missed','skipped_overlap','skipped_empty','failed')),
				reason TEXT, detail TEXT, work_id TEXT, owner_slot TEXT, script_timeout_s INTEGER NOT NULL, work_limit_min INTEGER NOT NULL,
				recorded_at TEXT NOT NULL, started_at TEXT, finished_at TEXT, work_cancel_sent_at TEXT,
				PRIMARY KEY(schedule_id, due_at)
			);
			CREATE TABLE IF NOT EXISTS scheduled_run_proposals (
				decision_id TEXT PRIMARY KEY, payload TEXT NOT NULL, digest TEXT NOT NULL,
				state TEXT NOT NULL CHECK(state IN ('open','applied','rejected','conflict')), reason TEXT, schedule_id TEXT, answered_by TEXT,
				created_at TEXT NOT NULL, updated_at TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS main_user_submissions (
				conv TEXT NOT NULL, submission_id TEXT NOT NULL, message_seq INTEGER NOT NULL, PRIMARY KEY(conv, submission_id)
			) WITHOUT ROWID;
			CREATE INDEX IF NOT EXISTS scheduled_occurrences_running ON scheduled_run_occurrences(recorded_at, schedule_id) WHERE state = 'running';
			CREATE INDEX IF NOT EXISTS scheduled_occurrences_work ON scheduled_run_occurrences(work_id) WHERE work_id IS NOT NULL;
			CREATE INDEX IF NOT EXISTS scheduled_proposals_open ON scheduled_run_proposals(created_at, decision_id) WHERE state IN ('open','conflict');
		`);
		this.attachments = new AttachmentStore(this.db, (conv, data, receipt) => this.acceptMainUser(conv, data, receipt));
		try {
			this.db.transaction(() => {
				const schema = this.db.query<{ sql: string }, []>("SELECT sql FROM sqlite_master WHERE type='table' AND name='decisions'").get();
				if (schema && !schema.sql.includes("'collaboration_stage'")) {
					const indexes = this.db.query<{ sql: string }, []>("SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name='decisions' AND sql IS NOT NULL").all();
					this.db.exec("ALTER TABLE decisions RENAME TO collaboration_legacy_decisions");
					this.db.exec(schema.sql.replace("'live_response','follow_up_command'", "'live_response','follow_up_command','collaboration_stage'"));
					this.db.exec("INSERT INTO decisions SELECT * FROM collaboration_legacy_decisions; DROP TABLE collaboration_legacy_decisions");
					for (const index of indexes) this.db.exec(index.sql);
				}
				// JSON is the typed record; generated columns cannot drift from its relational keys or revisions.
				this.db.exec(`
					CREATE TABLE IF NOT EXISTS agent_lifecycle (agent_id TEXT PRIMARY KEY, epoch INTEGER NOT NULL CHECK(epoch > 0));
					CREATE TABLE IF NOT EXISTS agent_requests (
						id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)),
						root_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.rootId')) STORED NOT NULL REFERENCES agent_requests(id),
						parent_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.parentId')) STORED REFERENCES agent_requests(id),
						requester_conv TEXT GENERATED ALWAYS AS (json_extract(data,'$.requesterConv')) STORED NOT NULL,
						requester_agent TEXT GENERATED ALWAYS AS (json_extract(data,'$.requesterAgent')) STORED,
						target_conv TEXT GENERATED ALWAYS AS (json_extract(data,'$.targetConv')) STORED NOT NULL,
						target_agent TEXT GENERATED ALWAYS AS (json_extract(data,'$.targetAgent')) STORED NOT NULL,
						kind TEXT GENERATED ALWAYS AS (json_extract(data,'$.kind')) STORED CHECK(kind IN ('task','question')),
						payload_json TEXT GENERATED ALWAYS AS (json_extract(data,'$.payload')) STORED NOT NULL,
						payload_sha TEXT GENERATED ALWAYS AS (json_extract(data,'$.payloadSha')) STORED NOT NULL,
						submission_key TEXT GENERATED ALWAYS AS (json_extract(data,'$.submissionKey')) STORED NOT NULL UNIQUE,
						fingerprint TEXT GENERATED ALWAYS AS (json_extract(data,'$.fingerprint')) STORED NOT NULL,
						state TEXT GENERATED ALWAYS AS (json_extract(data,'$.state')) STORED NOT NULL CHECK(state IN ('queued','running','waiting_peer','waiting_owner','result_preparing','completed','failed','interrupted','cancel_requested','cancelled','unresolved_delivery','version_conflict')),
						revision INTEGER GENERATED ALWAYS AS (json_extract(data,'$.revision')) STORED NOT NULL CHECK(revision > 0),
						created_at TEXT GENERATED ALWAYS AS (json_extract(data,'$.createdAt')) STORED NOT NULL,
						result_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.resultId')) STORED,
						cancel_reason TEXT GENERATED ALWAYS AS (json_extract(data,'$.cancelReason')) STORED,
						CHECK(id = json_extract(data,'$.id'))
					);
					CREATE INDEX IF NOT EXISTS agent_requests_target ON agent_requests(target_conv,state,created_at);
					CREATE INDEX IF NOT EXISTS agent_requests_tree ON agent_requests(root_id,parent_id);
					CREATE INDEX IF NOT EXISTS agent_requests_sent ON agent_requests(requester_conv,state);
					CREATE INDEX IF NOT EXISTS agent_requests_requester_page ON agent_requests(requester_conv,created_at,id);
					CREATE INDEX IF NOT EXISTS agent_requests_target_page ON agent_requests(target_conv,created_at,id);
					CREATE INDEX IF NOT EXISTS agent_requests_fingerprint ON agent_requests(fingerprint,created_at);
					CREATE UNIQUE INDEX IF NOT EXISTS agent_requests_child ON agent_requests(parent_id) WHERE parent_id IS NOT NULL AND state NOT IN ${AGENT_REQUEST_FINAL_SQL};
					CREATE TABLE IF NOT EXISTS agent_activations (
						id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)),
						request_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.requestId')) STORED NOT NULL REFERENCES agent_requests(id),
						direction TEXT GENERATED ALWAYS AS (json_extract(data,'$.direction')) STORED NOT NULL CHECK(direction IN ('request','reply','owner_answer')),
						ordinal INTEGER GENERATED ALWAYS AS (json_extract(data,'$.ordinal')) STORED NOT NULL,
						input_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.inputId')) STORED NOT NULL UNIQUE,
						input_seq INTEGER GENERATED ALWAYS AS (json_extract(data,'$.inputSeq')) STORED REFERENCES events(seq),
						target_conv TEXT GENERATED ALWAYS AS (json_extract(data,'$.targetConv')) STORED NOT NULL,
						session_path TEXT GENERATED ALWAYS AS (json_extract(data,'$.binding.sessionPath')) STORED,
						durable_session_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.binding.durableSessionId')) STORED,
						gateway_generation TEXT GENERATED ALWAYS AS (json_extract(data,'$.binding.gatewayGeneration')) STORED,
						definition_sha TEXT GENERATED ALWAYS AS (json_extract(data,'$.binding.definitionSha')) STORED,
						state TEXT GENERATED ALWAYS AS (json_extract(data,'$.state')) STORED NOT NULL CHECK(state IN ('queued','attempted','acknowledged','consumed','rejected','unknown')),
						revision INTEGER GENERATED ALWAYS AS (json_extract(data,'$.revision')) STORED NOT NULL CHECK(revision > 0),
						consumed_entry TEXT GENERATED ALWAYS AS (json_extract(data,'$.consumedEntry')) STORED,
						quiesced INTEGER GENERATED ALWAYS AS (json_extract(data,'$.quiesced')) STORED NOT NULL,
						UNIQUE(request_id,direction,ordinal), CHECK(id = json_extract(data,'$.id'))
					);
					CREATE INDEX IF NOT EXISTS agent_activations_queued ON agent_activations(target_conv) WHERE state='queued';
					CREATE INDEX IF NOT EXISTS agent_activations_running ON agent_activations(target_conv) WHERE quiesced=0 AND state NOT IN ('queued','rejected');
					CREATE TABLE IF NOT EXISTS agent_results (
						id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)),
						request_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.requestId')) STORED NOT NULL UNIQUE REFERENCES agent_requests(id),
						activation_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.activationId')) STORED NOT NULL REFERENCES agent_activations(id),
						submission_key TEXT GENERATED ALWAYS AS (json_extract(data,'$.submissionKey')) STORED NOT NULL UNIQUE,
						payload_sha TEXT GENERATED ALWAYS AS (json_extract(data,'$.payloadSha')) STORED NOT NULL,
						text TEXT GENERATED ALWAYS AS (json_extract(data,'$.text')) STORED NOT NULL,
						outcome TEXT GENERATED ALWAYS AS (json_extract(data,'$.outcome')) STORED CHECK(outcome IN ('completed','failed')),
						manifest_json TEXT GENERATED ALWAYS AS (json_extract(data,'$.manifest')) STORED NOT NULL,
						committed_at TEXT GENERATED ALWAYS AS (json_extract(data,'$.committedAt')) STORED NOT NULL
					);
					CREATE TABLE IF NOT EXISTS agent_artifacts (
						id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)),
						producer_conv TEXT GENERATED ALWAYS AS (json_extract(data,'$.producerConv')) STORED NOT NULL,
						request_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.requestId')) STORED REFERENCES agent_requests(id),
						sha256 TEXT GENERATED ALWAYS AS (json_extract(data,'$.sha256')) STORED NOT NULL,
						bytes INTEGER GENERATED ALWAYS AS (json_extract(data,'$.bytes')) STORED NOT NULL CHECK(bytes BETWEEN 0 AND 10485760),
						media_type TEXT GENERATED ALWAYS AS (json_extract(data,'$.mediaType')) STORED NOT NULL,
						original_name TEXT GENERATED ALWAYS AS (json_extract(data,'$.originalName')) STORED NOT NULL,
						sealed_name TEXT GENERATED ALWAYS AS (json_extract(data,'$.sealedName')) STORED NOT NULL,
						state TEXT GENERATED ALWAYS AS (json_extract(data,'$.state')) STORED CHECK(state IN ('staged','committed','trashed')),
						lifecycle_epoch INTEGER GENERATED ALWAYS AS (json_extract(data,'$.lifecycleEpoch')) STORED NOT NULL,
						storage_class TEXT GENERATED ALWAYS AS (json_extract(data,'$.storageClass')) STORED CHECK(storage_class IN ('source_copy','scoped_document')),
						stage_operation_key TEXT GENERATED ALWAYS AS (json_extract(data,'$.stageOperationKey')) STORED NOT NULL UNIQUE,
						stage_payload_sha TEXT GENERATED ALWAYS AS (json_extract(data,'$.stagePayloadSha')) STORED NOT NULL,
						provenance_json TEXT GENERATED ALWAYS AS (json_extract(data,'$.provenance')) STORED NOT NULL
					);
					CREATE TABLE IF NOT EXISTS agent_artifact_grants (
						grant_id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)),
						artifact_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.artifactId')) STORED NOT NULL REFERENCES agent_artifacts(id),
						grantee_conv TEXT GENERATED ALWAYS AS (json_extract(data,'$.granteeConv')) STORED NOT NULL,
						request_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.requestId')) STORED NOT NULL REFERENCES agent_requests(id),
						permission TEXT GENERATED ALWAYS AS (json_extract(data,'$.permission')) STORED CHECK(permission IN ('read','transfer')),
						revoked INTEGER GENERATED ALWAYS AS (json_extract(data,'$.revoked')) STORED NOT NULL CHECK(revoked IN (0,1)),
						revision INTEGER GENERATED ALWAYS AS (json_extract(data,'$.revision')) STORED NOT NULL CHECK(revision > 0),
						grantee_lifecycle_epoch INTEGER GENERATED ALWAYS AS (json_extract(data,'$.granteeLifecycleEpoch')) STORED NOT NULL,
						recipient_authority_epoch INTEGER GENERATED ALWAYS AS (json_extract(data,'$.recipientAuthorityEpoch')) STORED,
						UNIQUE(artifact_id,grantee_conv,request_id,permission)
					);
					CREATE TABLE IF NOT EXISTS agent_artifact_stages (
						transfer_id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)),
						operation_key TEXT GENERATED ALWAYS AS (json_extract(data,'$.operationKey')) STORED NOT NULL UNIQUE,
						payload_sha TEXT GENERATED ALWAYS AS (json_extract(data,'$.payloadSha')) STORED NOT NULL,
						source_ref_json TEXT GENERATED ALWAYS AS (json_extract(data,'$.source')) STORED NOT NULL,
						target_ref_json TEXT GENERATED ALWAYS AS (json_extract(data,'$.target')) STORED NOT NULL,
						scope_digest TEXT GENERATED ALWAYS AS (json_extract(data,'$.scopeDigest')) STORED NOT NULL,
						owner_principal_ref TEXT GENERATED ALWAYS AS (json_extract(data,'$.ownerPrincipalRef')) STORED NOT NULL,
						source_input_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.sourceBinding.inputId')) STORED NOT NULL,
						source_activation_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.sourceBinding.activationId')) STORED,
						origin_request_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.originRequestId')) STORED REFERENCES agent_requests(id),
						decision_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.decisionId')) STORED UNIQUE REFERENCES decisions(id),
						decision_revision INTEGER GENERATED ALWAYS AS (json_extract(data,'$.decisionRevision')) STORED,
						continuation_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.continuationId')) STORED NOT NULL UNIQUE,
						state TEXT GENERATED ALWAYS AS (json_extract(data,'$.state')) STORED CHECK(state IN ('awaiting_transfer_authority','ready','staging','staged','denied','cancelled','invalidated','unknown')),
						revision INTEGER GENERATED ALWAYS AS (json_extract(data,'$.revision')) STORED NOT NULL CHECK(revision > 0),
						artifact_id TEXT GENERATED ALWAYS AS (json_extract(data,'$.artifactId')) STORED UNIQUE REFERENCES agent_artifacts(id),
						authority_ref TEXT GENERATED ALWAYS AS (json_extract(data,'$.authority')) STORED,
						export_receipt TEXT GENERATED ALWAYS AS (json_extract(data,'$.exportReceipt')) STORED,
						error_code TEXT GENERATED ALWAYS AS (json_extract(data,'$.errorCode')) STORED
					);
					CREATE TABLE IF NOT EXISTS agent_question_links (
						decision_id TEXT PRIMARY KEY REFERENCES decisions(id), request_id TEXT REFERENCES agent_requests(id),
						activation_id TEXT REFERENCES agent_activations(id), transfer_id TEXT REFERENCES agent_artifact_stages(transfer_id),
						read_operation_id TEXT, origin_input_seq INTEGER REFERENCES events(seq)
					);
					CREATE UNIQUE INDEX IF NOT EXISTS agent_collaboration_operation ON events(json_extract(data,'$.key')) WHERE type='agent.collaboration.operation';
					CREATE INDEX IF NOT EXISTS agent_question_links_request ON agent_question_links(request_id);
					CREATE INDEX IF NOT EXISTS agent_question_links_activation ON agent_question_links(activation_id);
					CREATE INDEX IF NOT EXISTS agent_artifacts_kept ON agent_artifacts(id) WHERE state<>'trashed';
					CREATE INDEX IF NOT EXISTS agent_artifacts_sealed ON agent_artifacts(sealed_name);
					CREATE INDEX IF NOT EXISTS agent_stages_bound ON agent_artifact_stages(json_extract(data,'$.sourceBinding.convId')) WHERE state IN ('awaiting_transfer_authority','ready','staging','staged');
					CREATE INDEX IF NOT EXISTS agent_stages_input ON agent_artifact_stages(source_input_id);
					CREATE INDEX IF NOT EXISTS agent_stages_request ON agent_artifact_stages(origin_request_id);
					CREATE INDEX IF NOT EXISTS agent_stages_grant ON agent_artifact_stages(json_extract(data,'$.source.grantId'));
					CREATE INDEX IF NOT EXISTS agent_stages_source ON agent_artifact_stages(json_extract(data,'$.source.artifactId'));
					CREATE INDEX IF NOT EXISTS agent_reader_request ON events(json_extract(data,'$.grant.requestId')) WHERE type='agent.collaboration.reader';
					CREATE INDEX IF NOT EXISTS agent_reader_activation ON events(json_extract(data,'$.binding.activationId')) WHERE type='agent.collaboration.reader';
					CREATE INDEX IF NOT EXISTS decisions_collaboration ON decisions(command_id) WHERE status='submitted';
					CREATE INDEX IF NOT EXISTS artifact_holds_open ON security_holds(json_extract(data,'$.readScope.granteeConv'))
						WHERE json_extract(data,'$.source')='collaboration_artifact' AND json_extract(data,'$.continuation.releaseReceiptId') IS NULL AND json_extract(data,'$.state')<>'invalidated';
					CREATE INDEX IF NOT EXISTS artifact_holds_moving ON security_holds(json_extract(data,'$.resourceRef.artifactId')) WHERE json_extract(data,'$.continuation.state') IN ('queued','dispatched','unknown');
					CREATE INDEX IF NOT EXISTS artifact_holds_read ON security_holds(json_extract(data,'$.readOperationId'));
					CREATE INDEX IF NOT EXISTS artifact_holds_grant ON security_holds(json_extract(data,'$.readScope.artifactGrantId'));
					CREATE INDEX IF NOT EXISTS artifact_holds_activation ON security_holds(json_extract(data,'$.readScope.activationId'));
					CREATE INDEX IF NOT EXISTS artifact_holds_continuation ON security_holds(json_extract(data,'$.continuation.id'));
				`);
				// An index built with an older final-state list is rebuilt; the current list only frees more rows, so it cannot fail.
				const child = this.db.query<{ sql: string }, []>("SELECT sql FROM sqlite_master WHERE type='index' AND name='agent_requests_child'").get();
				if (child && !child.sql.includes(`state NOT IN ${AGENT_REQUEST_FINAL_SQL}`)) {
					this.db.exec(`DROP INDEX agent_requests_child; CREATE UNIQUE INDEX agent_requests_child ON agent_requests(parent_id) WHERE parent_id IS NOT NULL AND state NOT IN ${AGENT_REQUEST_FINAL_SQL}`);
				}
			}).immediate();
			this.attachments.migrate();
		} catch (error) {
			this.db.close();
			throw error;
		}
		this.db.exec("PRAGMA foreign_keys = ON;");
		for (const suffix of ["", "-wal", "-shm"]) {
			const path = join(dataDir, `gateway.sqlite${suffix}`);
			if (existsSync(path)) chmodSync(path, 0o600);
		}
	}

	ensureAgentLifecycle(agentId: string): number {
		this.db.query("INSERT OR IGNORE INTO agent_lifecycle VALUES (?, 1)").run(agentId);
		const row = this.db.query<{ epoch: number }, [string]>("SELECT epoch FROM agent_lifecycle WHERE agent_id=?").get(agentId);
		if (!row) throw new CollaborationStoreError("agent_not_found", 404);
		return row.epoch;
	}

	/** A cancelled request's undispatched inputs are definitely unsent: they close as rejected and never dispatch. */
	private closeQueuedAgentInputs(requestId: string): void {
		for (const row of this.db.query<{ data: string }, [string]>("SELECT data FROM agent_activations WHERE request_id=? AND state='queued'").all(requestId)) {
			const activation: AgentActivation = JSON.parse(row.data);
			if (activation.direction === "reply") continue;
			this.writeAgentActivation({ ...activation, state: "rejected", quiesced: true, revision: activation.revision + 1 }, activation.revision);
		}
	}

	/**
	 * cancel_requested becomes cancelled only when its own executions are quiescent and every child is terminal; the
	 * check then repeats for the parent that waited on it. Anything still uncertain stays cancel_requested.
	 */
	private settleCancelledAgentRequest(requestId: string): void {
		let current = this.getAgentRequest(requestId);
		while (current && current.state === "cancel_requested") {
			const id = current.id;
			const running = this.db.query<{ data: string }, []>("SELECT data FROM agent_activations INDEXED BY agent_activations_running WHERE state NOT IN ('queued','rejected') AND quiesced=0").all()
				.some(row => this.agentExecutionRequest(JSON.parse(row.data) as AgentActivation)?.id === id);
			if (running || this.db.query(`SELECT id FROM agent_requests WHERE parent_id=? AND state NOT IN ${AGENT_REQUEST_FINAL_SQL}`).get(id)) return;
			this.replyWithoutResult(this.writeAgentRequest({ ...current, state: "cancelled", revision: current.revision + 1 }, current.revision), current.cancelReason ?? "cancelled");
			current = current.parentId ? this.getAgentRequest(current.parentId) : null;
		}
	}

	/** Executions to interrupt cooperatively for requests left in cancel_requested: conversation and activation of each. */
	cancelRequestedExecutions(): readonly { readonly conv: string; readonly activationId: string }[] {
		return this.db.query<{ data: string }, []>("SELECT data FROM agent_activations INDEXED BY agent_activations_running WHERE state<>'unknown' AND state NOT IN ('queued','rejected') AND quiesced=0").all()
			.map(row => JSON.parse(row.data) as AgentActivation)
			.filter(activation => this.agentExecutionRequest(activation)?.state === "cancel_requested")
			.map(activation => ({ conv: activation.targetConv, activationId: activation.id }));
	}

	/** Delete waits while the conversation owes or holds collaboration work: open requests, undelivered inputs or uncertain runs. */
	agentCollaborationBusy(convId: string): boolean {
		return this.db.query(`SELECT 1 FROM agent_requests WHERE requester_conv=?1 AND state IN ${AGENT_REQUEST_OPEN_SQL}
			UNION ALL SELECT 1 FROM agent_requests WHERE target_conv=?1 AND state IN ${AGENT_REQUEST_OPEN_SQL}
			UNION ALL SELECT 1 FROM agent_activations WHERE target_conv=?1 AND state='queued' AND quiesced=0
			UNION ALL SELECT 1 FROM agent_activations WHERE target_conv=?1 AND quiesced=0 AND state NOT IN ('queued','rejected') LIMIT 1`).get(convId) !== null;
	}

	/**
	 * After the native connection was lost, an input that crossed the RPC boundary without consumption evidence is
	 * uncertain. It is never replayed: the activation becomes unknown and its request unresolved_delivery, which only an
	 * evidence recheck may resolve.
	 */
	markUncertainAgentDeliveries(): number {
		return this.db.transaction(() => {
			let marked = 0;
			for (const row of this.db.query<{ data: string }, []>("SELECT data FROM agent_activations INDEXED BY agent_activations_running WHERE state IN ('attempted','acknowledged') AND state NOT IN ('queued','rejected') AND quiesced=0").all()) {
				const activation: AgentActivation = JSON.parse(row.data);
				this.writeAgentActivation({ ...activation, state: "unknown", revision: activation.revision + 1 }, activation.revision);
				const request = this.agentExecutionRequest(activation) ?? this.getAgentRequest(activation.requestId);
				if (request && !agentRequestTerminal(request.state) && request.state !== "cancel_requested") {
					this.writeAgentRequest({ ...request, state: "unresolved_delivery", revision: request.revision + 1 }, request.revision);
				}
				this.appendEvent(activation.targetConv, "agent.collaboration.delivery_unknown", { activationId: activation.id, requestId: request?.id ?? null });
				marked += 1;
			}
			return marked;
		}).immediate();
	}

	advanceAgentLifecycle(agentId: string, expectedEpoch: number): number {
		if (this.db.query("UPDATE agent_lifecycle SET epoch=epoch+1 WHERE agent_id=? AND epoch=?").run(agentId, expectedEpoch).changes !== 1) {
			throw new CollaborationStoreError("lifecycle_conflict");
		}
		return expectedEpoch + 1;
	}

	/** The Hub records its current binding, not a model-supplied identity. No session is opened here. */
	recordAgentBinding(binding: CollaborationBinding): void {
		this.db.transaction(() => {
			const current = this.agentBinding(binding.convId);
			const conv = this.getConversation(binding.convId);
			if (!conv || conv.threadId !== binding.sessionPath || (conv.agentId ?? null) !== binding.agentId ||
				(current && current.ownerInputRevision > binding.ownerInputRevision)) throw new CollaborationStoreError("binding_conflict");
			if (binding.agentId !== null && this.ensureAgentLifecycle(binding.agentId) !== binding.lifecycleEpoch) throw new CollaborationStoreError("lifecycle_conflict");
			if (current && isDeepStrictEqual(current, binding)) return;
			if (current) {
				if (current.activationId !== null && binding.activationId === null && binding.ownerInputRevision > current.ownerInputRevision) {
					const activation = this.getAgentActivation(current.activationId);
					const request = activation && this.agentExecutionRequest(activation);
					// Q1 (operator decision): a request held on its own 294 card is parked, not ended; the owner's allow resumes it after this turn.
					if (request && !agentRequestTerminal(request.state) && request.state !== "cancel_requested" && !this.agentRequestHeldOnPermission(request.id)) {
						this.replyWithoutResult(this.writeAgentRequest({ ...request, state: "interrupted", revision: request.revision + 1 }, request.revision), "owner_input");
					}
					// F3: a deny or cancel already queued for the parked request ends it now, whichever came first (the owner's input or the answer).
					else if (request) this.endRefusedParkedContinuation(request);
				}
				for (const row of this.db.query<{ data: string }, [string]>(`SELECT data FROM security_holds INDEXED BY artifact_holds_open WHERE json_extract(data,'$.source')='collaboration_artifact'
				AND json_extract(data,'$.continuation.releaseReceiptId') IS NULL AND json_extract(data,'$.state')<>'invalidated' AND json_extract(data,'$.readScope.granteeConv')=?`).all(binding.convId)) {
					const hold: ArtifactSecurityHold = JSON.parse(row.data);
					const intendedRead = binding.readContinuationId === hold.continuation.id && hold.continuation.state === "queued" &&
						binding.ownerInputRevision === hold.continuation.originOwnerInputRevision;
					if (!intendedRead && hold.continuation.releaseReceiptId === null && hold.state !== "invalidated") {
						this.writeArtifactHold({ ...hold, revision: hold.revision + 1, state: "invalidated", invalidationReason: "binding_changed",
							continuation: { ...hold.continuation, state: "invalidated" } });
					}
				}
				for (const row of this.db.query<{ data: string }, [string]>("SELECT data FROM agent_artifact_stages WHERE json_extract(data,'$.sourceBinding.convId')=? AND state IN ('awaiting_transfer_authority','ready','staging','staged')").all(binding.convId)) {
					const stage: AgentArtifactStage = JSON.parse(row.data);
					if (stage.artifactId && this.agentArtifact(stage.artifactId)?.requestId !== null) continue;
					// Todo 23: the stage this binding's continuation resumes stays usable across that continuation's own bind.
					if (binding.stageContinuationId === stage.continuationId) continue;
					this.db.query("UPDATE agent_artifact_stages SET data=? WHERE transfer_id=?").run(JSON.stringify({ ...stage,
						state: stage.state === "staging" ? "unknown" : "invalidated", revision: stage.revision + 1, errorCode: "binding_changed" }), stage.transferId);
				}
			}
			this.appendEvent(binding.convId, "agent.collaboration.binding", binding);
		}).immediate();
	}

	agentBinding(conv: string): CollaborationBinding | null {
		const row = this.db.query<{ data: string }, [string]>("SELECT data FROM events WHERE conv=? AND type='agent.collaboration.binding' ORDER BY seq DESC LIMIT 1").get(conv);
		return row ? JSON.parse(row.data) : null;
	}

	private assertAgentBinding(binding: CollaborationBinding): void {
		if (!isDeepStrictEqual(this.agentBinding(binding.convId), binding) || this.getConversation(binding.convId)?.threadId !== binding.sessionPath) throw new CollaborationStoreError("binding_conflict");
		if (binding.agentId !== null && this.ensureAgentLifecycle(binding.agentId) !== binding.lifecycleEpoch) throw new CollaborationStoreError("lifecycle_conflict");
	}

	private agentTarget(agentId: string): CollaborationTarget {
		const conv = this.db.query<{ id: string }, [string]>("SELECT id FROM conversations WHERE agent_id=? AND hidden=0").get(agentId);
		if (!conv) throw new CollaborationStoreError("agent_not_found", 404);
		return { agentId, convId: conv.id, lifecycleEpoch: this.ensureAgentLifecycle(agentId) };
	}

	private checkAgentAccess(gate: CollaborationGate, binding: CollaborationBinding, target: CollaborationTarget): number | undefined {
		this.assertAgentBinding(binding);
		if (!isDeepStrictEqual(this.agentTarget(target.agentId), target)) throw new CollaborationStoreError("lifecycle_conflict");
		gate.assertAccess(this.db, binding, target);
		switch (gate.mode) {
			case "standalone": return undefined;
			case "authority": {
				for (const actor of [target, ...(binding.agentId === null ? [] : [{ ...binding, agentId: binding.agentId }])]) {
					const access = gate.access(this.db, actor.agentId);
					if (access.accessState !== "open") throw new CollaborationStoreError("agent_access_blocked", 403);
					if (access.lifecycleEpoch !== actor.lifecycleEpoch) throw new CollaborationStoreError("lifecycle_conflict");
				}
				return gate.access(this.db, target.agentId).authorityEpoch;
			}
			default: return collaborationNever(gate);
		}
	}

	getAgentRequest(id: string): AgentRequest | null {
		const row = this.db.query<{ data: string }, [string]>("SELECT data FROM agent_requests WHERE id=?").get(id);
		return row ? JSON.parse(row.data) : null;
	}

	getAgentActivation(id: string): AgentActivation | null {
		const row = this.db.query<{ data: string }, [string]>("SELECT data FROM agent_activations WHERE id=?").get(id);
		return row ? JSON.parse(row.data) : null;
	}

	agentActivations(requestId: string): AgentActivation[] {
		return this.db.query<{ data: string }, [string]>("SELECT data FROM agent_activations WHERE request_id=? ORDER BY ordinal").all(requestId).map(row => JSON.parse(row.data));
	}

	/** Durable FIFO, excluding only requests whose own dependency is blocked. */
	nextAgentInput(conv: string): { readonly activation: AgentActivation; readonly request: AgentRequest } | null {
		const rows = this.db.query<{ data: string }, [string]>(
			"SELECT data FROM agent_activations WHERE target_conv=? AND state='queued' ORDER BY json_extract(data,'$.inputSeq'),id").all(conv);
		for (const row of rows) {
			const activation: AgentActivation = JSON.parse(row.data);
			const request = this.getAgentRequest(activation.requestId);
			const execution = this.agentExecutionRequest(activation);
			// A reply reports its child's final state, cancelled included; only its execution (the parent) can stop it.
			if (!request || (activation.direction !== "reply" && (request.state === "cancel_requested" || request.state === "cancelled")) ||
				this.agentRequestBlocked(request.id) || (activation.direction === "request" && request.state !== "queued") ||
				(execution && (agentRequestTerminal(execution.state) || execution.state === "cancel_requested" || this.agentRequestBlocked(execution.id)))) continue;
			return { activation, request };
		}
		return null;
	}

	/** A definite pre-dispatch denial is not unknown delivery and must not block independent FIFO work. */
	rejectQueuedAgentInput(activationId: string, code: string): void {
		this.db.transaction(() => {
			const activation = this.getAgentActivation(activationId);
			if (!activation || activation.state !== "queued") return;
			this.writeAgentActivation({ ...activation, state: "rejected", quiesced: true, revision: activation.revision + 1 }, activation.revision);
			const request = this.agentExecutionRequest(activation);
			if (request && !agentRequestTerminal(request.state) && request.state !== "cancel_requested") this.refuseAgentRequest(request, code);
			this.appendEvent(activation.targetConv, "agent.collaboration.rejected", { activationId, code });
		}).immediate();
	}

	/** A definite refusal ends the request without a result and tells its requester (version_conflict keeps its own state). */
	private refuseAgentRequest(request: AgentRequest, code: string): void {
		this.replyWithoutResult(this.writeAgentRequest({ ...request, state: code === "version_conflict" ? "version_conflict" : "interrupted", revision: request.revision + 1 }, request.revision), code);
	}

	/** The binding, claim and common input journal cross one writer boundary before the RPC write. */
	admitAgentInput(input: { readonly activationId: string; readonly activationRevision: number; readonly requestRevision: number;
		readonly previousBinding: CollaborationBinding | null; readonly wireMessage: string; readonly nativeIdentity: boolean }, binding: CollaborationBinding, gate: CollaborationGate): StoredEvent {
		return this.db.transaction(() => {
			const next = this.nextAgentInput(binding.convId);
			if (!next || next.activation.id !== input.activationId || next.activation.revision !== input.activationRevision ||
				next.request.revision !== input.requestRevision) throw new CollaborationStoreError("activation_revision_conflict");
			if (!isDeepStrictEqual(this.agentBinding(binding.convId), input.previousBinding)) throw new CollaborationStoreError("binding_conflict");
			if (this.lastSeq(binding.convId, "message.user") !== binding.ownerInputRevision ||
				this.pendingMainUsers(binding.convId).length > 0 || this.mainTurn(binding.convId)) throw new CollaborationStoreError("conversation_busy");
			const queued = this.getEvent(next.activation.inputSeq);
			if (!queued) throw new CollaborationStoreError("input_source_missing");
			const intent: CollaborationIntent = JSON.parse(JSON.stringify(queued.data));
			// F5: a stage continuation id binds only that stage's own continuation input, never another request's input.
			if (binding.stageContinuationId !== undefined && intent.origin !== "collaboration_stage") throw new CollaborationStoreError("input_source_mismatch");
			switch (intent.origin) {
				case "agent_tool_permission": {
					// Q1: an owner input since the asking execution parks it; the busy check above admits this continuation only after that
					// owner turn settled, and the stored outcome is re-read against the asking execution's own binding.
					const original = this.getAgentActivation(intent.outcome.blockedActivationId)?.binding;
					if (!original) throw new CollaborationStoreError("permission_outcome_conflict");
					this.assertCollaborationPermission(intent.outcome, original, gate);
					break;
				}
				case "collaboration_stage": {
					// The intent was written from this stage; the new input's binding must name it, and the outcome is re-read now.
					const stage = this.agentStage(intent.transferId);
					if (!stage || binding.stageContinuationId !== stage.continuationId) throw new CollaborationStoreError("input_source_mismatch");
					this.assertCollaborationStage(stage, gate);
					break;
				}
				case "agent_collaboration": case "collaboration_artifact_read": break;
				default: return collaborationNever(intent);
			}
			this.recordAgentBinding(binding);
			const activation = this.claimAgentActivation({ activationId: next.activation.id, expectedRevision: input.activationRevision,
				requestRevision: input.requestRevision }, binding, gate);
			let source: MainInputSource;
			switch (intent.origin) {
				case "agent_collaboration": source = { origin: intent.origin, input_ref: { request_id: intent.requestId,
					activation_id: activation.id, direction: intent.direction, message_seq: intent.messageSeq } }; break;
				case "agent_tool_permission": source = { origin: intent.origin, input_ref: { ...intent.outcome, activation_id: activation.id } }; break;
				case "collaboration_stage": source = { origin: intent.origin, input_ref: { transferId: intent.transferId, continuationId: intent.continuationId, activation_id: activation.id } }; break;
				case "collaboration_artifact_read": throw new CollaborationStoreError("input_source_mismatch");
				default: return collaborationNever(intent);
			}
			const journal = this.appendEvent(binding.convId, "main.input", { ...source, session_path: binding.sessionPath,
				handoff: null, input_id: activation.inputId, wire_message: input.wireMessage, native_identity: input.nativeIdentity });
			this.appendEvent(binding.convId, "agent.collaboration.admitted", { activationId: activation.id, intentSeq: activation.inputSeq, inputSeq: journal.seq });
			this.writeAgentActivation({ ...activation, inputSeq: journal.seq, revision: activation.revision + 1 }, activation.revision);
			return journal;
		}).immediate();
	}

	/** Delivery correlation stays on the child; a reply executes only its parent, never that completed child. */
	private agentExecutionRequest(activation: AgentActivation): AgentRequest | null {
		const correlated = this.getAgentRequest(activation.requestId);
		if (!correlated) throw new CollaborationStoreError("request_not_found", 404);
		switch (activation.direction) {
			case "request": case "owner_answer": return correlated;
			case "reply": return correlated.parentId === null ? null : this.getAgentRequest(correlated.parentId);
			default: return collaborationNever(activation.direction);
		}
	}

	private agentOperation<T>(key: string, payload: unknown): T | null {
		const row = this.db.query<{ data: string }, [string]>("SELECT data FROM events WHERE type='agent.collaboration.operation' AND json_extract(data,'$.key')=?").get(key);
		if (!row) return null;
		const operation: { payloadSha: string; receipt: T } = JSON.parse(row.data);
		if (operation.payloadSha !== collaborationDigest(payload)) throw new CollaborationStoreError("submission_conflict");
		return operation.receipt;
	}

	private saveAgentOperation<T>(conv: string, operation: { readonly key: string; readonly payload: unknown; readonly receipt: T }): T {
		this.appendEvent(conv, "agent.collaboration.operation", { key: operation.key, payloadSha: collaborationDigest(operation.payload), receipt: operation.receipt });
		return operation.receipt;
	}

	private writeAgentRequest(request: AgentRequest, expectedRevision: number): AgentRequest {
		if (this.db.query("UPDATE agent_requests SET data=? WHERE id=? AND revision=?").run(JSON.stringify(request), request.id, expectedRevision).changes !== 1) throw new CollaborationStoreError("request_revision_conflict");
		this.queueCollaborationEvent(this.appendEvent(request.requesterConv, "agent.collaboration.status", { requestId: request.id, state: request.state, revision: request.revision }));
		// Todo 23 (F10): however a request became final (Stop, a refusal, a cancel), its pending 294 cards close with it.
		if (agentRequestTerminal(request.state)) this.toolPermissions.closeCollaborationCards(request.id);
		return request;
	}

	/**
	 * F3 D1: the stored collaboration events an open page must see as they happen - every request state change (the
	 * requester's `agent.collaboration.status`) and the two reply messages of a committed result - wait here for the Hub's
	 * publication. The Hub takes them at its own points (admission, result finalization, the reply wake) and, through
	 * onCollaborationEvents, one microtask after any other transaction, so no caller has to know which Store write moved a
	 * request. The microtask runs after the transaction ended: a rolled-back write leaves no event to publish.
	 */
	private readonly collaborationOutbox = new Set<number>();
	private collaborationFlushPending = false;
	/** Set by the Hub; called once per tick after transactions queued collaboration events. close() clears it. */
	onCollaborationEvents: (() => void) | null = null;

	private queueCollaborationEvent(event: StoredEvent): void {
		this.collaborationOutbox.add(event.seq);
		this.scheduleCollaborationFlush();
	}

	private scheduleCollaborationFlush(): void {
		if (this.collaborationFlushPending) return;
		this.collaborationFlushPending = true;
		queueMicrotask(() => {
			this.collaborationFlushPending = false;
			this.onCollaborationEvents?.();
		});
	}

	/** The queued status and reply events, oldest first, each once; one whose transaction rolled back is gone. close() empties the queue. */
	takeCollaborationEvents(): StoredEvent[] {
		const seqs = [...this.collaborationOutbox].sort((a, b) => a - b);
		this.collaborationOutbox.clear();
		return seqs.flatMap(seq => {
			const event = this.getEvent(seq);
			return event && (event.type === "agent.collaboration.status" || event.type === "message.collaboration") ? [event] : [];
		});
	}

	/**
	 * A request that became final without a result still reaches its requester once, on the same reply path as a result:
	 * its final state and reason, never text or files. A parent that is itself final or being cancelled gets nothing.
	 */
	private replyWithoutResult(request: AgentRequest, reason: string): void {
		const parent = request.parentId === null ? null : this.getAgentRequest(request.parentId);
		if (parent && (agentRequestTerminal(parent.state) || parent.state === "cancel_requested")) return;
		const message = this.appendEvent(request.requesterConv, "agent.collaboration.final_reply", { requestId: request.id, rootId: request.rootId,
			direction: "reply", trust: "delegated", state: request.state, reason, resultId: null, manifest: [] });
		this.newAgentActivation(request, "reply", message.seq);
		this.finalReplyOutbox.add(message.seq);
	}

	private finalReplyOutbox = new Set<number>();

	/** G19: reply activations whose consumption was just proven; the Hub copies their result files into the receiving agent's knowledge. */
	private readonly materializationOutbox = new Set<string>();

	/** G19: the reply activations queued since the last call, each once. close() empties the queue. */
	takeAgentMaterializations(): string[] {
		const ids = [...this.materializationOutbox];
		this.materializationOutbox.clear();
		return ids;
	}

	/** G19: the copy record of one artifact in one receiving conversation: none, an unfinished claim, or the materialized copy. */
	agentMaterialization(convId: string, artifactId: string): { readonly state: "none" | "unfinished" } | { readonly state: "materialized"; readonly data: unknown } {
		const row = this.db.query<{ type: string; data: string }, [string, string]>(`SELECT type, data FROM events WHERE conv=? AND type IN ('agent.collaboration.materializing','agent.collaboration.materialized')
			AND json_extract(data,'$.artifactId')=? ORDER BY seq DESC LIMIT 1`).get(convId, artifactId);
		if (!row) return { state: "none" };
		return row.type === "agent.collaboration.materialized" ? { state: "materialized", data: JSON.parse(row.data) } : { state: "unfinished" };
	}

	/**
	 * G19: claims the one copy of an artifact for a receiving conversation before any file is written. False when a claim or copy
	 * already exists, so a repeat never writes a second file; a claim whose copy never got its record (a crash between the write and
	 * the record) stays unfinished and is never written again.
	 */
	claimAgentMaterialization(convId: string, artifactId: string): boolean {
		return this.db.transaction(() => {
			if (this.agentMaterialization(convId, artifactId).state !== "none") return false;
			this.appendEvent(convId, "agent.collaboration.materializing", { artifactId });
			return true;
		}).immediate();
	}

	/** Todo 23 (F11): whether a result-less final reply waits for the Hub's wake. */
	finalRepliesQueued(): boolean {
		return this.finalReplyOutbox.size > 0;
	}

	/**
	 * F4-2 (C-4): the result-less final replies appended since the last call, oldest first, each once; every path that appends
	 * one then wakes the replies, where the Hub sends their fallback notices. A reply whose transaction rolled back is gone.
	 */
	takeFinalReplies(): StoredEvent[] {
		const seqs = [...this.finalReplyOutbox].sort((a, b) => a - b);
		this.finalReplyOutbox.clear();
		return seqs.flatMap(seq => {
			const event = this.getEvent(seq);
			return event?.type === "agent.collaboration.final_reply" ? [event] : [];
		});
	}

	/** Conversations owed a queued reply; dispatch itself keeps the owner's turns first. */
	queuedAgentReplyConvs(): string[] {
		return this.db.query<{ conv: string }, []>("SELECT DISTINCT target_conv conv FROM agent_activations INDEXED BY agent_activations_queued WHERE state='queued' AND direction='reply'").all().map(row => row.conv);
	}

	private writeAgentActivation(activation: AgentActivation, expectedRevision: number): AgentActivation {
		if (this.db.query("UPDATE agent_activations SET data=? WHERE id=? AND revision=?").run(JSON.stringify(activation), activation.id, expectedRevision).changes !== 1) throw new CollaborationStoreError("activation_revision_conflict");
		return activation;
	}

	private newAgentActivation(request: AgentRequest, direction: AgentActivation["direction"], source: number | { readonly seq: number }): AgentActivation {
		const id = crypto.randomUUID();
		const targetConv = direction === "reply" ? request.requesterConv : request.targetConv;
		const ordinal = this.db.query<{ n: number }, [string, string]>("SELECT COALESCE(max(ordinal),0)+1 n FROM agent_activations WHERE request_id=? AND direction=?").get(request.id, direction)?.n ?? 1;
		const input = typeof source === "number" ? this.appendEvent(targetConv, "agent.collaboration.input", {
			origin: "agent_collaboration", requestId: request.id, activationId: id, direction, messageSeq: source } satisfies CollaborationIntent) : source;
		const activation: AgentActivation = { id, requestId: request.id, direction, ordinal, inputId: crypto.randomUUID(), inputSeq: input.seq, targetConv, binding: null, state: "queued", revision: 1, consumedEntry: null, quiesced: false };
		this.db.query("INSERT INTO agent_activations(id,data) VALUES (?,?)").run(id, JSON.stringify(activation));
		return activation;
	}

	acceptAgentRequest(input: AgentRequestInput, binding: CollaborationBinding, gate: CollaborationGate): AgentReceipt {
		return this.db.transaction(() => {
			if (binding.readContinuationId !== undefined) throw new CollaborationStoreError("read_only_continuation", 403);
			if (!input.toolCallId || !input.text.trim() || !["task", "question"].includes(input.kind) ||
				new Set(input.files).size !== input.files.length) throw new CollaborationStoreError("invalid_request", 400);
			if (Buffer.byteLength(input.text) > 65536 || input.files.length > 10) throw new CollaborationStoreError("request_too_large", 413);
			const key = JSON.stringify([binding.durableSessionId, input.toolCallId, "request"]);
			const payload = { ...input, text: input.text.trim(), files: [...input.files].sort() };
			const operationPayload = { payload, source: binding.convId, activationId: binding.activationId };
			const prior = this.agentOperation<AgentReceipt>(key, operationPayload);
			if (prior) return prior;
			const target = this.agentTarget(input.targetAgentId);
			const authorityEpoch = this.checkAgentAccess(gate, binding, target);
			if (binding.agentId !== null && input.kind !== "question") throw new CollaborationStoreError("agent_question_only", 403);
			if (binding.agentId === target.agentId) throw new CollaborationStoreError("cycle_detected");
			let parent: AgentRequest | null = null;
			if (binding.activationId !== null) {
				const active = this.getAgentActivation(binding.activationId);
				if (!active || active.state !== "consumed" || !isDeepStrictEqual(active.binding, binding)) throw new CollaborationStoreError("parent_conflict");
				parent = this.agentExecutionRequest(active);
				if (!parent || parent.targetConv !== binding.convId || binding.lifecycleEpoch !== parent.targetLifecycleEpoch ||
					!["running", "waiting_peer"].includes(parent.state) || this.agentRequestBlocked(parent.id)) throw new CollaborationStoreError("parent_conflict");
				const ancestors = this.db.query<{ requester_agent: string | null; target_agent: string }, [string]>(`
					WITH RECURSIVE ancestry AS (SELECT * FROM agent_requests WHERE id=? UNION ALL SELECT p.* FROM agent_requests p JOIN ancestry c ON c.parent_id=p.id)
					SELECT requester_agent,target_agent FROM ancestry`).all(parent.id);
				if (ancestors.some(row => row.requester_agent === target.agentId || row.target_agent === target.agentId)) throw new CollaborationStoreError("cycle_detected");
			}
			const id = crypto.randomUUID();
			const rootId = parent?.rootId ?? id;
			const artifacts = input.files.map(artifactId => this.agentArtifact(artifactId));
			if (artifacts.some(artifact => artifact === null)) throw new CollaborationStoreError("artifact_not_found", 404);
			const digests = artifacts.map(artifact => artifact?.sha256).sort();
			const fingerprint = collaborationDigest([rootId, target.agentId, input.kind, input.text.normalize("NFC").replace(/\r\n/g, "\n").trim(), digests]);
			const duplicateRow = this.db.query<{ data: string }, [string]>("SELECT data FROM agent_requests WHERE fingerprint=? ORDER BY created_at DESC LIMIT 1").get(fingerprint);
			if (duplicateRow) {
				const duplicate: AgentRequest = JSON.parse(duplicateRow.data);
				if (!agentRequestRetryable(duplicate.state)) return this.saveAgentOperation(binding.convId, { key, payload: operationPayload, receipt: { requestId: duplicate.id, state: duplicate.state, revision: duplicate.revision } });
				if (binding.agentId !== null || input.retryOf !== duplicate.id) throw new CollaborationStoreError("semantic_retry_required");
			}
			if (input.retryOf) {
				const original = this.getAgentRequest(input.retryOf);
				if (binding.agentId !== null || !original || !agentRequestRetryable(original.state) || original.requesterConv !== binding.convId) throw new CollaborationStoreError("invalid_retry");
			}
			if (parent && this.db.query(`SELECT id FROM agent_requests WHERE parent_id=? AND state NOT IN ${AGENT_REQUEST_FINAL_SQL}`).get(parent.id)) throw new CollaborationStoreError("unfinished_child");
			const request: AgentRequest = { id, rootId, parentId: parent?.id ?? null, requesterConv: binding.convId, requesterAgent: binding.agentId, targetConv: target.convId, targetAgent: target.agentId,
				requesterLifecycleEpoch: binding.lifecycleEpoch, targetLifecycleEpoch: target.lifecycleEpoch,
				...(authorityEpoch === undefined ? {} : { recipientAuthorityEpoch: authorityEpoch }),
				...(gate.mode === "authority" && binding.agentId !== null ? { requesterAuthorityEpoch: gate.access(this.db, binding.agentId).authorityEpoch } : {}),
				kind: input.kind, payload, payloadSha: collaborationDigest({ payload, parentId: parent?.id ?? null, rootId, digests }), submissionKey: key, fingerprint, state: "queued", revision: 1, createdAt: new Date().toISOString(), resultId: null, cancelReason: null };
			for (const artifact of artifacts) {
				if (!artifact || artifact.state !== "staged" || artifact.requestId !== null || artifact.producerConv !== binding.convId) throw new CollaborationStoreError("artifact_already_bound");
				const stage = this.agentStageByOperation(artifact.stageOperationKey);
				if (!stage || stage.state !== "staged" || stage.artifactId !== artifact.id || stage.target.convId !== target.convId || artifact.sha256 !== this.stageDigest(stage)) throw new CollaborationStoreError("transfer_scope_changed");
				this.assertAgentStage(stage, gate);
			}
			this.db.query("INSERT INTO agent_requests(id,data) VALUES (?,?)").run(id, JSON.stringify(request));
			for (const artifact of artifacts) {
				if (!artifact) throw new CollaborationStoreError("artifact_not_found", 404);
				const committed: AgentArtifact = { ...artifact, requestId: id, state: "committed", provenance: { ...artifact.provenance, requestId: id, rootId } };
				this.db.query("UPDATE agent_artifacts SET data=? WHERE id=? AND request_id IS NULL").run(JSON.stringify(committed), artifact.id);
				this.createAgentGrant(committed, { convId: target.convId, lifecycleEpoch: target.lifecycleEpoch, authorityEpoch });
			}
			const data = { requestId: id, rootId, direction: "request", text: payload.text, files: input.files, trust: "delegated",
				src: { channel: "gateway", adapter: "agent-collaboration" }, actor: { kind: binding.agentId === null ? "main" : "agent", id: binding.agentId } };
			this.appendEvent(binding.convId, "message.collaboration", { ...data, outgoing: true });
			const message = this.appendEvent(target.convId, "message.collaboration", { ...data, outgoing: false });
			this.newAgentActivation(request, "request", message.seq);
			if (parent) this.writeAgentRequest({ ...parent, state: "waiting_peer", revision: parent.revision + 1 }, parent.revision);
			const receipt = this.saveAgentOperation(binding.convId, { key, payload: operationPayload, receipt: { requestId: id, state: request.state, revision: request.revision } });
			testCrashPoint("collaboration.admission.before-commit");
			return receipt;
		}).immediate();
	}

	agentArtifact(id: string): AgentArtifact | null {
		const row = this.db.query<{ data: string }, [string]>("SELECT data FROM agent_artifacts WHERE id=?").get(id);
		return row ? JSON.parse(row.data) : null;
	}

	agentGrant(id: string): ArtifactGrant | null {
		const row = this.db.query<{ data: string }, [string]>("SELECT data FROM agent_artifact_grants WHERE grant_id=?").get(id);
		return row ? JSON.parse(row.data) : null;
	}

	agentStage(transferId: string): AgentArtifactStage | null {
		const row = this.db.query<{ data: string }, [string]>("SELECT data FROM agent_artifact_stages WHERE transfer_id=?").get(transferId);
		return row ? JSON.parse(row.data) : null;
	}

	private agentStageByOperation(operationKey: string): AgentArtifactStage | null {
		const row = this.db.query<{ data: string }, [string]>("SELECT data FROM agent_artifact_stages WHERE operation_key=?").get(operationKey);
		return row ? JSON.parse(row.data) : null;
	}

	private stageDigest(stage: AgentArtifactStage): string {
		switch (stage.source.kind) {
			case "agent_path": case "artifact": return stage.source.sha256;
			case "attachment": return stage.source.origin.originalSha256;
			default: return collaborationNever(stage.source);
		}
	}

	private assertAgentStage(stage: AgentArtifactStage, gate: CollaborationGate): void {
		// Todo 23: in the stage's own continuation the current binding is that continuation's (recordAgentBinding keeps its session and lifecycle).
		const current = this.agentBinding(stage.sourceBinding.convId);
		const actor = current?.stageContinuationId === stage.continuationId ? current : stage.sourceBinding;
		const targetEpoch = this.checkAgentAccess(gate, actor, stage.target);
		if (stage.targetAuthorityEpoch !== targetEpoch || (gate.mode === "authority" && stage.sourceBinding.agentId !== null &&
			stage.sourceAuthorityEpoch !== gate.access(this.db, stage.sourceBinding.agentId).authorityEpoch)) throw new CollaborationStoreError("authority_epoch_mismatch");
		if (stage.originRequestId !== null) {
			const request = this.getAgentRequest(stage.originRequestId);
			if (!request || agentRequestTerminal(request.state) || request.state === "cancel_requested" ||
				this.agentRequestBlocked(request.id, stage.decisionId ?? "")) throw new CollaborationStoreError("transfer_scope_changed");
		}
		if (stage.sourceBinding.activationId !== null) {
			const activation = this.getAgentActivation(stage.sourceBinding.activationId);
			if (!activation || activation.state !== "consumed" || !isDeepStrictEqual(activation.binding, stage.sourceBinding) ||
				this.agentExecutionRequest(activation)?.id !== (stage.originRequestId ?? undefined)) throw new CollaborationStoreError("transfer_scope_changed");
		}
		switch (stage.source.kind) {
			case "agent_path":
				if (stage.originRequestId !== null && stage.source.path.split(/[\\/]/)[0] === "outputs" &&
					this.deriveOutputLineage(stage.originRequestId).storageClass === "scoped_document") throw new CollaborationStoreError("scoped_path_requires_artifact", 403);
				return;
			case "attachment":
				if (!gate.assertSelectedExportEligible) throw new CollaborationStoreError("attachment_eligibility_unavailable", 503);
				gate.assertSelectedExportEligible(this.db, stage.source.origin);
				break;
			case "artifact": {
				const grant = this.agentGrant(stage.source.grantId);
				const artifact = this.agentArtifact(stage.source.artifactId);
				if (!grant || grant.revoked || !artifact || artifact.state === "trashed") throw new CollaborationStoreError("source_revoked", 410);
				if (grant.requestId !== stage.source.requestId || grant.artifactId !== artifact.id || grant.revision !== stage.source.grantRevision ||
					grant.granteeConv !== stage.sourceBinding.convId || grant.granteeLifecycleEpoch !== stage.sourceBinding.lifecycleEpoch ||
					artifact.sha256 !== stage.source.sha256) throw new CollaborationStoreError("transfer_scope_changed");
				if (gate.mode === "authority" && stage.sourceBinding.agentId !== null &&
					grant.recipientAuthorityEpoch !== gate.access(this.db, stage.sourceBinding.agentId).authorityEpoch) throw new CollaborationStoreError("authority_epoch_mismatch");
				break;
			}
			default: return collaborationNever(stage.source);
		}
		if (stage.state === "awaiting_transfer_authority") return;
		if (!stage.authority || stage.authority.scopeDigest !== stage.scopeDigest) throw new CollaborationStoreError("transfer_authority_required", 403);
		switch (stage.authority.kind) {
			case "owner_decision": {
				const decision = this.getDecision(stage.authority.decisionId);
				if (!decision || decision.revision !== stage.authority.decisionRevision || decision.submissionId !== stage.authority.submissionId ||
					stage.authority.transferId !== stage.transferId || decision.status !== "delivered") throw new CollaborationStoreError("transfer_scope_changed");
				break;
			}
			case "tool_policy":
				if (gate.mode !== "authority" || !gate.assertTransferAuthority) throw new CollaborationStoreError("transfer_authority_unavailable", 503);
				gate.assertTransferAuthority(this.db, stage);
				break;
			default: return collaborationNever(stage.authority);
		}
	}

	beginAgentStage(input: AgentStageInput, binding: CollaborationBinding, gate: CollaborationGate): AgentArtifactStage {
		return this.db.transaction(() => {
			if (binding.readContinuationId !== undefined) throw new CollaborationStoreError("read_only_continuation", 403);
			const payloadSha = collaborationDigest({ input, binding });
			const existing = this.agentStageByOperation(input.operationKey);
			if (existing) {
				if (existing.payloadSha !== payloadSha) throw new CollaborationStoreError("submission_conflict");
				return existing;
			}
			const targetAuthorityEpoch = this.checkAgentAccess(gate, binding, input.target);
			const transferId = input.transferId ?? crypto.randomUUID();
			const scopeDigest = collaborationDigest({ source: input.source, target: input.target, binding, operationKey: input.operationKey, transferId, purpose: "collaboration_attachment_transfer" });
			const needsAuthority = input.source.kind !== "agent_path" && input.authority === null;
			const decision = needsAuthority ? this.createDecision({
				ownerConv: binding.convId, scope: `conv:${binding.convId}`, sourceSessionPath: null, sourceRequestId: transferId,
				method: "confirm", required: true, bindingState: "closed",
				payload: { kind: "collaboration-transfer", purpose: "collaboration_attachment_transfer", transferId, scopeDigest },
			}) : null;
			const origin = binding.activationId === null ? null : this.getAgentActivation(binding.activationId);
			const originRequest = origin === null ? null : this.agentExecutionRequest(origin);
			const stage: AgentArtifactStage = { ...input, transferId, payloadSha, scopeDigest, sourceBinding: binding, originRequestId: originRequest?.id ?? null,
				...(targetAuthorityEpoch === undefined ? {} : { targetAuthorityEpoch }),
				...(gate.mode === "authority" && binding.agentId !== null ? { sourceAuthorityEpoch: gate.access(this.db, binding.agentId).authorityEpoch } : {}),
				decisionId: decision?.id ?? null, decisionRevision: decision?.revision ?? null, continuationId: crypto.randomUUID(),
				state: needsAuthority ? "awaiting_transfer_authority" : "ready", revision: 1, artifactId: null, exportReceipt: null, errorCode: null };
			this.assertAgentStage(stage, gate);
			this.db.query("INSERT INTO agent_artifact_stages(transfer_id,data) VALUES (?,?)").run(transferId, JSON.stringify(stage));
			if (decision) this.db.query("INSERT INTO agent_question_links(decision_id,request_id,activation_id,transfer_id) VALUES (?,?,?,?)").run(decision.id, stage.originRequestId, binding.activationId, transferId);
			return stage;
		}).immediate();
	}

	answerAgentStage(input: { readonly transferId: string; readonly expectedRevision: number; readonly submissionId: string; readonly scopeDigest: string; readonly choice: "allow" | "deny" | "cancel"; readonly ownerPrincipalRef: string }, gate: CollaborationGate): AgentArtifactStage {
		return this.db.transaction(() => {
			const stage = this.agentStage(input.transferId);
			if (!stage || !stage.decisionId) throw new CollaborationStoreError("stage_not_found", 404);
			if (stage.ownerPrincipalRef !== input.ownerPrincipalRef) throw new CollaborationStoreError("owner_mismatch", 403);
			const key = JSON.stringify(["stage-answer", input.ownerPrincipalRef, input.submissionId]);
			const prior = this.agentOperation<AgentArtifactStage>(key, input);
			if (prior) return prior;
			const decision = this.getDecision(stage.decisionId);
			if (!decision || decision.revision !== input.expectedRevision || decision.submissionId !== null ||
				stage.state !== "awaiting_transfer_authority" || stage.scopeDigest !== input.scopeDigest) throw new CollaborationStoreError("transfer_scope_changed");
			this.checkAgentAccess(gate, stage.sourceBinding, stage.target);
			let state: AgentArtifactStage["state"];
			switch (input.choice) {
				case "allow": state = "ready"; break;
				case "deny": state = "denied"; break;
				case "cancel": state = "cancelled"; break;
				default: return collaborationNever(input.choice);
			}
			const decisionRevision = decision.revision + 1;
			const next: AgentArtifactStage = { ...stage, state, revision: stage.revision + 1, decisionRevision,
				authority: input.choice === "allow" ? { kind: "owner_decision", decisionId: decision.id, decisionRevision, submissionId: input.submissionId, scopeDigest: stage.scopeDigest, transferId: stage.transferId } : null,
				errorCode: input.choice === "allow" ? null : input.choice === "deny" ? "transfer_denied" : "transfer_cancelled" };
			this.db.query("UPDATE decisions SET revision=?,submission_id=?,submission_revision=?,submission_mode='answer',answer=?,answer_route='collaboration_stage',status=?,updated_at=? WHERE id=?")
				.run(decisionRevision, input.submissionId, input.expectedRevision, JSON.stringify({ collaborationTransfer: { choice: input.choice, transferId: stage.transferId, scopeDigest: stage.scopeDigest } }), input.choice === "allow" ? "delivered" : "closed", new Date().toISOString(), decision.id);
			// The source's continuation is allocated once by dispatchCollaborationStage when the outcome is final (todo 23).
			if (input.choice === "allow") this.assertAgentStage(next, gate);
			this.db.query("UPDATE agent_artifact_stages SET data=? WHERE transfer_id=? AND revision=?").run(JSON.stringify(next), stage.transferId, stage.revision);
			this.appendEvent(stage.sourceBinding.convId, "decision.operation", { decisionId: decision.id, request: { expectedRevision: input.expectedRevision, submissionId: input.submissionId, mode: "answer", response: { collaborationTransfer: { choice: input.choice, transferId: stage.transferId, scopeDigest: stage.scopeDigest } } }, targetScope: decision.scope, commandId: null, mainInputSeq: null });
			return this.saveAgentOperation(stage.sourceBinding.convId, { key, payload: input, receipt: next });
		}).immediate();
	}

	claimAgentStage(transferId: string, expectedRevision: number, gate: CollaborationGate): AgentArtifactStage {
		return this.db.transaction(() => {
			const stage = this.agentStage(transferId);
			if (!stage || stage.revision !== expectedRevision || stage.state !== "ready") throw new CollaborationStoreError("stage_conflict");
			this.assertAgentStage(stage, gate);
			const next: AgentArtifactStage = { ...stage, revision: stage.revision + 1, state: "staging" };
			this.db.query("UPDATE agent_artifact_stages SET data=? WHERE transfer_id=? AND revision=?").run(JSON.stringify(next), transferId, expectedRevision);
			return next;
		}).immediate();
	}

	sealAgentStage(input: { readonly transferId: string; readonly expectedRevision: number; readonly sha256: string; readonly bytes: number; readonly mediaType: string; readonly name: string; readonly sealedName: string }, gate: CollaborationGate): AgentArtifact {
		return this.db.transaction(() => {
			const stage = this.agentStage(input.transferId);
			if (!stage || stage.state !== "staging" || stage.revision !== input.expectedRevision) throw new CollaborationStoreError("stage_conflict");
			this.assertAgentStage(stage, gate);
			if (!/^[a-f0-9]{64}$/.test(input.sha256) || input.sha256 !== this.stageDigest(stage) ||
				!Number.isSafeInteger(input.bytes) || input.bytes < 0 || input.bytes > 10485760) throw new CollaborationStoreError("artifact_digest_conflict");
			const sourceArtifact = stage.source.kind === "artifact" ? this.agentArtifact(stage.source.artifactId) : null;
			const artifact: AgentArtifact = { id: crypto.randomUUID(), producerConv: stage.sourceBinding.convId, requestId: null, sha256: input.sha256, bytes: input.bytes,
				mediaType: input.mediaType, originalName: input.name, sealedName: input.sealedName, state: "staged", lifecycleEpoch: stage.sourceBinding.lifecycleEpoch,
				storageClass: stage.source.kind === "agent_path" ? "source_copy" : "scoped_document", stageOperationKey: stage.operationKey, stagePayloadSha: stage.payloadSha,
				provenance: { transferId: stage.transferId, transferAuthorityRef: stage.authority, targetAgentId: stage.target.agentId, targetConvId: stage.target.convId, targetLifecycleEpoch: stage.target.lifecycleEpoch,
					sourceInputId: stage.sourceBinding.inputId, sourceActivationId: stage.sourceBinding.activationId, requestId: null, rootId: null,
					...(stage.source.kind === "attachment" ? { originAttachment: stage.source.origin } : {}),
					...(sourceArtifact && stage.source.kind === "artifact" ? { ...sourceArtifact.provenance.originAttachment ? { originAttachment: sourceArtifact.provenance.originAttachment } : {},
						sourceArtifactId: sourceArtifact.id, sourceArtifactGrantRevision: stage.source.grantRevision,
						...(sourceArtifact.provenance.transferId ? { parentTransferId: sourceArtifact.provenance.transferId } : {}) } : {}),
				} };
			this.db.query("INSERT INTO agent_artifacts(id,data) VALUES (?,?)").run(artifact.id, JSON.stringify(artifact));
			const next: AgentArtifactStage = { ...stage, state: "staged", revision: stage.revision + 1, artifactId: artifact.id, exportReceipt: stage.source.kind === "attachment" ? stage.source.origin : null };
			this.db.query("UPDATE agent_artifact_stages SET data=? WHERE transfer_id=? AND revision=?").run(JSON.stringify(next), stage.transferId, stage.revision);
			return artifact;
		}).immediate();
	}

	private createAgentGrant(artifact: AgentArtifact, recipient: { readonly convId: string; readonly lifecycleEpoch: number; readonly authorityEpoch: number | undefined }): ArtifactGrant {
		if (artifact.requestId === null) throw new CollaborationStoreError("artifact_unbound");
		const grant: ArtifactGrant = { grantId: crypto.randomUUID(), artifactId: artifact.id, requestId: artifact.requestId, granteeConv: recipient.convId,
			permission: "read", revoked: false, revision: 1, granteeLifecycleEpoch: recipient.lifecycleEpoch,
			...(recipient.authorityEpoch === undefined ? {} : { recipientAuthorityEpoch: recipient.authorityEpoch }) };
		this.db.query("INSERT INTO agent_artifact_grants(grant_id,data) VALUES (?,?)").run(grant.grantId, JSON.stringify(grant));
		return grant;
	}

	/**
	 * A continuation runs its request again. While an owner answer is still queued for the request, the request keeps waiting for the
	 * owner instead: a turn that ends before that answer is delivered (the asking one, a child's reply, an earlier answer) neither ends
	 * the request nor submits its result (bug 454).
	 */
	private resumeAgentRequest(request: AgentRequest): void {
		const answerQueued = this.agentActivations(request.id).some(row => row.direction === "owner_answer" && row.state === "queued");
		const state = answerQueued ? "waiting_owner" : "running";
		if (request.state !== state) this.writeAgentRequest({ ...request, state, revision: request.revision + 1 }, request.revision);
	}

	claimAgentActivation(input: { readonly activationId: string; readonly expectedRevision: number; readonly requestRevision: number }, binding: CollaborationBinding, gate: CollaborationGate): AgentActivation {
		return this.db.transaction(() => {
			const activation = this.getAgentActivation(input.activationId);
			const request = activation ? this.getAgentRequest(activation.requestId) : null;
			if (!activation || !request || activation.state !== "queued" || activation.revision !== input.expectedRevision || request.revision !== input.requestRevision) throw new CollaborationStoreError("activation_revision_conflict");
			this.assertAgentBinding(binding);
			if (binding.convId !== activation.targetConv || binding.activationId !== activation.id || binding.inputId !== activation.inputId) throw new CollaborationStoreError("binding_conflict");
			const expectedEpoch = activation.direction === "reply" ? request.requesterLifecycleEpoch : request.targetLifecycleEpoch;
			if (binding.lifecycleEpoch !== expectedEpoch) throw new CollaborationStoreError("lifecycle_conflict");
			if (gate.mode === "authority" && binding.agentId !== null) {
				const epoch = activation.direction === "reply" ? request.requesterAuthorityEpoch : request.recipientAuthorityEpoch;
				if (gate.access(this.db, binding.agentId).authorityEpoch !== epoch) throw new CollaborationStoreError("authority_epoch_mismatch");
			}
			if ((activation.direction !== "reply" && (request.state === "cancel_requested" || request.state === "cancelled")) || this.agentRequestBlocked(request.id)) throw new CollaborationStoreError("request_blocked");
			if (activation.direction === "request" && request.state !== "queued") throw new CollaborationStoreError("request_blocked");
			const execution = this.agentExecutionRequest(activation);
			if (execution && (agentRequestTerminal(execution.state) || execution.state === "cancel_requested" ||
				this.agentRequestBlocked(execution.id))) throw new CollaborationStoreError("request_blocked");
			// A started execution continues only on the definition it started with; a re-applied one is never reinterpreted.
			const origin = execution && activation.direction !== "request" ?
				this.agentActivations(execution.id).find(row => row.direction === "request")?.binding : undefined;
			if (origin && origin.definitionSha !== binding.definitionSha) throw new CollaborationStoreError("version_conflict", 409);
			const target = this.agentTarget(request.targetAgent);
			this.checkAgentAccess(gate, binding, target);
			if (activation.direction === "request") for (const artifactId of request.payload.files) {
				const grant = this.agentArtifactGrant(artifactId, binding.convId, request.id);
				if (!grant) throw new CollaborationStoreError("artifact_forbidden", 403);
				this.assertArtifactGrant(grant, binding, gate);
			}
			if (this.db.query("SELECT id FROM agent_activations INDEXED BY agent_activations_running WHERE target_conv=? AND id<>? AND state NOT IN ('queued','rejected') AND quiesced=0").get(binding.convId, activation.id)) throw new CollaborationStoreError("conversation_busy");
			const next = this.writeAgentActivation({ ...activation, binding, state: "attempted", revision: activation.revision + 1 }, activation.revision);
			if (activation.direction === "request" || (activation.direction === "owner_answer" && request.state === "waiting_owner")) {
				this.resumeAgentRequest(request);
			}
			return next;
		}).immediate();
	}

	recordAgentActivationEvidence(input: { readonly activationId: string; readonly expectedRevision: number; readonly state: Exclude<AgentDelivery, "queued" | "attempted">; readonly consumedEntry?: string }, binding: CollaborationBinding): AgentActivation {
		return this.db.transaction(() => {
			const activation = this.getAgentActivation(input.activationId);
			if (!activation || !isDeepStrictEqual(activation.binding, binding)) throw new CollaborationStoreError("binding_conflict");
			if (activation.state === "consumed") return activation;
			if (activation.revision !== input.expectedRevision || activation.state === "queued" || activation.state === "rejected") throw new CollaborationStoreError("activation_revision_conflict");
			if (input.state === "consumed" && !input.consumedEntry) throw new CollaborationStoreError("consumption_evidence_required", 400);
			if (input.state === "unknown" && activation.state === "acknowledged") return activation;
			const next = this.writeAgentActivation({ ...activation, state: input.state, consumedEntry: input.consumedEntry ?? activation.consumedEntry, revision: activation.revision + 1 }, activation.revision);
			const execution = this.agentExecutionRequest(activation);
			const current = isDeepStrictEqual(this.agentBinding(binding.convId), binding) &&
				this.getConversation(binding.convId)?.threadId === binding.sessionPath &&
				(binding.agentId === null || this.ensureAgentLifecycle(binding.agentId) === binding.lifecycleEpoch);
			if (input.state === "consumed") {
				const resumed = execution;
				if (resumed && ["unresolved_delivery", "waiting_peer", "waiting_owner"].includes(resumed.state) &&
					!this.agentRequestBlocked(resumed.id) && current) {
					this.resumeAgentRequest(resumed);
				}
			}
			if (input.state === "unknown") {
				const request = execution;
				if (request && current && !agentRequestTerminal(request.state) && request.state !== "cancel_requested") this.writeAgentRequest({ ...request, state: "unresolved_delivery", revision: request.revision + 1 }, request.revision);
			}
			return next;
		}).immediate();
	}

	settleAgentActivation(input: { readonly activationId: string; readonly expectedRevision: number; readonly settlementId: string; readonly ownedInFlight: number; readonly reconciled: boolean }, binding: CollaborationBinding): AgentActivation {
		return this.db.transaction(() => {
			const activation = this.getAgentActivation(input.activationId);
			if (!activation || !isDeepStrictEqual(activation.binding, binding) || activation.revision !== input.expectedRevision ||
				!input.settlementId || !input.reconciled || input.ownedInFlight !== 0) throw new CollaborationStoreError("settlement_conflict");
			if (activation.quiesced) return activation;
			this.appendEvent(binding.convId, "agent.collaboration.settled", { ...input, binding });
			return this.writeAgentActivation({ ...activation, quiesced: true, revision: activation.revision + 1 }, activation.revision);
		}).immediate();
	}

	/** Conversations holding queued collaboration input in the request tree that a resolved decision may have unblocked. */
	agentDecisionDependents(decisionId: string): string[] {
		return this.db.query<{ conv: string }, [string]>(`SELECT DISTINCT a.target_conv conv FROM agent_question_links l
			JOIN agent_requests linked ON linked.id=l.request_id JOIN agent_requests r ON r.root_id=linked.root_id
			JOIN agent_activations a ON a.request_id=r.id WHERE l.decision_id=? AND a.state='queued'`).all(decisionId).map(row => row.conv);
	}

	private agentRequestBlocked(requestId: string, exceptDecisionId = ""): boolean {
		return this.db.query(`WITH RECURSIVE ancestry AS (SELECT id,parent_id FROM agent_requests WHERE id=? UNION ALL SELECT p.id,p.parent_id FROM agent_requests p JOIN ancestry c ON p.id=c.parent_id)
			SELECT d.id FROM ancestry a CROSS JOIN agent_question_links l ON l.request_id=a.id CROSS JOIN decisions d ON d.id=l.decision_id
			WHERE d.id<>? AND (d.status IN ('pending','needs_review') OR (d.status='submitted' AND COALESCE(d.command_id,'') NOT LIKE 'collaboration:%') OR EXISTS (
				SELECT 1 FROM security_holds h WHERE h.id=d.id AND json_extract(h.data,'$.source')='collaboration_artifact'
				AND json_extract(h.data,'$.state') IN ('pending','allowed') AND json_extract(h.data,'$.continuation.state')<>'released')) LIMIT 1`).get(requestId, exceptDecisionId) !== null;
	}

	/**
	 * Links a question observed during a collaboration execution to that request once. An owner turn (no activation) is
	 * the owner's own context and is never linked; a replayed observation of the same decision is a no-op.
	 */
	linkCurrentAgentDecision(conv: string, decisionId: string): boolean {
		const activationId = this.agentBinding(conv)?.activationId;
		if (!activationId) return false;
		if (this.db.query("SELECT 1 FROM agent_question_links WHERE decision_id=?").get(decisionId)) return false;
		this.linkAgentDecision(decisionId, activationId);
		return true;
	}

	/** The native consumption of the owner's answer in its request continuation is the decision's delivery receipt. */
	private deliverCollaborationAnswer(activationId: string): void {
		const decision = this.db.query<{ id: string }, [string]>("SELECT id FROM decisions WHERE command_id=? AND status='submitted'").get(`collaboration:${activationId}`);
		const current = decision ? this.getDecision(decision.id) : null;
		if (current) this.transitionDecision(current.id, current.revision, { status: "delivered", reason: "collaboration_answer_consumed" });
	}

	linkAgentDecision(decisionId: string, activationId: string): void {
		this.db.transaction(() => {
			const activation = this.getAgentActivation(activationId);
			const decision = this.getDecision(decisionId);
			const request = activation ? this.agentExecutionRequest(activation) : null;
			// The executing input may still await its consumption evidence (recorded at settle); the exact current binding proves it runs.
			if (!activation || !activation.binding || !decision || decision.ownerConv !== activation.targetConv ||
				!["attempted", "acknowledged", "consumed"].includes(activation.state) || activation.quiesced ||
				!isDeepStrictEqual(this.agentBinding(activation.targetConv), activation.binding) ||
				this.getConversation(activation.targetConv)?.threadId !== activation.binding.sessionPath ||
				(activation.binding.agentId !== null && this.ensureAgentLifecycle(activation.binding.agentId) !== activation.binding.lifecycleEpoch) ||
				(request && (request.targetConv !== activation.targetConv || agentRequestTerminal(request.state) || request.state === "cancel_requested"))) throw new CollaborationStoreError("decision_link_conflict");
			this.db.query("INSERT INTO agent_question_links(decision_id,request_id,activation_id,origin_input_seq) VALUES (?,?,?,?)").run(decisionId, request?.id ?? null, activation.id, activation.inputSeq);
			if (request) this.writeAgentRequest({ ...request, state: "waiting_owner", revision: request.revision + 1 }, request.revision);
		}).immediate();
	}

	agentResult(id: string): AgentResult | null {
		const row = this.db.query<{ data: string }, [string]>("SELECT data FROM agent_results WHERE id=?").get(id);
		return row ? JSON.parse(row.data) : null;
	}

	/** The explicit result the executing activation submitted, committed only after that activation settles. */
	agentResultIntent(activationId: string): AgentResultInput | null {
		const row = this.db.query<{ data: string }, [string]>(`SELECT data FROM events WHERE type='agent.collaboration.result_intent' AND ${EVENT_REF}=? ORDER BY seq DESC LIMIT 1`).get(activationId);
		return row ? (JSON.parse(row.data) as { input: AgentResultInput }).input : null;
	}

	/** One explicit result per activation: the same submission returns its receipt, a different one is a conflict. */
	recordAgentResultIntent(input: AgentResultInput, binding: CollaborationBinding): AgentReceipt {
		return this.db.transaction(() => {
			if (binding.readContinuationId !== undefined) throw new CollaborationStoreError("read_only_continuation", 403);
			this.assertAgentBinding(binding);
			const activation = binding.activationId === null ? null : this.getAgentActivation(binding.activationId);
			const request = this.getAgentRequest(input.requestId);
			if (!activation || !request || this.agentExecutionRequest(activation)?.id !== request.id || request.targetConv !== binding.convId ||
				!isDeepStrictEqual(activation.binding, binding) || activation.state !== "consumed") throw new CollaborationStoreError("result_binding_conflict");
			const prior = this.agentResultIntent(activation.id);
			if (prior) {
				if (prior.toolCallId !== input.toolCallId || collaborationDigest({ ...prior, expectedRevision: 0 }) !== collaborationDigest({ ...input, expectedRevision: 0 })) {
					throw new CollaborationStoreError("result_conflict");
				}
				return { requestId: request.id, state: request.state, revision: request.revision };
			}
			if (request.state !== "result_preparing" || request.revision !== input.expectedRevision || request.resultId !== null ||
				activation.quiesced) throw new CollaborationStoreError("result_conflict");
			if (Buffer.byteLength(input.text) > 65536 || input.artifacts.length > 10) throw new CollaborationStoreError("result_too_large", 413);
			for (const id of input.artifacts) {
				const artifact = this.agentArtifact(id);
				if (!artifact || artifact.requestId !== request.id || artifact.provenance.producedBy?.activationId !== activation.id || artifact.state !== "staged") {
					throw new CollaborationStoreError("result_artifact_conflict");
				}
			}
			this.appendEvent(binding.convId, "agent.collaboration.result_intent", { activationId: activation.id, input });
			return { requestId: request.id, state: request.state, revision: request.revision };
		}).immediate();
	}

	/**
	 * After the executing activation settled: commit its submitted result (and the reply outbox) once, or mark a running
	 * request that ended without a result as interrupted/result_missing. Waiting requests keep waiting; nothing reruns.
	 */
	finalizeAgentActivation(activationId: string, gateFor: (request: AgentRequest) => CollaborationGate): { readonly result: AgentResult | null; readonly missing: boolean } {
		return this.db.transaction(() => {
			const none = { result: null, missing: false };
			const activation = this.getAgentActivation(activationId);
			if (!activation?.binding || !activation.quiesced || activation.state !== "consumed") return none;
			const request = this.agentExecutionRequest(activation);
			if (!request || request.targetConv !== activation.targetConv) return none;
			if (request.state === "cancel_requested") {
				// The cancel won before any result commit: a late result stays an audited intent and wakes nobody.
				this.settleCancelledAgentRequest(request.id);
				return none;
			}
			const intent = this.agentResultIntent(activation.id);
			if (intent) {
				if (request.state !== "result_preparing" || request.resultId !== null) return none;
				try {
					return { result: this.commitAgentResult({ ...intent, expectedRevision: request.revision }, activation.binding, gateFor(request)), missing: false };
				} catch (error) {
					// 292 N6: the final publish re-checks the executing agent's authority. A definite refusal ends the request as a refused
					// pre-dispatch input does (interrupted, the requester told without a result); it never publishes and never hangs the settle.
					if (!(error instanceof CollaborationStoreError) || !COLLABORATION_DEFINITE_REFUSALS.has(error.code)) throw error;
					this.refuseAgentRequest(request, error.code);
					this.appendEvent(request.targetConv, "agent.collaboration.result_refused", { requestId: request.id, activationId: activation.id, code: error.code });
					return none;
				}
			}
			if ((request.state !== "running" && request.state !== "result_preparing") || this.agentRequestBlocked(request.id) ||
				this.db.query(`SELECT id FROM agent_requests WHERE parent_id=? AND state NOT IN ${AGENT_REQUEST_FINAL_SQL}`).get(request.id)) return none;
			this.replyWithoutResult(this.writeAgentRequest({ ...request, state: "interrupted", revision: request.revision + 1, cancelReason: "result_missing" }, request.revision), "result_missing");
			this.appendEvent(request.targetConv, "agent.collaboration.result_missing", { requestId: request.id, activationId: activation.id });
			return { result: null, missing: true };
		}).immediate();
	}

	commitAgentResult(input: AgentResultInput, binding: CollaborationBinding, gate: CollaborationGate): AgentResult {
		return this.db.transaction(() => {
			if (binding.readContinuationId !== undefined) throw new CollaborationStoreError("read_only_continuation", 403);
			const key = JSON.stringify([binding.durableSessionId, input.toolCallId, "result"]);
			const prior = this.agentOperation<AgentResult>(key, { input, binding });
			if (prior) return prior;
			const request = this.getAgentRequest(input.requestId);
			const activation = binding.activationId === null ? null : this.getAgentActivation(binding.activationId);
			if (!request || !activation || this.agentExecutionRequest(activation)?.id !== request.id || request.targetConv !== binding.convId ||
				!isDeepStrictEqual(activation.binding, binding)) throw new CollaborationStoreError("result_binding_conflict");
			this.checkAgentAccess(gate, binding, this.agentTarget(request.targetAgent));
			if (binding.lifecycleEpoch !== request.targetLifecycleEpoch) throw new CollaborationStoreError("lifecycle_conflict");
			// The executing agent publishes under the authority its execution started with (claimAgentActivation): a revoke-all and regrant in between is a new epoch.
			if (gate.mode === "authority" && binding.agentId !== null &&
				gate.access(this.db, binding.agentId).authorityEpoch !== request.recipientAuthorityEpoch) throw new CollaborationStoreError("authority_epoch_mismatch");
			if (request.revision !== input.expectedRevision || request.resultId !== null || !["running", "result_preparing"].includes(request.state) ||
				activation.state !== "consumed" || !activation.quiesced || this.agentRequestBlocked(request.id) ||
				this.db.query(`SELECT id FROM agent_requests WHERE parent_id=? AND state NOT IN ${AGENT_REQUEST_FINAL_SQL}`).get(request.id)) throw new CollaborationStoreError("result_conflict");
			if (Buffer.byteLength(input.text) > 65536 || input.artifacts.length > 10) throw new CollaborationStoreError("result_too_large", 413);
			const resultId = crypto.randomUUID();
			const manifest = input.artifacts.map(id => {
				const artifact = this.agentArtifact(id);
				if (!artifact || artifact.producerConv !== binding.convId || artifact.requestId !== request.id || artifact.provenance.producedBy?.activationId !== activation.id || artifact.state !== "staged") throw new CollaborationStoreError("result_artifact_conflict");
				const committed: AgentArtifact = { ...artifact, state: "committed", resultId };
				this.db.query("UPDATE agent_artifacts SET data=? WHERE id=?").run(JSON.stringify(committed), artifact.id);
				const recipient = this.getConversation(request.requesterConv);
				if (!recipient) throw new CollaborationStoreError("requester_not_found", 404);
				this.createAgentGrant(committed, { convId: request.requesterConv, lifecycleEpoch: recipient.agentId ? this.ensureAgentLifecycle(recipient.agentId) : 1,
					authorityEpoch: gate.mode === "authority" && recipient.agentId ? gate.access(this.db, recipient.agentId).authorityEpoch : undefined });
				return committed;
			});
			const result: AgentResult = { id: resultId, requestId: request.id, activationId: activation.id, submissionKey: key, payloadSha: collaborationDigest(input), text: input.text, outcome: input.outcome, manifest, committedAt: new Date().toISOString() };
			this.db.query("INSERT INTO agent_results(id,data) VALUES (?,?)").run(result.id, JSON.stringify(result));
			const completed = this.writeAgentRequest({ ...request, state: input.outcome, revision: request.revision + 1, resultId: result.id }, request.revision);
			const message = this.appendEvent(request.requesterConv, "message.collaboration", { requestId: request.id, rootId: request.rootId, resultId: result.id, direction: "reply", trust: "delegated", text: input.text, manifest });
			this.queueCollaborationEvent(message);
			this.queueCollaborationEvent(this.appendEvent(request.targetConv, "message.collaboration", { requestId: request.id, resultId: result.id, direction: "reply", outgoing: true, trust: "delegated" }));
			const parent = request.parentId === null ? null : this.getAgentRequest(request.parentId);
			if (!parent || (!agentRequestTerminal(parent.state) && parent.state !== "cancel_requested")) this.newAgentActivation(completed, "reply", message.seq);
			return this.saveAgentOperation(binding.convId, { key, payload: { input, binding }, receipt: result });
		}).immediate();
	}

	cancelAgentRequest(input: { readonly requestId: string; readonly expectedRevision: number; readonly reason: string }, binding: CollaborationBinding): AgentCancelReceipt {
		return this.db.transaction(() => {
			this.assertAgentBinding(binding);
			const request = this.getAgentRequest(input.requestId);
			if (!request) throw new CollaborationStoreError("request_not_found", 404);
			if (request.requesterConv !== binding.convId) throw new CollaborationStoreError("cancel_forbidden", 403);
			return this.cancelAgentRequestTree(request, input);
		}).immediate();
	}

	/** The owner (authenticated at the caller boundary) may cancel any request tree; the same CAS rules apply. */
	cancelAgentRequestAsOwner(input: { readonly requestId: string; readonly expectedRevision: number; readonly reason: string }): AgentCancelReceipt {
		return this.db.transaction(() => {
			const request = this.getAgentRequest(input.requestId);
			if (!request) throw new CollaborationStoreError("request_not_found", 404);
			return this.cancelAgentRequestTree(request, input);
		}).immediate();
	}

	/**
	 * The owner pressed stop on the conversation's current run, which executes this activation's request: the same owner
	 * cancel as the cancel route, from the request's current revision. Null when that run executes no open request.
	 */
	cancelStoppedAgentExecution(convId: string, activationId: string, reason: string): AgentCancelReceipt | null {
		return this.db.transaction(() => {
			const activation = this.getAgentActivation(activationId);
			if (!activation || activation.targetConv !== convId || this.agentBinding(convId)?.activationId !== activationId || activation.quiesced ||
				!["attempted", "acknowledged", "consumed"].includes(activation.state)) return null;
			const request = this.agentExecutionRequest(activation);
			if (!request || agentRequestTerminal(request.state) || request.state === "cancel_requested") return null;
			return this.cancelAgentRequestTree(request, { expectedRevision: request.revision, reason });
		}).immediate();
	}

	/** A reply delivered to a root requester executes no request: once its run ends, nothing else waits to settle it. */
	agentReplyWithoutExecution(activationId: string): boolean {
		const activation = this.getAgentActivation(activationId);
		return activation?.direction === "reply" && this.agentExecutionRequest(activation) === null;
	}

	/** A final request (interrupted and version_conflict included) is never rewritten; the receipt reports each descendant's state. */
	private cancelAgentRequestTree(request: AgentRequest, input: { readonly expectedRevision: number; readonly reason: string }): AgentCancelReceipt {
		return this.db.transaction(() => {
			if (request.revision !== input.expectedRevision || agentRequestTerminal(request.state)) throw new CollaborationStoreError("request_revision_conflict");
			const rows = this.db.query<{ data: string }, [string]>(`WITH RECURSIVE tree AS (SELECT * FROM agent_requests WHERE id=? UNION ALL SELECT c.* FROM agent_requests c JOIN tree p ON c.parent_id=p.id) SELECT data FROM tree`).all(request.id);
			const descendants = rows.map(row => (JSON.parse(row.data) as AgentRequest).id)
				.filter(id => id !== request.id);
			let receipt: AgentReceipt = { requestId: request.id, state: request.state, revision: request.revision };
			const cancelled: AgentRequest[] = [];
			for (const row of rows.reverse()) {
				const child: AgentRequest = JSON.parse(row.data);
				if (agentRequestTerminal(child.state)) continue;
				const active = this.agentExecutionActive(child) ||
					this.db.query(`SELECT h.id FROM security_holds h JOIN agent_question_links l ON l.decision_id=h.id WHERE l.request_id=?
						AND json_extract(h.data,'$.source')='collaboration_artifact' AND json_extract(h.data,'$.continuation.dispatchReceiptId') IS NOT NULL
						AND NOT EXISTS (SELECT 1 FROM events WHERE type='agent.collaboration.read.settled' AND ${EVENT_REF}=+h.id)`).get(child.id) !== null ||
					this.db.query("SELECT transfer_id FROM agent_artifact_stages WHERE origin_request_id=? AND state IN ('staging','unknown')").get(child.id) !== null;
				const unsettledChild = this.db.query(`SELECT id FROM agent_requests WHERE parent_id=? AND state NOT IN ${AGENT_REQUEST_FINAL_SQL}`).get(child.id);
				const next = this.writeAgentRequest({ ...child, state: active || unsettledChild ? "cancel_requested" : "cancelled", revision: child.revision + 1, cancelReason: input.reason }, child.revision);
				this.closeQueuedAgentInputs(child.id);
				if (next.state === "cancelled") cancelled.push(next);
				if (child.id === request.id) receipt = { requestId: child.id, state: next.state, revision: next.revision };
			}
			// After the whole tree changed, so a child inside it never replies to a parent cancelled with it.
			for (const next of cancelled) this.replyWithoutResult(next, input.reason);
			return { ...receipt, children: descendants.map(id => {
				const child = this.getAgentRequest(id);
				if (!child) throw new CollaborationStoreError("request_not_found", 404);
				return { requestId: child.id,
					state: child.state, revision: child.revision };
			}) };
		}).immediate();
	}

	/** The inputs of the executions a request may have: its own, and the replies of its children, which continue it. */
	private agentRequestActivations(request: AgentRequest): AgentActivation[] {
		return this.db.query<{ data: string }, [string, string]>(`SELECT data FROM agent_activations WHERE request_id IN
			(SELECT ?1 UNION ALL SELECT id FROM agent_requests WHERE root_id=?2 AND parent_id=?1)`).all(request.id, request.rootId)
			.map(row => JSON.parse(row.data) as AgentActivation).filter(activation => this.agentExecutionRequest(activation)?.id === request.id);
	}

	/** Whether an execution of this request still runs, or a file read it began has not stopped. */
	private agentExecutionActive(request: AgentRequest): boolean {
		return this.agentRequestActivations(request).some(activation => (activation.state !== "queued" && activation.state !== "rejected" && !activation.quiesced) ||
			this.db.query(`SELECT 1 FROM events r WHERE ${unsettledRead} AND json_extract(r.data,'$.binding.activationId')=? LIMIT 1`).get(activation.id) !== null) ||
			this.db.query(`SELECT 1 FROM events r WHERE ${unsettledRead} AND json_extract(r.data,'$.grant.requestId')=?
				AND json_extract(r.data,'$.binding.activationId') IS NULL LIMIT 1`).get(request.id) !== null;
	}

	listAgentRequests(conv: string, cursor?: string): { readonly requests: readonly AgentRequest[]; readonly nextCursor: string | null } {
		let after: { createdAt: string; id: string } | null = null;
		if (cursor !== undefined) {
			let value: unknown;
			try { value = JSON.parse(Buffer.from(cursor, "base64url").toString()); }
			catch (error) {
				if (error instanceof SyntaxError) throw new CollaborationStoreError("invalid_request_cursor", 400);
				throw error;
			}
			if (!object(value) || typeof value.createdAt !== "string" || typeof value.id !== "string") throw new CollaborationStoreError("invalid_request_cursor", 400);
			after = { createdAt: value.createdAt, id: value.id };
		}
		// One page of what it asked and one of what it was asked, so a long list is not read to show its newest 50.
		const rows = this.db.query<{ data: string; id: string; created_at: string }, [string, string, string]>(`SELECT data,id,created_at FROM (
			SELECT * FROM (SELECT data,id,created_at FROM agent_requests WHERE requester_conv=?1 AND (created_at,id)<(?2,?3) ORDER BY created_at DESC,id DESC LIMIT 51)
			UNION SELECT * FROM (SELECT data,id,created_at FROM agent_requests WHERE target_conv=?1 AND (created_at,id)<(?2,?3) ORDER BY created_at DESC,id DESC LIMIT 51)
			) ORDER BY created_at DESC,id DESC LIMIT 51`).all(conv, after?.createdAt ?? "~", after?.id ?? "");
		const page = rows.slice(0, 50);
		const last = page.at(-1);
		return { requests: page.map(row => JSON.parse(row.data)), nextCursor: rows.length > 50 && last ? Buffer.from(JSON.stringify({ createdAt: last.created_at, id: last.id })).toString("base64url") : null };
	}

	/** Writer-transaction lineage: admitted inputs, actual release claims, and consumed child replies only. */
	private deriveOutputLineage(requestId: string): { readonly storageClass: AgentArtifact["storageClass"]; readonly inputArtifactIds: readonly string[] } {
		const inputs = new Set<string>();
		const pending = new Set([requestId]);
		for (const id of pending) {
			const request = this.getAgentRequest(id);
			if (!request) throw new CollaborationStoreError("request_not_found", 404);
			for (const artifactId of request.payload.files) inputs.add(artifactId);
			for (const activation of this.agentRequestActivations(request)) {
				if (activation.targetConv !== request.targetConv || activation.state !== "consumed") continue;
				// Both raw and held release use the original reader operation. A fresh held binding does not change its owner.
				for (const row of this.db.query<{ data: string }, [string]>(`SELECT r.data FROM events r WHERE r.type='agent.collaboration.reader'
					AND json_extract(r.data,'$.binding.activationId')=? AND EXISTS (SELECT 1 FROM events WHERE type='agent.collaboration.release'
						AND ${EVENT_REF}=json_extract(r.data,'$.readId') AND (json_extract(data,'$.holdId') IS NULL OR EXISTS (SELECT 1 FROM security_holds h
							WHERE h.id=json_extract(events.data,'$.holdId') AND json_extract(h.data,'$.continuation.releaseReceiptId')=CAST(events.seq AS TEXT))))`).all(activation.id)) {
					const reader: { readonly grant: ArtifactGrant; readonly binding: CollaborationBinding } = JSON.parse(row.data);
					if (isDeepStrictEqual(reader.binding, activation.binding)) inputs.add(reader.grant.artifactId);
				}
				switch (activation.direction) {
					case "request": case "owner_answer": break;
					case "reply": {
						// A reply to a child that ended without a result carries no files.
						if (this.getAgentRequest(activation.requestId)?.resultId != null) {
							const row = this.db.query<{ data: string }, [string]>("SELECT data FROM agent_results WHERE request_id=?").get(activation.requestId);
							if (!row) throw new CollaborationStoreError("result_not_found", 404);
							const result: AgentResult = JSON.parse(row.data);
							for (const artifact of result.manifest) inputs.add(artifact.id);
						}
						// The child's inputs remain relevant even if its committed result has no files.
						pending.add(activation.requestId);
						break;
					}
					default: collaborationNever(activation.direction);
				}
			}
		}
		const inputArtifactIds = [...inputs].sort();
		return { inputArtifactIds, storageClass: inputArtifactIds.some(id => this.agentArtifact(id)?.storageClass === "scoped_document") ? "scoped_document" : "source_copy" };
	}

	prepareAgentResult(input: { readonly requestId: string; readonly expectedRevision: number; readonly files: readonly { readonly sha256: string; readonly bytes: number; readonly mediaType: string; readonly name: string; readonly sealedName: string }[] }, binding: CollaborationBinding): AgentArtifact[] {
		return this.db.transaction(() => {
			if (binding.readContinuationId !== undefined) throw new CollaborationStoreError("read_only_continuation", 403);
			this.assertAgentBinding(binding);
			const request = this.getAgentRequest(input.requestId);
			const activation = binding.activationId === null ? null : this.getAgentActivation(binding.activationId);
			if (!request || !activation || request.targetConv !== binding.convId || this.agentExecutionRequest(activation)?.id !== request.id ||
				!isDeepStrictEqual(activation.binding, binding) || binding.lifecycleEpoch !== request.targetLifecycleEpoch ||
				activation.state !== "consumed" || request.state !== "running" || request.revision !== input.expectedRevision || this.agentRequestBlocked(request.id)) throw new CollaborationStoreError("result_conflict");
			if (input.files.length > 10) throw new CollaborationStoreError("result_too_large", 413);
			const lineage = this.deriveOutputLineage(request.id);
			const artifacts = input.files.map((file, ordinal): AgentArtifact => {
				if (!/^[a-f0-9]{64}$/.test(file.sha256) || !Number.isSafeInteger(file.bytes) || file.bytes < 0 || file.bytes > 10485760 || !file.sealedName) throw new CollaborationStoreError("invalid_artifact", 400);
				const artifact: AgentArtifact = { id: crypto.randomUUID(), producerConv: binding.convId, requestId: request.id, sha256: file.sha256, bytes: file.bytes, mediaType: file.mediaType,
					originalName: file.name, sealedName: file.sealedName, state: "staged", lifecycleEpoch: binding.lifecycleEpoch, storageClass: lineage.storageClass,
					stageOperationKey: JSON.stringify(["result", activation.id, ordinal]), stagePayloadSha: collaborationDigest(file),
					provenance: { transferId: null, transferAuthorityRef: null, targetAgentId: request.requesterAgent ?? "main", targetConvId: request.requesterConv,
						targetLifecycleEpoch: request.requesterAgent ? this.ensureAgentLifecycle(request.requesterAgent) : 1,
						sourceInputId: binding.inputId, sourceActivationId: activation.id, requestId: request.id, rootId: request.rootId,
						producedBy: { requestId: request.id, activationId: activation.id, producerConv: binding.convId }, inputArtifactIds: lineage.inputArtifactIds } };
				this.db.query("INSERT INTO agent_artifacts(id,data) VALUES (?,?)").run(artifact.id, JSON.stringify(artifact));
				return artifact;
			});
			this.writeAgentRequest({ ...request, state: "result_preparing", revision: request.revision + 1 }, request.revision);
			return artifacts;
		}).immediate();
	}

	agentArtifactGrant(artifactId: string, conv: string, requestId: string): ArtifactGrant | null {
		const row = this.db.query<{ data: string }, [string, string, string]>("SELECT data FROM agent_artifact_grants WHERE artifact_id=? AND grantee_conv=? AND request_id=? AND permission='read'").get(artifactId, conv, requestId);
		return row ? JSON.parse(row.data) : null;
	}

	private assertArtifactGrant(grant: ArtifactGrant, binding: CollaborationBinding, gate: CollaborationGate): AgentArtifact {
		this.assertAgentBinding(binding);
		const artifact = this.agentArtifact(grant.artifactId);
		const current = this.agentGrant(grant.grantId);
		if (!artifact || artifact.state === "trashed" || !current || current.revoked) throw new CollaborationStoreError("artifact_revoked", 410);
		if (!isDeepStrictEqual(current, grant) || grant.granteeConv !== binding.convId || grant.granteeLifecycleEpoch !== binding.lifecycleEpoch || artifact.requestId !== grant.requestId) throw new CollaborationStoreError("artifact_review_stale");
		const request = this.getAgentRequest(grant.requestId);
		if (!request || request.state === "cancel_requested" || request.state === "cancelled") throw new CollaborationStoreError("read_cancelled");
		if (gate.mode === "authority" && binding.agentId !== null) {
			const access = gate.access(this.db, binding.agentId);
			if (access.accessState === "blocked") throw new CollaborationStoreError("agent_access_blocked", 403);
			if (access.authorityEpoch !== grant.recipientAuthorityEpoch || access.lifecycleEpoch !== binding.lifecycleEpoch) throw new CollaborationStoreError("authority_epoch_mismatch");
		}
		return artifact;
	}

	private assertAgentReadExecution(binding: CollaborationBinding, hold?: ArtifactSecurityHold): AgentRequest | null {
		const activationId = hold ? hold.readScope.activationId : binding.activationId;
		if (activationId === null) return null;
		const activation = this.getAgentActivation(activationId);
		if (!activation || activation.state !== "consumed" ||
			(!hold?.continuation.targetBinding && !isDeepStrictEqual(activation.binding, binding))) throw new CollaborationStoreError("binding_conflict");
		const execution = this.agentExecutionRequest(activation);
		if (execution && (execution.state === "cancel_requested" || execution.state === "cancelled")) throw new CollaborationStoreError("read_cancelled");
		if (execution && (execution.targetConv !== binding.convId || execution.targetLifecycleEpoch !== binding.lifecycleEpoch)) throw new CollaborationStoreError("binding_conflict");
		if (execution && (execution.state === "result_preparing" || agentRequestTerminal(execution.state) || this.agentRequestBlocked(execution.id, hold?.decisionId ?? ""))) throw new CollaborationStoreError("request_blocked");
		return execution;
	}

	beginAgentArtifactRead(input: { readonly requestId: string; readonly artifactId: string; readonly readOperationId: string }, binding: CollaborationBinding, gate: CollaborationGate): { readonly readId: string; readonly grant: ArtifactGrant } {
		return this.db.transaction(() => {
			if (binding.readContinuationId !== undefined) throw new CollaborationStoreError("read_only_continuation", 403);
			const key = JSON.stringify(["artifact-read", input.readOperationId]);
			const prior = this.agentOperation<{ readId: string; grant: ArtifactGrant }>(key, { input, binding });
			if (prior) throw new CollaborationStoreError("read_already_started");
			const grant = this.agentArtifactGrant(input.artifactId, binding.convId, input.requestId);
			if (!grant) throw new CollaborationStoreError("artifact_forbidden", 403);
			this.assertArtifactGrant(grant, binding, gate);
			this.assertAgentReadExecution(binding);
			const receipt = { readId: input.readOperationId, grant };
			this.appendEvent(binding.convId, "agent.collaboration.reader", { readId: input.readOperationId, grant, binding });
			return this.saveAgentOperation(binding.convId, { key, payload: { input, binding }, receipt });
		}).immediate();
	}

	settleAgentArtifactReader(readId: string, evidence: { readonly helperStopped: boolean; readonly leaseReleased: boolean }): void {
		this.db.transaction(() => {
			if (!evidence.helperStopped || !evidence.leaseReleased) throw new CollaborationStoreError("reader_not_settled");
			const row = this.db.query<{ conv: string }, [string]>(`SELECT conv FROM events WHERE type='agent.collaboration.reader' AND ${EVENT_REF}=?`).get(readId);
			if (!row) throw new CollaborationStoreError("read_not_found", 404);
			if (this.db.query(`SELECT seq FROM events WHERE type='agent.collaboration.reader.settled' AND ${EVENT_REF}=?`).get(readId)) return;
			this.appendEvent(row.conv, "agent.collaboration.reader.settled", { readId, ...evidence });
		}).immediate();
	}

	claimAgentArtifactReadRelease(readId: string, binding: CollaborationBinding, gate: CollaborationGate): { readonly readId: string; readonly grantRevision: number; readonly artifactId: string; readonly sha256: string; readonly releaseSeq: number } {
		return this.db.transaction(() => {
			const row = this.db.query<{ data: string }, [string]>(`SELECT data FROM events WHERE type='agent.collaboration.reader' AND ${EVENT_REF}=?`).get(readId);
			if (!row) throw new CollaborationStoreError("read_not_found", 404);
			const reader: { grant: ArtifactGrant; binding: CollaborationBinding } = JSON.parse(row.data);
			if (!isDeepStrictEqual(reader.binding, binding)) throw new CollaborationStoreError("binding_conflict");
			if (this.db.query("SELECT id FROM security_holds WHERE json_extract(data,'$.readOperationId')=?").get(readId)) throw new CollaborationStoreError("artifact_review_required", 403);
			if (this.db.query(`SELECT seq FROM events WHERE type='agent.collaboration.release' AND ${EVENT_REF}=?`).get(readId)) throw new CollaborationStoreError("read_already_released");
			const artifact = this.assertArtifactGrant(reader.grant, binding, gate);
			this.assertAgentReadExecution(binding);
			const event = this.appendEvent(binding.convId, "agent.collaboration.release", { kind: "collaboration_artifact", readOperationId: readId, artifactId: artifact.id,
				requestId: reader.grant.requestId, grantRevision: reader.grant.revision, sha256: artifact.sha256, releaseState: "claimed" });
			return { readId, grantRevision: reader.grant.revision, artifactId: artifact.id, sha256: artifact.sha256, releaseSeq: event.seq };
		}).immediate();
	}

	private agentReaders(grant: ArtifactGrant): { readId: string; state: "stop_requested" | "release_preceded_revoke" | "unknown" }[] {
		return this.db.query<{ readId: string }, [string, string]>(`SELECT json_extract(r.data,'$.readId') readId FROM events r WHERE ${unsettledRead}
			AND json_extract(r.data,'$.grant.requestId')=? AND json_extract(r.data,'$.grant.grantId')=?`).all(grant.requestId, grant.grantId).map(row => {
			const release = this.db.query(`SELECT seq FROM events WHERE type='agent.collaboration.release' AND ${EVENT_REF}=?`).get(row.readId);
			return { readId: row.readId, state: release ? "release_preceded_revoke" : "stop_requested" };
		});
	}

	revokeAgentArtifactGrant(input: { readonly requestId: string; readonly artifactId: string; readonly grantId: string; readonly expectedRevision: number; readonly operationId: string; readonly ownerPrincipalRef: string; readonly granteeConv: string }) {
		return this.db.transaction(() => {
			const key = JSON.stringify(["grant-revoke", input.ownerPrincipalRef, input.operationId]);
			type Receipt = { operationId: string; requestId: string; artifactId: string; grantId: string; previousRevision: number; revision: number; state: "revoked"; changed: boolean; requestState: string; activeReaders: ReturnType<Store["agentReaders"]>; affectedTransfers: { transferId: string; state: string }[] };
			const prior = this.agentOperation<Receipt>(key, input);
			if (prior) return prior;
			const grant = this.agentGrant(input.grantId);
			const artifact = this.agentArtifact(input.artifactId);
			const request = this.getAgentRequest(input.requestId);
			if (!grant || !artifact || !request || grant.artifactId !== artifact.id || grant.requestId !== request.id || artifact.requestId !== request.id) throw new CollaborationStoreError("grant_not_found", 404);
			if (grant.granteeConv !== input.granteeConv || !input.ownerPrincipalRef) throw new CollaborationStoreError("grant_owner_mismatch", 403);
			if (artifact.state === "trashed") throw new CollaborationStoreError("artifact_revoked", 410);
			if (grant.revision !== input.expectedRevision) throw new CollaborationStoreError("grant_revision_conflict");
			const next = grant.revoked ? grant : { ...grant, revoked: true, revision: grant.revision + 1 };
			this.db.query("UPDATE agent_artifact_grants SET data=? WHERE grant_id=? AND revision=?").run(JSON.stringify(next), grant.grantId, grant.revision);
			const affectedTransfers: Receipt["affectedTransfers"] = [];
			for (const row of this.db.query<{ data: string }, [string]>("SELECT data FROM agent_artifact_stages WHERE json_extract(data,'$.source.grantId')=? AND state IN ('awaiting_transfer_authority','ready','staging','staged','unknown')").all(grant.grantId)) {
				const stage: AgentArtifactStage = JSON.parse(row.data);
				if (stage.artifactId && this.agentArtifact(stage.artifactId)?.requestId !== null) continue;
				const stopped: AgentArtifactStage = { ...stage, state: stage.state === "staging" || stage.state === "unknown" ? "unknown" : "invalidated", revision: stage.revision + 1, errorCode: "source_revoked" };
				this.db.query("UPDATE agent_artifact_stages SET data=? WHERE transfer_id=?").run(JSON.stringify(stopped), stage.transferId);
				affectedTransfers.push({ transferId: stage.transferId, state: stopped.state });
			}
			for (const row of this.db.query<{ data: string }, [string]>("SELECT data FROM security_holds WHERE json_extract(data,'$.source')='collaboration_artifact' AND json_extract(data,'$.readScope.artifactGrantId')=?").all(grant.grantId)) {
				const hold: ArtifactSecurityHold = JSON.parse(row.data);
				if (hold.continuation.releaseReceiptId === null) this.writeArtifactHold({ ...hold, state: "invalidated", revision: hold.revision + 1, invalidationReason: "grant_revoked",
					continuation: { ...hold.continuation, state: "invalidated" } });
			}
			return this.saveAgentOperation(input.granteeConv, { key, payload: input, receipt: { operationId: input.operationId, requestId: request.id, artifactId: artifact.id, grantId: grant.grantId,
				previousRevision: grant.revision, revision: next.revision, state: "revoked" as const, changed: !grant.revoked, requestState: request.state, activeReaders: this.agentReaders(grant), affectedTransfers } });
		}).immediate();
	}

	artifactSecurityHold(id: string): ArtifactSecurityHold | null {
		const row = this.db.query<{ data: string }, [string]>("SELECT data FROM security_holds WHERE id=? AND json_extract(data,'$.source')='collaboration_artifact'").get(id);
		return row ? JSON.parse(row.data) : null;
	}

	artifactHoldByContinuation(continuationId: string): ArtifactSecurityHold | null {
		const row = this.db.query<{ data: string }, [string]>("SELECT data FROM security_holds WHERE json_extract(data,'$.source')='collaboration_artifact' AND json_extract(data,'$.continuation.id')=?").get(continuationId);
		return row ? JSON.parse(row.data) : null;
	}

	/** The exact binding that began this read; owner review and resume are checked against it, never a later binding. */
	artifactReaderBinding(readOperationId: string): CollaborationBinding {
		const row = this.db.query<{ data: string }, [string]>(`SELECT data FROM events WHERE type='agent.collaboration.reader' AND ${EVENT_REF}=?`).get(readOperationId);
		if (!row) throw new CollaborationStoreError("read_not_found", 404);
		const reader: { binding: CollaborationBinding } = JSON.parse(row.data);
		return reader.binding;
	}

	unsettledArtifactHolds(activationId: string): readonly ArtifactSecurityHold[] {
		return this.db.query<{ data: string }, [string]>(`SELECT data FROM security_holds WHERE json_extract(data,'$.source')='collaboration_artifact'
			AND json_extract(data,'$.readScope.activationId')=? AND json_extract(data,'$.continuation.settledReceipt') IS NULL
			AND json_extract(data,'$.continuation.targetBinding') IS NULL ORDER BY rowid`).all(activationId).map(row => JSON.parse(row.data));
	}

	private writeArtifactHold(hold: ArtifactSecurityHold): ArtifactSecurityHold {
		this.db.query("UPDATE security_holds SET data=?,intent_submission=? WHERE id=?").run(JSON.stringify(hold), hold.answerSubmissionId, hold.id);
		this.db.query("UPDATE decisions SET revision=?,status=?,updated_at=? WHERE id=?").run(hold.revision,
			hold.state === "pending" ? "pending" : hold.state === "allowed" ? "delivered" : "closed", new Date().toISOString(), hold.decisionId);
		return hold;
	}

	createArtifactSecurityHold(input: { readonly readOperationId: string; readonly representation: ArtifactSecurityHold["representation"]; readonly originInputSeq: number; readonly ownerPrincipalRef: string; readonly readArguments: ArtifactSecurityHold["readArguments"]; readonly summary?: ArtifactReviewSummary }, binding: CollaborationBinding, gate: CollaborationGate): ArtifactSecurityHold {
		return this.db.transaction(() => {
			const readerRow = this.db.query<{ data: string }, [string]>(`SELECT data FROM events WHERE type='agent.collaboration.reader' AND ${EVENT_REF}=?`).get(input.readOperationId);
			if (!readerRow) throw new CollaborationStoreError("read_not_found", 404);
			const reader: { grant: ArtifactGrant; binding: CollaborationBinding } = JSON.parse(readerRow.data);
			if (!isDeepStrictEqual(reader.binding, binding)) throw new CollaborationStoreError("binding_conflict");
			const artifact = this.assertArtifactGrant(reader.grant, binding, gate);
			const request = artifact.requestId === null ? null : this.getAgentRequest(artifact.requestId);
			if (!request?.resultId || artifact.resultId !== request.resultId || this.getEvent(input.originInputSeq)?.conv !== binding.convId ||
				input.readArguments.requestId !== request.id || input.readArguments.artifactId !== artifact.id) throw new CollaborationStoreError("artifact_review_stale");
			const resourceRef = { kind: "collaboration_artifact" as const, requestId: request.id, artifactId: artifact.id, resultId: request.resultId, originalSha256: artifact.sha256 };
			const readScope: ArtifactSecurityHold["readScope"] = { artifactGrantId: reader.grant.grantId, grantRevision: reader.grant.revision, granteeConv: binding.convId, lifecycleEpoch: binding.lifecycleEpoch,
				inputId: binding.inputId, activationId: binding.activationId, managedBindingDigest: collaborationDigest(binding),
				...(reader.grant.recipientAuthorityEpoch === undefined ? {} : { recipientAuthorityEpoch: reader.grant.recipientAuthorityEpoch }) };
			const scopeDigest = collaborationDigest([resourceRef, input.representation, readScope, "collaboration_artifact_review"]);
			const prior = this.db.query<{ data: string }, [string]>("SELECT data FROM security_holds WHERE source_key=?").get(`artifact:${scopeDigest}`);
			if (prior) return JSON.parse(prior.data);
			const dependent = this.assertAgentReadExecution(binding);
			const id = crypto.randomUUID();
			const hold: ArtifactSecurityHold = { id, decisionId: id, revision: 1, source: "collaboration_artifact", purpose: "collaboration_artifact_review", state: "pending", resourceRef, ...(input.summary ? { summary: input.summary } : {}),
				representation: input.representation, readScope, scopeDigest, readOperationId: input.readOperationId, ownerPrincipalRef: input.ownerPrincipalRef,
				answerSubmissionId: null, reviewReceipt: null, readArguments: input.readArguments, invalidationReason: null,
				continuation: { id: crypto.randomUUID(), originInputSeq: input.originInputSeq, originOwnerInputRevision: binding.ownerInputRevision, settledReceipt: null, state: "unrequested",
					resumeSubmissionId: null, reviewedScopeDigest: null, targetBinding: null, boundScopeDigest: null, dispatchReceiptId: null, releaseReceiptId: null } };
			this.db.query("INSERT INTO security_holds(id,source_key,data) VALUES (?,?,?)").run(id, `artifact:${scopeDigest}`, JSON.stringify(hold));
			const now = new Date().toISOString();
			this.insertDecision({ id, revision: 1, ownerConv: binding.convId, scope: `security:${binding.convId}`, workId: null, sourceSessionPath: null, sourceRequestId: id, sourceCommandSeq: null, legacyActionId: null,
				method: "confirm", permission: false, required: false, payload: { kind: "security-check", purpose: "collaboration_artifact_review", holdId: id, scopeDigest }, bindingState: "closed", deadlineAt: null,
				status: "pending", submissionId: null, submissionRevision: null, submissionMode: null, answer: null, commandId: null, answerRoute: null, supersededBy: null, reason: null, createdAt: now, updatedAt: now });
			if (binding.activationId !== null) {
				const activation = this.getAgentActivation(binding.activationId);
				if (!activation) throw new CollaborationStoreError("binding_conflict");
				this.db.query("INSERT INTO agent_question_links(decision_id,request_id,activation_id,read_operation_id,origin_input_seq) VALUES (?,?,?,?,?)").run(id, dependent?.id ?? null, activation.id, input.readOperationId, input.originInputSeq);
				if (dependent && !agentRequestTerminal(dependent.state)) this.writeAgentRequest({ ...dependent, state: "waiting_owner", revision: dependent.revision + 1 }, dependent.revision);
			}
			return hold;
		}).immediate();
	}

	private assertArtifactHold(hold: ArtifactSecurityHold, binding: CollaborationBinding, gate: CollaborationGate): void {
		const grant = this.agentGrant(hold.readScope.artifactGrantId);
		if (!grant || grant.revoked) throw new CollaborationStoreError("artifact_revoked", 410);
		const artifact = this.assertArtifactGrant(grant, binding, gate);
		if (grant.revision !== hold.readScope.grantRevision || artifact.sha256 !== hold.resourceRef.originalSha256 ||
			binding.ownerInputRevision !== hold.continuation.originOwnerInputRevision || hold.state === "invalidated" ||
			hold.continuation.state === "invalidated" || hold.continuation.state === "cancelled") throw new CollaborationStoreError("artifact_review_stale");
		const actual: ArtifactReadBinding = { inputId: binding.inputId, activationId: binding.activationId, managedBindingDigest: collaborationDigest(binding) };
		const expected = hold.continuation.targetBinding ?? { inputId: hold.readScope.inputId, activationId: hold.readScope.activationId, managedBindingDigest: hold.readScope.managedBindingDigest };
		if (!isDeepStrictEqual(actual, expected)) throw new CollaborationStoreError("artifact_review_stale");
	}

	reviewArtifactHold(input: { readonly holdId: string; readonly expectedRevision: number; readonly submissionId: string; readonly scopeDigest: string; readonly choice: "allow" | "deny" | "cancel"; readonly ownerPrincipalRef: string }, binding: CollaborationBinding, gate: CollaborationGate): ArtifactReviewReceipt {
		return this.db.transaction(() => {
			const hold = this.artifactSecurityHold(input.holdId);
			if (!hold) throw new CollaborationStoreError("hold_not_found", 404);
			if (hold.ownerPrincipalRef !== input.ownerPrincipalRef) throw new CollaborationStoreError("owner_mismatch", 403);
			const key = JSON.stringify(["artifact-review", input.submissionId]);
			const prior = this.agentOperation<ArtifactReviewReceipt>(key, input);
			if (prior) return prior;
			if (hold.revision !== input.expectedRevision || hold.state !== "pending" || hold.scopeDigest !== input.scopeDigest) throw new CollaborationStoreError("artifact_review_conflict");
			this.assertArtifactHold(hold, binding, gate);
			let state: ArtifactReviewReceipt["reviewState"];
			switch (input.choice) {
				case "allow": state = "allowed"; break;
				case "deny": state = "denied"; break;
				case "cancel": state = "cancelled"; break;
				default: return collaborationNever(input.choice);
			}
			const revision = hold.revision + 1;
			this.writeArtifactHold({ ...hold, state, revision, answerSubmissionId: input.submissionId, reviewReceipt: { decisionRevision: revision, choice: input.choice } });
			const receipt: ArtifactReviewReceipt = { kind: "collaboration_artifact_review", holdId: hold.id, decisionId: hold.decisionId, revision, submissionId: input.submissionId,
				scopeDigest: hold.scopeDigest, reviewState: state, resource: { requestId: hold.resourceRef.requestId, artifactId: hold.resourceRef.artifactId, resultId: hold.resourceRef.resultId }, effect: "review_recorded", contentReleased: false };
			return this.saveAgentOperation(binding.convId, { key, payload: input, receipt });
		}).immediate();
	}

	settleArtifactRead(holdId: string, evidence: { readonly settlementId: string; readonly ownedInFlight: number; readonly reconciled: boolean }, binding: CollaborationBinding): ArtifactSecurityHold {
		return this.db.transaction(() => {
			const hold = this.artifactSecurityHold(holdId);
			if (hold && hold.continuation.targetBinding !== null) {
				const actual: ArtifactReadBinding = { inputId: binding.inputId, activationId: binding.activationId, managedBindingDigest: collaborationDigest(binding) };
				if (!evidence.settlementId || evidence.ownedInFlight !== 0 || !evidence.reconciled || binding.readContinuationId !== hold.continuation.id ||
					!isDeepStrictEqual(actual, hold.continuation.targetBinding)) throw new CollaborationStoreError("artifact_read_not_settled");
				// Settlement reconciles this exact dispatched input even after owner steer; it grants no release.
				if (!this.db.query(`SELECT seq FROM events WHERE type='agent.collaboration.read.settled' AND ${EVENT_REF}=?`).get(holdId)) {
					this.appendEvent(binding.convId, "agent.collaboration.read.settled", { holdId, ...evidence, binding: actual });
				}
				return hold;
			}
			if (!hold || !evidence.settlementId || evidence.ownedInFlight !== 0 || !evidence.reconciled ||
				hold.readScope.inputId !== binding.inputId || hold.readScope.activationId !== binding.activationId || hold.readScope.managedBindingDigest !== collaborationDigest(binding)) throw new CollaborationStoreError("artifact_read_not_settled");
			this.assertAgentBinding(binding);
			if (hold.continuation.settledReceipt !== null) return hold;
			return this.writeArtifactHold({ ...hold, revision: hold.revision + 1, continuation: { ...hold.continuation, settledReceipt: { inputId: binding.inputId, activationId: binding.activationId, managedBindingDigest: collaborationDigest(binding), settlementId: evidence.settlementId } } });
		}).immediate();
	}

	resumeArtifactRead(input: { readonly holdId: string; readonly expectedRevision: number; readonly resumeSubmissionId: string; readonly readOperationId: string; readonly scopeDigest: string; readonly ownerPrincipalRef: string }, binding: CollaborationBinding, gate: CollaborationGate) {
		return this.db.transaction(() => {
			const hold = this.artifactSecurityHold(input.holdId);
			if (!hold) throw new CollaborationStoreError("hold_not_found", 404);
			if (hold.ownerPrincipalRef !== input.ownerPrincipalRef || binding.convId !== hold.readScope.granteeConv) throw new CollaborationStoreError("owner_mismatch", 403);
			type Receipt = { holdId: string; readOperationId: string; continuationId: string; revision: number; resumeSubmissionId: string; scopeDigest: string; resumeState: ArtifactSecurityHold["continuation"]["state"]; contentReleased: false };
			const key = JSON.stringify(["artifact-resume", input.resumeSubmissionId]);
			const prior = this.agentOperation<Receipt>(key, input);
			if (prior) return { ...prior, resumeState: hold.continuation.state };
			if (hold.revision !== input.expectedRevision || hold.scopeDigest !== input.scopeDigest || hold.readOperationId !== input.readOperationId || hold.continuation.resumeSubmissionId !== null) throw new CollaborationStoreError("artifact_resume_conflict");
			switch (hold.state) {
				case "pending": throw new CollaborationStoreError("document_review_pending");
				case "denied": throw new CollaborationStoreError("document_review_denied", 403);
				case "cancelled": throw new CollaborationStoreError("document_review_cancelled");
				case "invalidated": throw new CollaborationStoreError("artifact_review_stale");
				case "allowed": break;
				default: return collaborationNever(hold.state);
			}
			this.assertArtifactHold(hold, binding, gate);
			if (!hold.continuation.settledReceipt) throw new CollaborationStoreError("artifact_read_not_settled");
			this.assertAgentReadExecution(binding, hold);
			const released = hold.continuation.releaseReceiptId !== null;
			if (!released && hold.continuation.state !== "unrequested") throw new CollaborationStoreError("artifact_resume_conflict");
			const next = this.writeArtifactHold({ ...hold, revision: hold.revision + 1, continuation: { ...hold.continuation,
				state: released ? hold.continuation.state : "queued", resumeSubmissionId: input.resumeSubmissionId, reviewedScopeDigest: hold.scopeDigest } });
			if (!released) {
				const intent: CollaborationIntent = { origin: "collaboration_artifact_read", holdId: hold.id, readOperationId: hold.readOperationId, continuationId: hold.continuation.id, reviewedScopeDigest: hold.scopeDigest };
				this.appendEvent(binding.convId, "agent.collaboration.input", intent);
			}
			const receipt: Receipt = { holdId: hold.id, readOperationId: hold.readOperationId, continuationId: hold.continuation.id, revision: next.revision, resumeSubmissionId: input.resumeSubmissionId, scopeDigest: hold.scopeDigest, resumeState: next.continuation.state, contentReleased: false };
			return this.saveAgentOperation(binding.convId, { key, payload: input, receipt });
		}).immediate();
	}

	nextArtifactReadInput(conv: string): { readonly hold: ArtifactSecurityHold; readonly seq: number } | null {
		const row = this.db.query<{ data: string; seq: number }, [string]>(`
			SELECT h.data,e.seq FROM security_holds h INDEXED BY artifact_holds_moving
				CROSS JOIN events e ON e.type='agent.collaboration.input' AND ${E_REF}=json_extract(h.data,'$.continuation.id')
			WHERE json_extract(h.data,'$.continuation.state') IN ('queued','dispatched','unknown') AND json_extract(h.data,'$.continuation.state')='queued'
				AND json_extract(h.data,'$.state')='allowed' AND e.conv=? AND json_extract(e.data,'$.origin')='collaboration_artifact_read'
				AND json_extract(e.data,'$.holdId')=h.id ORDER BY e.seq LIMIT 1`).get(conv);
		return row ? { hold: JSON.parse(row.data), seq: row.seq } : null;
	}

	admitArtifactRead(input: { readonly holdId: string; readonly expectedRevision: number; readonly previousBinding: CollaborationBinding;
		readonly wireMessage: string }, fresh: CollaborationBinding, gate: CollaborationGate): StoredEvent {
		return this.db.transaction(() => {
			const next = this.nextArtifactReadInput(fresh.convId);
			if (!next || next.hold.id !== input.holdId || next.hold.revision !== input.expectedRevision ||
				!isDeepStrictEqual(this.agentBinding(fresh.convId), input.previousBinding)) throw new CollaborationStoreError("artifact_resume_conflict");
			if (this.lastSeq(fresh.convId, "message.user") !== fresh.ownerInputRevision ||
				this.pendingMainUsers(fresh.convId).length || this.mainTurn(fresh.convId)) throw new CollaborationStoreError("conversation_busy");
			const hold = this.dispatchArtifactRead({ holdId: input.holdId, fresh }, input.previousBinding, gate);
			const source: MainInputSource = { origin: "collaboration_artifact_read", input_ref: { holdId: hold.id, readOperationId: hold.readOperationId,
				continuationId: hold.continuation.id, reviewedScopeDigest: hold.scopeDigest } };
			return this.appendEvent(fresh.convId, "main.input", { ...source, session_path: fresh.sessionPath, handoff: null,
				input_id: fresh.inputId, wire_message: input.wireMessage, native_identity: true, authored_binding: fresh });
		}).immediate();
	}

	dispatchArtifactRead(input: string | { readonly holdId: string; readonly fresh: CollaborationBinding }, binding: CollaborationBinding, gate: CollaborationGate): ArtifactSecurityHold {
		return this.db.transaction(() => {
			const holdId = typeof input === "string" ? input : input.holdId;
			const hold = this.artifactSecurityHold(holdId);
			if (!hold || hold.state !== "allowed" || hold.continuation.state !== "queued" || !hold.continuation.settledReceipt || hold.continuation.targetBinding !== null) throw new CollaborationStoreError("artifact_resume_conflict");
			this.assertArtifactHold(hold, binding, gate);
			this.assertAgentReadExecution(binding, hold);
			if (binding.activationId !== null) {
				const active = this.getAgentActivation(binding.activationId);
				if (!active?.quiesced) throw new CollaborationStoreError("request_blocked");
			}
			const fresh: CollaborationBinding = { ...binding, inputId: typeof input === "string" ? crypto.randomUUID() : input.fresh.inputId,
				activationId: null, readContinuationId: hold.continuation.id };
			if (typeof input !== "string" && (!isDeepStrictEqual(fresh, input.fresh) || fresh.inputId === binding.inputId)) throw new CollaborationStoreError("artifact_review_stale");
			const targetBinding: ArtifactReadBinding = { inputId: fresh.inputId, activationId: fresh.activationId, managedBindingDigest: collaborationDigest(fresh) };
			const dispatch = this.appendEvent(binding.convId, "agent.collaboration.read.dispatch", { holdId, readOperationId: hold.readOperationId, continuationId: hold.continuation.id, targetBinding });
			this.recordAgentBinding(fresh);
			return this.writeArtifactHold({ ...hold, revision: hold.revision + 1, continuation: { ...hold.continuation, state: "dispatched", targetBinding,
				boundScopeDigest: collaborationDigest([hold.scopeDigest, hold.continuation.id, targetBinding]), dispatchReceiptId: String(dispatch.seq) } });
		}).immediate();
	}

	claimArtifactRelease(input: { readonly holdId: string; readonly expectedRevision: number; readonly representation: ArtifactSecurityHold["representation"] }, binding: CollaborationBinding, gate: CollaborationGate): ArtifactReleaseReceipt {
		return this.db.transaction(() => {
			const hold = this.artifactSecurityHold(input.holdId);
			if (!hold || hold.revision !== input.expectedRevision || hold.state !== "allowed" || hold.continuation.releaseReceiptId !== null ||
				!isDeepStrictEqual(input.representation, hold.representation) || !["unrequested", "dispatched"].includes(hold.continuation.state)) throw new CollaborationStoreError("artifact_review_stale");
			if (this.db.query(`SELECT seq FROM events WHERE type='agent.collaboration.read.settled' AND ${EVENT_REF}=?`).get(hold.id)) throw new CollaborationStoreError("artifact_read_not_settled");
			this.assertArtifactHold(hold, binding, gate);
			this.assertAgentReadExecution(binding, hold);
			if (hold.continuation.targetBinding === null && hold.continuation.settledReceipt !== null) throw new CollaborationStoreError("artifact_resume_required");
			const receipt: ArtifactReleaseReceipt = { kind: "collaboration_artifact", readOperationId: hold.readOperationId, holdId: hold.id, requestId: hold.resourceRef.requestId, artifactId: hold.resourceRef.artifactId,
				grantRevision: hold.readScope.grantRevision, representationSha256: hold.representation.sha256, scopeDigest: hold.scopeDigest,
				continuationId: hold.continuation.targetBinding === null ? null : hold.continuation.id, boundScopeDigest: hold.continuation.boundScopeDigest, releaseState: "claimed" };
			const event = this.appendEvent(binding.convId, "agent.collaboration.release", receipt);
			this.writeArtifactHold({ ...hold, revision: hold.revision + 1, continuation: { ...hold.continuation, releaseReceiptId: String(event.seq) } });
			return receipt;
		}).immediate();
	}

	recordArtifactDelivery(input: { readonly holdId: string; readonly dispatchReceiptId: string | null; readonly releaseReceiptId: string | null; readonly state: "released" | "unknown" }, binding: ArtifactReadBinding): ArtifactSecurityHold {
		return this.db.transaction(() => {
			const hold = this.artifactSecurityHold(input.holdId);
			if (!hold || hold.continuation.dispatchReceiptId !== input.dispatchReceiptId || hold.continuation.releaseReceiptId !== input.releaseReceiptId ||
				!isDeepStrictEqual(hold.continuation.targetBinding ?? { inputId: hold.readScope.inputId, activationId: hold.readScope.activationId, managedBindingDigest: hold.readScope.managedBindingDigest }, binding)) throw new CollaborationStoreError("artifact_delivery_conflict");
			if (hold.continuation.state === "released" || hold.continuation.state === "invalidated" || hold.continuation.state === "cancelled") return hold;
			if (input.state === "released" && input.releaseReceiptId === null) throw new CollaborationStoreError("artifact_delivery_conflict");
			if (input.dispatchReceiptId === null && input.releaseReceiptId === null) throw new CollaborationStoreError("artifact_delivery_conflict");
			this.appendEvent(hold.readScope.granteeConv, "agent.collaboration.release.evidence", { ...input, binding });
			return this.writeArtifactHold({ ...hold, revision: hold.revision + 1, continuation: { ...hold.continuation, state: input.state } });
		}).immediate();
	}

	markAgentStageUnknown(transferId: string, expectedRevision: number): AgentArtifactStage {
		return this.db.transaction(() => {
			const stage = this.agentStage(transferId);
			if (!stage || stage.state !== "staging" || stage.revision !== expectedRevision) throw new CollaborationStoreError("stage_conflict");
			const next: AgentArtifactStage = { ...stage, state: "unknown", revision: stage.revision + 1, errorCode: "export_unknown" };
			this.db.query("UPDATE agent_artifact_stages SET data=? WHERE transfer_id=? AND revision=?").run(JSON.stringify(next), transferId, expectedRevision);
			return next;
		}).immediate();
	}

	/**
	 * Todo 24: why a request still keeps its collaboration files (its row is missing, it is open, or an execution of it is running
	 * or unknown), or null once it ended for good. A final request takes no new file, grant or reader, so null cannot turn back.
	 */
	agentRequestKeep(requestId: string): string | null {
		const request = this.getAgentRequest(requestId);
		if (!request) return "request_unknown";
		if (!agentRequestTerminal(request.state)) return "request_open";
		const activations = this.agentActivations(request.id);
		if (activations.some(a => a.state === "unknown")) return "activation_unknown";
		if (activations.some(a => a.state !== "queued" && a.state !== "rejected" && !a.quiesced)) return "activation_running";
		return null;
	}

	/**
	 * Todo 24: why a collaboration artifact must stay, or null when nothing keeps it. The housekeeping listing shows this reason and
	 * trashAgentArtifact refuses on it, so a candidate and its deletion share one rule. An artifact no request took (an unbound stage
	 * seal) is free only when its stage can never be used again (invalidated).
	 */
	private agentArtifactKeep(artifact: AgentArtifact): string | null {
		if (artifact.requestId !== null) {
			const keep = this.agentRequestKeep(artifact.requestId);
			if (keep) return keep;
		} else {
			const row = this.db.query<{ data: string }, [string]>("SELECT data FROM agent_artifact_stages WHERE artifact_id=?").get(artifact.id);
			// A sealed stage is staged until a binding change or a revoke invalidates it (deny and cancel come before any seal).
			const stage: AgentArtifactStage | null = row ? JSON.parse(row.data) : null;
			if (stage?.state !== "invalidated") return "stage_open";
		}
		for (const row of this.db.query<{ data: string }, [string]>("SELECT data FROM agent_artifact_grants WHERE artifact_id=?").all(artifact.id)) {
			const grant: ArtifactGrant = JSON.parse(row.data);
			if (!grant.revoked) return "grant_live";
			if (this.agentReaders(grant).length > 0) return "reader_active";
		}
		if (this.db.query("SELECT transfer_id FROM agent_artifact_stages WHERE (artifact_id=? OR json_extract(data,'$.source.artifactId')=?) AND state IN ('awaiting_transfer_authority','ready','staging','unknown')").get(artifact.id, artifact.id)) return "transfer_active";
		if (this.db.query("SELECT id FROM security_holds WHERE json_extract(data,'$.resourceRef.artifactId')=? AND json_extract(data,'$.continuation.state') IN ('queued','dispatched','unknown')").get(artifact.id)) return "hold_active";
		return null;
	}

	/**
	 * Housekeeping candidates: sealed collaboration files whose owner ended (a final or unknown request, or a dead or unknown unbound
	 * stage) and that no live grant keeps, each with the reason it must still stay (null = deletable). Listing changes nothing;
	 * trashAgentArtifact repeats the same check at the operator's selection.
	 */
	agentArtifactCleanupRows(): readonly { readonly artifactId: string; readonly sealedName: string; readonly bytes: number; readonly state: string; readonly keep: string | null }[] {
		return this.db.query<{ data: string }, []>(`SELECT a.data FROM agent_artifacts a INDEXED BY agent_artifacts_kept LEFT JOIN agent_requests r ON r.id=a.request_id
			WHERE a.state<>'trashed' AND NOT EXISTS (SELECT 1 FROM agent_artifact_grants g WHERE g.artifact_id=a.id AND g.revoked=0)
			AND ((a.request_id IS NOT NULL AND (r.id IS NULL OR r.state IN ${AGENT_REQUEST_FINAL_SQL}))
				OR (a.request_id IS NULL AND NOT EXISTS (SELECT 1 FROM agent_artifact_stages s WHERE s.artifact_id=a.id AND s.state='staged'))) ORDER BY a.id`).all()
			.map(row => JSON.parse(row.data) as AgentArtifact)
			.map(artifact => ({ artifactId: artifact.id, sealedName: artifact.sealedName, bytes: artifact.bytes, state: artifact.state, keep: this.agentArtifactKeep(artifact) }));
	}

	/** Todo 24: the artifact row that names a sealed file, a live one before a tombstone, or null for a file no row names. */
	agentArtifactBySealedName(sealedName: string): AgentArtifact | null {
		const row = this.db.query<{ data: string }, [string]>("SELECT data FROM agent_artifacts WHERE sealed_name=? ORDER BY state='trashed' LIMIT 1").get(sealedName);
		return row ? JSON.parse(row.data) : null;
	}

	trashAgentArtifact(artifactId: string): AgentArtifact {
		return this.db.transaction(() => {
			const artifact = this.agentArtifact(artifactId);
			if (!artifact) throw new CollaborationStoreError("artifact_not_found", 404);
			if (artifact.state === "trashed") return artifact;
			if (this.agentArtifactKeep(artifact) !== null) throw new CollaborationStoreError("artifact_busy");
			const tombstone: AgentArtifact = { ...artifact, state: "trashed" };
			this.db.query("UPDATE agent_artifacts SET data=? WHERE id=?").run(JSON.stringify(tombstone), artifactId);
			return tombstone;
		}).immediate();
	}

	acceptCollaborationPermissionOutcome(outcome: CollaborationPermissionOutcome, binding: CollaborationBinding, gate: CollaborationGate) {
		return this.db.transaction(() => {
			const key = JSON.stringify(["permission", outcome.decisionId, outcome.decisionRevision, outcome.continuationId]);
			type Receipt = { readonly decisionId: string; readonly continuationId: string; readonly inputSeq: number };
			const prior = this.agentOperation<Receipt>(key, outcome);
			if (prior) return prior;
			this.assertCollaborationPermission(outcome, binding, gate);
			const intent: CollaborationIntent = { origin: "agent_tool_permission", outcome };
			const input = this.appendEvent(binding.convId, "agent.collaboration.input", intent);
			return this.saveAgentOperation(binding.convId, { key, payload: outcome, receipt: { decisionId: outcome.decisionId, continuationId: outcome.continuationId, inputSeq: input.seq } });
		}).immediate();
	}

	/** Only the shared dispatcher allocates the continuation, once per exact stored outcome. */
	dispatchCollaborationPermission(outcome: CollaborationPermissionOutcome, binding: CollaborationBinding, gate: CollaborationGate): AgentActivation {
		return this.db.transaction(() => {
			const key = JSON.stringify(["permission-dispatch", outcome.decisionId, outcome.decisionRevision, outcome.continuationId]);
			const prior = this.agentOperation<{ readonly activationId: string }>(key, outcome);
			if (prior) {
				const activation = this.getAgentActivation(prior.activationId);
				if (!activation) throw new CollaborationStoreError("activation_not_found");
				return activation;
			}
			this.assertCollaborationPermission(outcome, binding, gate);
			const blocked = this.getAgentActivation(outcome.blockedActivationId), request = this.getAgentRequest(outcome.collaborationRequestId);
			if (!blocked?.quiesced || !request) throw new CollaborationStoreError("request_blocked");
			const accepted = this.acceptCollaborationPermissionOutcome(outcome, binding, gate);
			const activation = this.newAgentActivation(request, "owner_answer", { seq: accepted.inputSeq });
			this.saveAgentOperation(binding.convId, { key, payload: outcome, receipt: { activationId: activation.id } });
			return activation;
		}).immediate();
	}

	/** Q1: an owner input on the conversation since this execution input (the execution was overtaken, so its request is parked). */
	agentInputOvertaken(binding: CollaborationBinding): boolean {
		return this.lastSeq(binding.convId, "message.user") > binding.ownerInputRevision;
	}

	/** Q1: the request waits on its own 294 card, unanswered or answered with its continuation not yet admitted. */
	private agentRequestHeldOnPermission(requestId: string): boolean {
		return this.getAgentRequest(requestId)?.state === "waiting_owner" && this.db.query(`SELECT 1 FROM agent_question_links l
			CROSS JOIN agent_tool_requests t ON t.decision_id=l.decision_id AND t.collaboration_request_id=l.request_id CROSS JOIN decisions d ON d.id=l.decision_id
			WHERE l.request_id=?1 AND (d.status='pending' OR EXISTS (SELECT 1 FROM agent_activations a WHERE a.request_id=?1
				AND json_extract(a.data,'$.direction')='owner_answer' AND a.state='queued')) LIMIT 1`).get(requestId) !== null;
	}

	/**
	 * Q1: the owner's deny or cancel of a parked request's card ends that request only (the requester is told once); the stored
	 * outcome is re-read and consumed once, like dispatchCollaborationPermission.
	 */
	endParkedPermission(outcome: CollaborationPermissionOutcome, binding: CollaborationBinding, gate: CollaborationGate): AgentRequest {
		return this.db.transaction(() => {
			const key = JSON.stringify(["permission-parked", outcome.decisionId, outcome.decisionRevision, outcome.continuationId]);
			const request = this.getAgentRequest(outcome.collaborationRequestId);
			if (!request) throw new CollaborationStoreError("request_not_found", 404);
			if (this.agentOperation<{ readonly requestId: string }>(key, outcome)) return request;
			if (outcome.outcome === "allowed" || !this.agentInputOvertaken(binding)) throw new CollaborationStoreError("permission_outcome_conflict");
			this.assertCollaborationPermission(outcome, binding, gate);
			this.refuseAgentRequest(request, `permission_${outcome.outcome}`);
			this.saveAgentOperation(binding.convId, { key, payload: outcome, receipt: { requestId: request.id } });
			return this.getAgentRequest(request.id)!;
		}).immediate();
	}

	/**
	 * Todo 23 (F1/F7): a 294 card closed by revoke-all has no outcome to continue with, so the collaboration request it held (parked or not)
	 * ends here, inside the revoke transaction, and its requester is told once.
	 */
	private endRevokedCardRequests(decisionIds: readonly string[]): void {
		for (const decisionId of decisionIds) {
			const row = this.db.query<{ collaboration_request_id: string | null }, [string]>("SELECT collaboration_request_id FROM agent_tool_requests WHERE decision_id=?").get(decisionId);
			if (row?.collaboration_request_id) this.refuseHeldAgentRequest(row.collaboration_request_id, "agent_access_blocked");
		}
	}

	/**
	 * F4 (operator Q1 decision): the owner's Stop on an agent ends each of its requests held on their own 294 card (parked or waiting), and
	 * only those; any queued continuation is rejected and each requester is told once. Todo-18 Stop semantics stay as they are otherwise.
	 */
	endHeldOnOwnerStop(conv: string): number {
		return this.db.transaction(() => {
			let ended = 0;
			for (const row of this.db.query<{ data: string }, [string]>("SELECT data FROM agent_requests WHERE target_conv=? AND state='waiting_owner'").all(conv)) {
				const request: AgentRequest = JSON.parse(row.data);
				if (!this.agentRequestHeldOnPermission(request.id)) continue;
				for (const activation of this.agentActivations(request.id)) {
					if (activation.direction === "owner_answer" && activation.state === "queued") {
						this.writeAgentActivation({ ...activation, state: "rejected", quiesced: true, revision: activation.revision + 1 }, activation.revision);
					}
				}
				this.refuseAgentRequest(request, "owner_stop");
				ended += 1;
			}
			return ended;
		}).immediate();
	}

	/** F3: the parked request's queued deny/cancel continuation is rejected and the request ends with that outcome (requester told once). */
	private endRefusedParkedContinuation(request: AgentRequest): void {
		for (const activation of this.agentActivations(request.id)) {
			if (activation.direction !== "owner_answer" || activation.state !== "queued") continue;
			const intent = this.getEvent(activation.inputSeq)?.data as CollaborationIntent | undefined;
			if (intent?.origin !== "agent_tool_permission" || intent.outcome.outcome === "allowed") continue;
			this.writeAgentActivation({ ...activation, state: "rejected", quiesced: true, revision: activation.revision + 1 }, activation.revision);
			this.refuseHeldAgentRequest(request.id, `permission_${intent.outcome.outcome}`);
			return;
		}
	}

	/** A definite refusal of a held request's continuation ends that request only, never the collaboration around it. */
	refuseHeldAgentRequest(requestId: string, code: string): void {
		this.db.transaction(() => {
			const request = this.getAgentRequest(requestId);
			if (request && !agentRequestTerminal(request.state) && request.state !== "cancel_requested") this.refuseAgentRequest(request, code);
		}).immediate();
	}

	/** Todo 23: the stages whose owner decision the execution `activationId` asked; its settle may continue them. */
	collaborationStageTransfers(activationId: string): string[] {
		return this.db.query<{ transfer_id: string }, [string]>("SELECT transfer_id FROM agent_question_links WHERE activation_id=? AND transfer_id IS NOT NULL ORDER BY rowid")
			.all(activationId).map(row => row.transfer_id);
	}

	/**
	 * Todo 23 (Q2): the one continuation of an owner-answered stage, allocated once by CAS when its outcome is final and the asking turn
	 * settled. A stage of a collaboration execution continues as an owner_answer activation of that request (the 294 path); a stage of
	 * an owner turn is a queued input of that conversation (nextStageInput). Null while the export runs or the asking turn is still open.
	 */
	dispatchCollaborationStage(transferId: string, gate: CollaborationGate): { readonly conv: string; readonly activation: AgentActivation | null } | null {
		return this.db.transaction(() => {
			const stage = this.agentStage(transferId);
			const decisionRevision = stage?.decisionId ? stage.decisionRevision : null;
			if (!stage || decisionRevision === null) throw new CollaborationStoreError("stage_not_found", 404);
			const key = JSON.stringify(["stage-dispatch", transferId, decisionRevision, stage.continuationId]);
			const prior = this.agentOperation<{ readonly conv: string; readonly activationId: string | null }>(key, { transferId });
			if (prior) return { conv: prior.conv, activation: prior.activationId === null ? null : this.getAgentActivation(prior.activationId) };
			if (!STAGE_OUTCOMES.has(stage.state)) return null;
			const asking = stage.sourceBinding.activationId === null ? null : this.getAgentActivation(stage.sourceBinding.activationId);
			if (asking && !asking.quiesced) return null;
			this.assertCollaborationStage(stage, gate);
			const intent: CollaborationIntent = { origin: "collaboration_stage", transferId, continuationId: stage.continuationId, decisionRevision };
			const event = this.appendEvent(stage.sourceBinding.convId, "agent.collaboration.input", intent);
			const request = stage.originRequestId === null ? null : this.getAgentRequest(stage.originRequestId);
			const activation = request ? this.newAgentActivation(request, "owner_answer", { seq: event.seq }) : null;
			this.saveAgentOperation(stage.sourceBinding.convId, { key, payload: { transferId }, receipt: { conv: stage.sourceBinding.convId, activationId: activation?.id ?? null } });
			return { conv: stage.sourceBinding.convId, activation };
		}).immediate();
	}

	/** Re-read at allocation and at admission: the answered decision, the asking binding's session, lifecycle and authority. */
	private assertCollaborationStage(stage: AgentArtifactStage, gate: CollaborationGate): void {
		const decision = stage.decisionId ? this.getDecision(stage.decisionId) : null;
		if (!decision || decision.revision !== stage.decisionRevision || decision.submissionId === null || !["delivered", "closed"].includes(decision.status)) {
			throw new CollaborationStoreError("transfer_scope_changed");
		}
		const source = stage.sourceBinding;
		if (this.getConversation(source.convId)?.threadId !== source.sessionPath) throw new CollaborationStoreError("transfer_scope_changed");
		if (source.agentId !== null && this.ensureAgentLifecycle(source.agentId) !== source.lifecycleEpoch) throw new CollaborationStoreError("lifecycle_conflict");
		if (gate.mode === "authority" && source.agentId !== null) {
			const access = gate.access(this.db, source.agentId);
			if (access.accessState !== "open") throw new CollaborationStoreError("agent_access_blocked", 403);
			if (access.authorityEpoch !== stage.sourceAuthorityEpoch) throw new CollaborationStoreError("authority_epoch_mismatch");
		}
		// No request to continue (an owner turn, or a root requester's reply run): only that same binding may still continue it.
		if (stage.originRequestId === null) {
			if (!isDeepStrictEqual(this.agentBinding(source.convId), source)) throw new CollaborationStoreError("transfer_scope_changed");
			return;
		}
		const request = this.getAgentRequest(stage.originRequestId);
		if (!request || agentRequestTerminal(request.state) || request.state === "cancel_requested") throw new CollaborationStoreError("transfer_scope_changed");
	}

	/** What the continuation tells the source model: the stage outcome and, once sealed, the artifact it may send. */
	collaborationStagePayload(transferId: string): Record<string, unknown> {
		const stage = this.agentStage(transferId);
		if (!stage) throw new CollaborationStoreError("stage_not_found", 404);
		const artifact = stage.state === "staged" && stage.artifactId ? this.agentArtifact(stage.artifactId) : null;
		return { transferId, continuationId: stage.continuationId, state: stage.state, targetAgentId: stage.target.agentId,
			...(artifact ? { artifactId: artifact.id, sha256: artifact.sha256, bytes: artifact.bytes, mediaType: artifact.mediaType, name: artifact.originalName } : {}),
			...(stage.errorCode ? { errorCode: stage.errorCode } : {}) };
	}

	/**
	 * Todo 23 (Q2): the oldest queued stage continuation on `conv` with no request to continue. Only while the binding that staged it is
	 * still the conversation's current one can it run; once anything else bound (its own admitted input included) it is skipped for good,
	 * so it is never repeated and never holds the queue.
	 */
	nextStageInput(conv: string): { readonly stage: AgentArtifactStage; readonly seq: number } | null {
		const current = this.agentBinding(conv);
		if (!current) return null;
		for (const row of this.db.query<{ seq: number; data: string }, [string, string]>(`SELECT e.seq, s.data FROM agent_artifact_stages s
			CROSS JOIN events e ON e.type='agent.collaboration.input' AND ${E_REF}=+s.continuation_id
			WHERE s.source_input_id=?1 AND s.origin_request_id IS NULL AND e.conv=?2 AND json_extract(e.data,'$.origin')='collaboration_stage'
			AND NOT EXISTS (SELECT 1 FROM events WHERE conv=?2 AND type='agent.collaboration.stage.rejected' AND ${EVENT_REF}=+s.continuation_id)
			ORDER BY e.seq`).all(current.inputId, conv)) {
			const stage: AgentArtifactStage = JSON.parse(row.data);
			if (isDeepStrictEqual(current, stage.sourceBinding)) return { stage, seq: row.seq };
		}
		return null;
	}

	/** F2: a definite refusal of an owner turn's stage continuation (before it crossed admission) ends it; it never holds the queue again. */
	rejectStageInput(transferId: string, code: string): void {
		this.db.transaction(() => {
			const stage = this.agentStage(transferId);
			if (!stage || stage.originRequestId !== null) return;
			this.appendEvent(stage.sourceBinding.convId, "agent.collaboration.stage.rejected", { transferId, continuationId: stage.continuationId, code });
		}).immediate();
	}

	/** The owner turn's stage continuation crosses the writer boundary once, under its own binding that names the stage. */
	admitStageInput(input: { readonly transferId: string; readonly previousBinding: CollaborationBinding; readonly wireMessage: string }, fresh: CollaborationBinding, gate: CollaborationGate): StoredEvent {
		return this.db.transaction(() => {
			const next = this.nextStageInput(fresh.convId);
			if (!next || next.stage.transferId !== input.transferId || !isDeepStrictEqual(this.agentBinding(fresh.convId), input.previousBinding) ||
				fresh.activationId !== null || fresh.readContinuationId !== undefined || fresh.stageContinuationId !== next.stage.continuationId ||
				fresh.inputId === input.previousBinding.inputId || fresh.sessionPath !== input.previousBinding.sessionPath ||
				fresh.lifecycleEpoch !== input.previousBinding.lifecycleEpoch) throw new CollaborationStoreError("stage_resume_conflict");
			if (this.lastSeq(fresh.convId, "message.user") !== fresh.ownerInputRevision || fresh.ownerInputRevision !== next.stage.sourceBinding.ownerInputRevision ||
				this.pendingMainUsers(fresh.convId).length || this.mainTurn(fresh.convId)) throw new CollaborationStoreError("conversation_busy");
			this.assertCollaborationStage(next.stage, gate);
			this.recordAgentBinding(fresh);
			const source: MainInputSource = { origin: "collaboration_stage", input_ref: { transferId: input.transferId, continuationId: next.stage.continuationId, activation_id: null } };
			return this.appendEvent(fresh.convId, "main.input", { ...source, session_path: fresh.sessionPath, handoff: null, input_id: fresh.inputId,
				wire_message: input.wireMessage, native_identity: true, authored_binding: fresh });
		}).immediate();
	}

	private assertCollaborationPermission(outcome: CollaborationPermissionOutcome, binding: CollaborationBinding, gate: CollaborationGate): void {
			if (gate.mode !== "authority" || binding.agentId === null) throw new CollaborationStoreError("authority_adapter_required", 503);
			if (!gate.permissionOutcome || !isDeepStrictEqual(gate.permissionOutcome(this.db, outcome.decisionId), outcome)) throw new CollaborationStoreError("permission_outcome_conflict");
			// 292 N6: re-read from stored values. `binding` is the asking execution's own stored binding (checked below), whose native
			// session and agent lifecycle must still be current; an owner turn or an independent request bound later does not replace it.
			if (this.getConversation(binding.convId)?.threadId !== binding.sessionPath) throw new CollaborationStoreError("permission_outcome_conflict");
			if (this.ensureAgentLifecycle(binding.agentId) !== binding.lifecycleEpoch) throw new CollaborationStoreError("lifecycle_conflict");
			const decision = this.getDecision(outcome.decisionId);
			const activation = this.getAgentActivation(outcome.blockedActivationId);
			const request = this.getAgentRequest(outcome.collaborationRequestId);
			const link = this.db.query<{ request_id: string; activation_id: string; origin_input_seq: number }, [string]>("SELECT request_id,activation_id,origin_input_seq FROM agent_question_links WHERE decision_id=?").get(outcome.decisionId);
			const access = gate.access(this.db, binding.agentId);
			// Q-07 (294 card values): the decision is a 294 grant card (permission:false, purpose agent_tool_grant); the link names
			// the asking execution's input; the outcome's origin input is that same execution input.
			const purpose = this.db.query<{ purpose: string }, [string]>("SELECT purpose FROM decision_purposes WHERE decision_id=?").get(outcome.decisionId)?.purpose;
			if (!decision || decision.revision !== outcome.decisionRevision || decision.submissionId === null ||
				!["delivered", "closed"].includes(decision.status) || decision.permission || purpose !== "agent_tool_grant" ||
				!activation || !request || !link || this.agentExecutionRequest(activation)?.id !== request.id || link.request_id !== request.id || link.activation_id !== activation.id ||
				link.origin_input_seq !== activation.inputSeq || activation.inputSeq !== outcome.originInputSeq ||
				!isDeepStrictEqual(activation.binding, binding) || activation.state !== "consumed" ||
				binding.lifecycleEpoch !== outcome.lifecycleEpoch || access.lifecycleEpoch !== outcome.lifecycleEpoch ||
				access.authorityEpoch !== outcome.authorityEpoch || access.policyRevision !== outcome.policyRevision) throw new CollaborationStoreError("permission_outcome_conflict");
			if (access.accessState !== "open") throw new CollaborationStoreError("agent_access_blocked", 403);
			if (agentRequestTerminal(request.state) || request.state === "cancel_requested" || this.agentRequestBlocked(request.id)) throw new CollaborationStoreError("request_blocked");
	}

	securityAllowedValues(): { revision: number; values: AllowedValue[] } {
		return this.db.transaction(() => ({
			revision: this.db.query<{ revision: number }, []>("SELECT revision FROM security_allow_revision WHERE id = 1").get()!.revision,
			values: this.db.query<{ data: string }, []>("SELECT data FROM security_allowed_values ORDER BY json_extract(data, '$.approvedAt'), id").all()
				.map((row): AllowedValue => {
					const value: AllowedValue = JSON.parse(row.data);
					return { ...value, scopes: value.scopes ?? ["transport"] };
				}),
		})).immediate();
	}

	securityBaselineTerms(): { revision: number; terms: SecurityBaselineTerm[] } {
		return this.db.transaction(() => ({
			revision: this.securityAllowedValues().revision,
			terms: this.db.query<{ data: string }, []>("SELECT data FROM security_baseline_terms ORDER BY rowid").all()
				.map((row): SecurityBaselineTerm => JSON.parse(row.data)),
		})).immediate();
	}

	addSecurityBaselineTerm(value: string, expectedRevision?: number): { revision: number; term: SecurityBaselineTerm } {
		const normalized = normalizeTerm(value.trim());
		if (normalized.length === 0) throw new SecurityBaselineError("term_invalid", "empty");
		if (normalized.length < 3) throw new SecurityBaselineError("term_invalid", "too_short");
		// The private-list predicate owns LOOPBACK. Public-account masking is not a loopback rejection.
		if (!normalized.match(PUBLIC_ACCOUNT) &&
			!findPrivate(normalized, { terms: [normalized], hashes: new Set() }).some((hit) => hit.rule === "private-list")) {
			throw new SecurityBaselineError("term_invalid", "loopback");
		}
		return this.db.transaction(() => {
			const revision = this.securityAllowedValues().revision;
			if (expectedRevision !== undefined && revision !== expectedRevision) throw new SecurityBaselineError("baseline_conflict", undefined, revision);
			if (this.db.query("SELECT id FROM security_baseline_terms WHERE value = ?").get(normalized)) throw new SecurityBaselineError("term_duplicate");
			const term: SecurityBaselineTerm = { id: crypto.randomUUID(), value: normalized, addedAt: new Date().toISOString() };
			this.db.query("INSERT INTO security_baseline_terms VALUES (?, ?, ?)").run(term.id, normalized, JSON.stringify(term));
			this.db.query("UPDATE security_allow_revision SET revision = revision + 1 WHERE id = 1").run();
			return { revision: revision + 1, term };
		}).immediate();
	}

	removeSecurityBaselineTerm(id: string, expectedRevision?: number): { revision: number; removed: number } {
		return this.db.transaction(() => {
			let revision = this.securityAllowedValues().revision;
			if (expectedRevision !== undefined && revision !== expectedRevision) throw new SecurityBaselineError("baseline_conflict", undefined, revision);
			const removed = this.db.query("DELETE FROM security_baseline_terms WHERE id = ?").run(id).changes;
			if (removed > 0) {
				this.db.query("UPDATE security_allow_revision SET revision = revision + 1 WHERE id = 1").run();
				revision++;
			}
			return { revision, removed };
		}).immediate();
	}

	setSecurityAllowScopes(id: string, scopes: readonly string[], expectedRevision?: number): { revision: number; value: AllowedValue } {
		if (scopes[0] !== "transport" || (scopes.length !== 1 && (scopes.length !== 2 || scopes[1] !== "repo"))) {
			throw new SecurityBaselineError("scopes_invalid");
		}
		return this.db.transaction(() => {
			const { revision, values } = this.securityAllowedValues();
			if (expectedRevision !== undefined && revision !== expectedRevision) throw new SecurityRuntimeError("allowlist_conflict", undefined, revision);
			const current = values.find((value) => value.id === id);
			if (!current) throw new SecurityBaselineError("allowlist_not_found");
			const value: AllowedValue = { ...current, scopes: scopes.length === 1 ? ["transport"] : ["transport", "repo"] };
			this.db.query("UPDATE security_allowed_values SET data = ? WHERE id = ?").run(JSON.stringify(value), id);
			this.db.query("UPDATE security_allow_revision SET revision = revision + 1 WHERE id = 1").run();
			return { revision: revision + 1, value };
		}).immediate();
	}

	/** The held messages and answers whose sending is not settled; every other one is read by its id or key. */
	openSecurityHolds(): SecurityHoldRecord[] {
		return this.db.query<{ data: string }, []>(`SELECT data FROM security_holds INDEXED BY security_holds_open WHERE json_extract(data,'$.state.status') IN ('pending','processing','unconfirmed')
			AND json_extract(data, '$.state.source') IN ('message','answer') ORDER BY rowid`).all().map((row) => JSON.parse(row.data));
	}

	securityHold(id: string): SecurityHoldRecord | null {
		const row = this.db.query<{ data: string }, [string]>("SELECT data FROM security_holds WHERE id = ? AND json_extract(data, '$.state.source') IN ('message','answer')").get(id);
		return row ? JSON.parse(row.data) : null;
	}

	securityHoldByKey(key: string): SecurityHoldRecord | null {
		const row = this.db.query<{ data: string }, [string]>("SELECT data FROM security_holds WHERE source_key = ? AND json_extract(data, '$.state.source') IN ('message','answer')").get(key);
		return row ? JSON.parse(row.data) : null;
	}

	createSecurityHold(record: SecurityHoldRecord): void {
		this.db.transaction(() => {
			const s = record.state;
			this.db.query("INSERT INTO security_holds (id, source_key, data) VALUES (?, ?, ?)").run(s.id, record.key, JSON.stringify(record));
			this.insertDecision({
				id: s.id, revision: s.revision, ownerConv: s.conv, scope: `security:${s.conv}`, workId: null,
				sourceSessionPath: null, sourceRequestId: s.id, sourceCommandSeq: null, legacyActionId: null,
				method: "confirm", permission: false, required: false, payload: { kind: "security-check", heldId: s.id },
				bindingState: "closed", deadlineAt: null, status: "pending",
				submissionId: null, submissionRevision: null, submissionMode: null, answer: null, commandId: null,
				answerRoute: null, supersededBy: null, reason: null, createdAt: s.createdAt, updatedAt: s.createdAt,
			});
		}).immediate();
	}

	private writeSecurityHold(record: SecurityHoldRecord): SecurityHoldRecord {
		const s = record.state;
		this.db.query("UPDATE security_holds SET data = ?, intent_submission = ? WHERE id = ?")
			.run(JSON.stringify(record), record.intent?.submissionId ?? null, s.id);
		const statuses = { pending: "pending", processing: "submitted", sent: "delivered", cancelled: "closed", failed: "needs_review", unconfirmed: "needs_review" } as const;
		this.db.query("UPDATE decisions SET revision = ?, status = ?, reason = ?, updated_at = ? WHERE id = ?")
			.run(s.revision, statuses[s.status], s.errorCode, new Date().toISOString(), s.id);
		return record;
	}

	claimSecurityHold(id: string, intent: SecurityIntent): { record: SecurityHoldRecord; fresh: boolean } {
		return this.db.transaction(() => {
			const record = this.securityHold(id);
			if (!record) throw new SecurityRuntimeError("held_conflict");
			if (record.intent !== null) {
				if (!isDeepStrictEqual(record.intent, intent)) throw new SecurityRuntimeError("held_conflict", record.state);
				return { record, fresh: false };
			}
			const reused = intent.submissionId === null ? null : this.db.query<{ id: string }, [string]>("SELECT id FROM security_holds WHERE intent_submission = ?").get(intent.submissionId);
			if (reused || record.state.status !== "pending" ||
				(intent.expectedRevision !== null && record.state.revision !== intent.expectedRevision)) throw new SecurityRuntimeError("held_conflict", record.state);
			const claimed = this.writeSecurityHold({ ...record, intent, state: {
				...record.state, revision: record.state.revision + 1,
				status: intent.send ? "processing" : "cancelled",
			} });
			return { record: claimed, fresh: true };
		}).immediate();
	}

	reserveSecurityDispatch(id: string, occurrences: readonly { canonicalValue?: string; value: string; kind: string; label: string }[], approver: SecurityApprover): SecurityHoldRecord {
		return this.db.transaction(() => {
			const record = this.securityHold(id);
			if (!record || record.state.status !== "processing" || record.dispatchReserved) throw new SecurityRuntimeError("held_conflict", record?.state);
			const remember = record.intent?.remember === true;
			let revision = this.securityAllowedValues().revision;
			if (remember) {
				let added = 0;
				for (const occurrence of occurrences) {
					const value = occurrence.canonicalValue ?? occurrence.value;
					const entry: AllowedValue = { id: crypto.randomUUID(), value, kind: occurrence.kind, label: occurrence.label,
						approvedAt: new Date().toISOString(), approvedBy: approver, heldId: id, scopes: ["transport"] };
					added += this.db.query("INSERT OR IGNORE INTO security_allowed_values VALUES (?, ?, ?)").run(entry.id, value, JSON.stringify(entry)).changes;
				}
				if (added > 0) {
					this.db.query("UPDATE security_allow_revision SET revision = revision + 1 WHERE id = 1").run();
					revision++;
				}
			}
			return this.writeSecurityHold({ ...record, dispatchReserved: true, state: {
				...record.state, revision: record.state.revision + 1, remembered: remember, allowlistRevision: revision,
			} });
		}).immediate();
	}

	updateSecurityHold(id: string, change: Partial<Pick<HeldState, "status" | "errorCode">>, receipt?: SecurityReceipt, intent?: SecurityIntent): SecurityHoldRecord {
		return this.db.transaction(() => {
			const record = this.securityHold(id);
			if (!record) throw new SecurityRuntimeError("held_conflict");
			return this.writeSecurityHold({ ...record, intent: record.intent ?? intent ?? null, ...(receipt ? { receipt } : {}),
				state: { ...record.state, ...change, revision: record.state.revision + 1 } });
		}).immediate();
	}

	/**
	 * Values the user allowed on a git security card, for the repository check and the message check (scopes transport and
	 * repo). A value already allowed for messages only gains the repository scope. One revision for the whole change.
	 */
	addSecurityRepoValues(values: readonly { readonly value: string; readonly kind: string; readonly label: string }[], approver: SecurityApprover, source: string): { revision: number; changed: number } {
		return this.db.transaction(() => {
			const current = this.securityAllowedValues();
			let changed = 0;
			const seen = new Set<string>();
			for (const { value, kind, label } of values) {
				const existing = current.values.find((entry) => entry.value === value);
				if (seen.has(value) || existing?.scopes?.includes("repo")) continue;
				seen.add(value);
				if (existing) {
					this.db.query("UPDATE security_allowed_values SET data = ? WHERE id = ?").run(JSON.stringify({ ...existing, scopes: ["transport", "repo"] }), existing.id);
				} else {
					const entry: AllowedValue = { id: crypto.randomUUID(), value, kind, label, approvedAt: new Date().toISOString(), approvedBy: approver,
						heldId: source, scopes: ["transport", "repo"] };
					this.db.query("INSERT INTO security_allowed_values VALUES (?, ?, ?)").run(entry.id, value, JSON.stringify(entry));
				}
				changed++;
			}
			if (changed > 0) this.db.query("UPDATE security_allow_revision SET revision = revision + 1 WHERE id = 1").run();
			return { revision: current.revision + (changed > 0 ? 1 : 0), changed };
		}).immediate();
	}

	deleteSecurityAllowedValues(expectedRevision: number, id?: string): { revision: number; removed: number } {
		return this.db.transaction(() => {
			let revision = this.securityAllowedValues().revision;
			if (revision !== expectedRevision) throw new SecurityRuntimeError("allowlist_conflict", undefined, revision);
			const removed = id === undefined ? this.db.query("DELETE FROM security_allowed_values").run().changes
				: this.db.query("DELETE FROM security_allowed_values WHERE id = ?").run(id).changes;
			if (removed > 0) {
				this.db.query("UPDATE security_allow_revision SET revision = revision + 1 WHERE id = 1").run();
				revision++;
			}
			return { revision, removed };
		}).immediate();
	}

	securityReceipt(ref: SecurityReceipt): "sent" | "unconfirmed" | null {
		if (ref.kind === "collaboration_artifact" || ref.kind === "collaboration_artifact_review") return null;
		// A stored command goes out by itself, also after a restart, and the message shows its own delivery.
		if (ref.kind === "work_message") return this.workCommandByKey(ref.requestKey) ? "sent" : null;
		if (ref.kind === "answer") {
			const decision = this.getDecision(ref.decisionId);
			if (decision?.submissionId !== ref.submissionId) return null;
			return decision?.status === "delivered" ? "sent" : decision?.reason === "receipt_unknown" ? "unconfirmed" : null;
		}
		return this.messageInputs(ref.conv, ref.messageSeq).some((input) => this.eventsFor(ref.conv, "main.input.ack", input.seq).length > 0) ? "sent" : null;
	}

	onSecurityReceipt(listener: () => void): () => void {
		this.securityReceiptListeners.add(listener);
		return () => this.securityReceiptListeners.delete(listener);
	}

	notifySecurityReceipts(): void {
		for (const listener of this.securityReceiptListeners) listener();
	}

	/** A reminder pushed at `at`, offered again until a phone acks it; a repeated id replaces the row, so the re-offer shows the text that was sent last. */
	recordSentReminder(id: string, at: number, data: unknown): void {
		this.db.query("INSERT OR REPLACE INTO reminders (id, fire_at, data, fired_at) VALUES (?1, ?2, ?3, ?2)").run(id, at, JSON.stringify(data));
	}

	ackReminder(id: string, at: number): boolean {
		return this.db.query("UPDATE reminders SET acked_at = ? WHERE id = ? AND fired_at IS NOT NULL AND acked_at IS NULL").run(at, id).changes > 0;
	}

	/** Fired since `since` but not yet shown on any phone; re-sent when the app reconnects. */
	unackedReminders(since: number): { id: string; data: unknown }[] {
		return this.db
			.query<{ id: string; data: string }, [number]>("SELECT id, data FROM reminders WHERE fired_at >= ? AND acked_at IS NULL ORDER BY fire_at")
			.all(since)
			.map((r) => ({ id: r.id, data: JSON.parse(r.data) }));
	}

	/**
	 * When the conversation's current omo session began, the context note owed to its first prompt, and (bug 369) the
	 * thinking level its next new session file starts at (the level of the session it replaced).
	 */
	getSessionMeta(convId: string): { startedAt: string | null; handoff: string | null; thinkingLevel: string | null } {
		const row = this.db
			.query<{ session_started_at: string | null; handoff: string | null; thinking_level: string | null }, [string]>(
				"SELECT session_started_at, handoff, thinking_level FROM conversations WHERE id = ?")
			.get(convId);
		return { startedAt: row?.session_started_at ?? null, handoff: row?.handoff ?? null, thinkingLevel: row?.thinking_level ?? null };
	}

	setSessionStarted(convId: string, startedAt: string): void {
		this.db.query("UPDATE conversations SET session_started_at = ? WHERE id = ?").run(startedAt, convId);
	}

	setHandoff(convId: string, handoff: string | null): void {
		this.db.query("UPDATE conversations SET handoff = ? WHERE id = ?").run(handoff, convId);
	}

	/** Points the conversation at a fresh omo session file; the old file stays on disk. */
	rotateThread(convId: string, threadId: string, startedAt: string, handoff: string | null, thinkingLevel: string | null): void {
		this.db
			.query("UPDATE conversations SET thread_id = ?, omo_cursor = NULL, prompt_cache = NULL, session_started_at = ?, handoff = ?, thinking_level = ? WHERE id = ?")
			.run(threadId, startedAt, handoff, thinkingLevel, convId);
	}

	/** Work 0f5a41be: the prompt cache of the conversation's current session; null when its last answer failed or none is known. */
	getPromptCache(convId: string): PromptCache | null {
		const row = this.db.query<{ prompt_cache: string | null }, [string]>("SELECT prompt_cache FROM conversations WHERE id = ?").get(convId);
		return row?.prompt_cache ? JSON.parse(row.prompt_cache) as PromptCache : null;
	}

	setPromptCache(convId: string, cache: PromptCache | null): void {
		this.db.query("UPDATE conversations SET prompt_cache = ? WHERE id = ?").run(cache && JSON.stringify(cache), convId);
	}

	/** Timestamp of the conversation's latest event, or null when it has none. */
	lastActivity(conv: string): string | null {
		return this.db.query<{ ts: string }, [string]>("SELECT ts FROM events WHERE conv = ? ORDER BY seq DESC LIMIT 1").get(conv)?.ts ?? null;
	}

	/** 마지막으로 끝까지 반영한 omo 세션 항목 id (get_entries 의 since 커서). */
	getCursor(convId: string): string | null {
		return this.db.query<{ omo_cursor: string | null }, [string]>("SELECT omo_cursor FROM conversations WHERE id = ?").get(convId)?.omo_cursor ?? null;
	}

	setCursor(convId: string, cursor: string): void {
		this.db.query("UPDATE conversations SET omo_cursor = ? WHERE id = ?").run(cursor, convId);
	}

	/**
	 * The gateway's copy of one main session's history evidence. A row exists only after a full read of that
	 * session file (the `since` cursor never starts from an id whose earlier evidence was not stored).
	 */
	getLedger(conv: string): LedgerState | null {
		const row = this.db.query<{ session_path: string; durable_id: string; last_entry_id: string | null; last_ord: number; leaf_id: string | null }, [string]>(
			"SELECT session_path, durable_id, last_entry_id, last_ord, leaf_id FROM omo_ledger WHERE conv = ?",
		).get(conv);
		return row ? { conv, sessionPath: row.session_path, durableId: row.durable_id, lastEntryId: row.last_entry_id, lastOrd: row.last_ord, leafId: row.leaf_id } : null;
	}

	/** Replaces the conversation's evidence with exactly the entries of one full read, in its order. */
	rebuildLedger(conv: string, sessionPath: string, durableId: string, entries: readonly LedgerEntryInput[], leafId: string | null): void {
		this.db.transaction(() => {
			const previous = this.getLedger(conv);
			const applied = new Map<string, string>();
			if (previous?.sessionPath === sessionPath && previous.durableId === durableId) {
				for (const row of this.db.query<{ entry_id: string; applied_at: string }, [string]>(
					"SELECT entry_id, applied_at FROM omo_entries WHERE session_path = ? AND applied_at IS NOT NULL",
				).all(sessionPath)) applied.set(row.entry_id, row.applied_at);
			}
			if (previous && previous.sessionPath !== sessionPath) this.db.query("DELETE FROM omo_entries WHERE session_path = ?").run(previous.sessionPath);
			this.db.query("DELETE FROM omo_entries WHERE session_path = ?").run(sessionPath);
			const lastOrd = this.insertLedgerEntries(sessionPath, entries, 0, applied);
			this.db.query(`INSERT INTO omo_ledger (conv, session_path, durable_id, last_entry_id, last_ord, leaf_id, synced_at) VALUES (?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT(conv) DO UPDATE SET session_path = excluded.session_path, durable_id = excluded.durable_id, last_entry_id = excluded.last_entry_id,
				last_ord = excluded.last_ord, leaf_id = excluded.leaf_id, synced_at = excluded.synced_at`)
				.run(conv, sessionPath, durableId, entries.at(-1)?.entryId ?? null, lastOrd, leafId, new Date().toISOString());
		}).immediate();
	}

	/**
	 * Appends the entries a `since` read returned after `expected.lastEntryId`. Returns false, writing nothing, when the
	 * ledger moved on since the read was issued. A re-sent entry keeps its first order; `leafId` always follows the read.
	 */
	appendLedger(conv: string, expected: { sessionPath: string; durableId: string; lastEntryId: string }, entries: readonly LedgerEntryInput[], leafId: string | null): boolean {
		return this.db.transaction(() => {
			const current = this.getLedger(conv);
			if (!current || current.sessionPath !== expected.sessionPath || current.durableId !== expected.durableId ||
				current.lastEntryId !== expected.lastEntryId) return false;
			const lastOrd = this.insertLedgerEntries(expected.sessionPath, entries, current.lastOrd, new Map());
			this.db.query("UPDATE omo_ledger SET last_entry_id = ?, last_ord = ?, leaf_id = ?, synced_at = ? WHERE conv = ?")
				.run(entries.at(-1)?.entryId ?? current.lastEntryId, lastOrd, leafId, new Date().toISOString(), conv);
			return true;
		}).immediate();
	}

	private insertLedgerEntries(sessionPath: string, entries: readonly LedgerEntryInput[], lastOrd: number, applied: ReadonlyMap<string, string>): number {
		const insert = this.db.query(`INSERT OR IGNORE INTO omo_entries (session_path, entry_id, ord, parent_id, type, ts, role, stop_reason, custom_type,
			client_input_id, notification_id, text, data, applied_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
		let ord = lastOrd;
		for (const entry of entries) {
			const result = insert.run(sessionPath, entry.entryId, ord + 1, entry.parentId, entry.type, entry.ts, entry.role, entry.stopReason,
				entry.customType, entry.clientInputId, entry.notificationId, entry.text, entry.data, applied.get(entry.entryId) ?? null);
			if (result.changes === 1) ord += 1;
		}
		return ord;
	}

	ledgerEntry(sessionPath: string, entryId: string): LedgerEntry | null {
		const row = this.db.query<LedgerRow, [string, string]>("SELECT * FROM omo_entries WHERE session_path = ? AND entry_id = ?").get(sessionPath, entryId);
		return row ? ledgerEntry(row) : null;
	}

	/** The newest user entry carrying this exact native input id or exact wire text. */
	ledgerUser(sessionPath: string, match: { clientInputId: string } | { text: string }): LedgerEntry | null {
		const row = "clientInputId" in match
			? this.db.query<LedgerRow, [string, string]>("SELECT * FROM omo_entries WHERE session_path = ? AND role = 'user' AND client_input_id = ? ORDER BY ord DESC LIMIT 1").get(sessionPath, match.clientInputId)
			: this.db.query<LedgerRow, [string, string]>("SELECT * FROM omo_entries WHERE session_path = ? AND role = 'user' AND text = ? ORDER BY ord DESC LIMIT 1").get(sessionPath, match.text);
		return row ? ledgerEntry(row) : null;
	}

	ledgerUserTexts(sessionPath: string): string[] {
		return this.db.query<{ text: string | null }, [string]>("SELECT text FROM omo_entries WHERE session_path = ? AND role = 'user' ORDER BY ord")
			.all(sessionPath).map((row) => row.text ?? "");
	}

	ledgerWorkUpdate(sessionPath: string, notificationId: string): LedgerEntry | null {
		const row = this.db.query<LedgerRow, [string, string]>(
			"SELECT * FROM omo_entries WHERE session_path = ? AND type = 'custom_message' AND custom_type = 'zgw.work_update' AND notification_id = ? ORDER BY ord LIMIT 1",
		).get(sessionPath, notificationId);
		return row ? ledgerEntry(row) : null;
	}

	unappliedLedgerCustom(sessionPath: string, customTypes: readonly string[]): LedgerEntry[] {
		return this.db.query<LedgerRow, string[]>(
			`SELECT * FROM omo_entries WHERE session_path = ? AND type = 'custom' AND applied_at IS NULL AND custom_type IN (${customTypes.map(() => "?").join(", ")}) ORDER BY ord`,
		).all(sessionPath, ...customTypes).map(ledgerEntry);
	}

	markLedgerApplied(sessionPath: string, entryId: string): void {
		this.db.query("UPDATE omo_entries SET applied_at = ? WHERE session_path = ? AND entry_id = ? AND applied_at IS NULL").run(new Date().toISOString(), sessionPath, entryId);
	}

	/** Runs `apply` and records the entry as applied in one transaction; nothing is recorded when `apply` throws. */
	applyLedgerEntry<T>(sessionPath: string, entryId: string, apply: () => T): T {
		return this.db.transaction(() => {
			const value = apply();
			this.markLedgerApplied(sessionPath, entryId);
			return value;
		}).immediate();
	}

	/**
	 * Walks the active path from `leafId` toward the root until `until` accepts an entry, returning that entry and
	 * everything after it in path order. `anchored` is false when the root was reached first. A missing parent, or a
	 * parent that was not appended strictly earlier (a cycle), makes the path unknown: null.
	 */
	ledgerPath(sessionPath: string, leafId: string | null, until: (entry: LedgerEntry) => boolean): { entries: LedgerEntry[]; anchored: boolean } | null {
		const path: LedgerEntry[] = [];
		let id = leafId;
		let childOrd = Number.POSITIVE_INFINITY;
		while (id !== null) {
			const entry = this.ledgerEntry(sessionPath, id);
			if (!entry || entry.ord >= childOrd) return null;
			path.push(entry);
			if (until(entry)) return { entries: path.reverse(), anchored: true };
			childOrd = entry.ord;
			id = entry.parentId;
		}
		return { entries: path.reverse(), anchored: false };
	}

	lastSeq(conv: string, type: string): number {
		return this.db.query<{ seq: number | null }, [string, string]>("SELECT MAX(seq) AS seq FROM events WHERE conv = ? AND type = ?").get(conv, type)?.seq ?? 0;
	}

	/** The newest event of all conversations; 0 when there is none. */
	newestSeq(): number {
		return this.db.query<{ seq: number | null }, []>("SELECT MAX(seq) AS seq FROM events").get()?.seq ?? 0;
	}

	getEvent(seq: number): StoredEvent | null {
		const row = this.db.query<Omit<StoredEvent, "data"> & { data: string }, [number]>("SELECT * FROM events WHERE seq = ?").get(seq);
		return row ? { ...row, data: JSON.parse(row.data) } : null;
	}

	/**
	 * Input intent is durable before the RPC write, including the interval before agent_start.
	 * A user steer makes the whole active turn a user turn; an older delegation does not.
	 */
	mainTurn(conv: string): MainTurn | null {
		const completed = this.lastSeq(conv, "turn.completed");
		const pending = (this.getEvent(completed)?.data as { pending_input_seqs?: number[] } | undefined)?.pending_input_seqs ?? [];
		const carried = pending.map((seq) => this.getEvent(seq)).filter((event): event is StoredEvent =>
			event !== null && event.conv === conv && event.type === "main.input");
		const events = this.eventsOf(conv, ["main.input", "main.input.handled", "turn.started", "message.final"], completed);
		const handled = new Set(events.filter((event) => event.type === "main.input.handled")
			.map((event) => (event.data as { input_seq: number }).input_seq));
		const inputs = [...carried, ...events.filter((event) => event.type === "main.input")]
			.filter((input) => !handled.has(input.seq));
		const first = inputs[0] ?? events.find((event) => event.type === "turn.started");
		if (!first) return null;
		const sources = (inputs.length ? inputs : events.filter((event) => event.type === "turn.started"))
			.map((event) => event.data as Partial<MainInputSource>);
		const explicit = [...sources].reverse().find((source) => source.origin === "user")
			?? sources.find((source) => source.origin !== undefined);
		let source: MainInputSource;
		switch (explicit?.origin) {
			case "user": source = { origin: explicit.origin, input_ref: explicit.input_ref ?? { message_seq: this.lastSeq(conv, "message.user") } }; break;
			case "work_update":
				if (!explicit.input_ref) throw new CollaborationStoreError("input_source_missing");
				source = { origin: explicit.origin, input_ref: explicit.input_ref }; break;
			case "agent_collaboration":
				if (!explicit.input_ref) throw new CollaborationStoreError("input_source_missing");
				source = { origin: explicit.origin, input_ref: explicit.input_ref }; break;
			case "agent_tool_permission":
				if (!explicit.input_ref) throw new CollaborationStoreError("input_source_missing");
				source = { origin: explicit.origin, input_ref: explicit.input_ref }; break;
			case "collaboration_artifact_read":
				if (!explicit.input_ref) throw new CollaborationStoreError("input_source_missing");
				source = { origin: explicit.origin, input_ref: explicit.input_ref }; break;
			case "collaboration_stage":
				if (!explicit.input_ref) throw new CollaborationStoreError("input_source_missing");
				source = { origin: explicit.origin, input_ref: explicit.input_ref }; break;
			case undefined: source = { origin: "user", input_ref: { message_seq: this.lastSeq(conv, "message.user") } }; break;
			default: return collaborationNever(explicit);
		}
		const report = events.filter((event) => event.type === "message.final"
			&& Array.isArray((event.data as { work_update_ids?: unknown }).work_update_ids)).at(-1);
		return { seq: first.seq, source, inputs, reportEventSeq: report?.seq ?? null };
	}

	mainInputConsumed(input: StoredEvent): boolean {
		return this.eventsFor(input.conv, "main.input.consumed", input.seq).length > 0;
	}

	/** Exact native message/history proves consumption; a queue ACK alone does not. */
	consumeMainInput(input: StoredEvent, native?: { readonly entry: LedgerEntry; readonly durableId: string }): StoredEvent | null {
		return this.db.transaction(() => {
			const source: MainInput = JSON.parse(JSON.stringify(input.data));
			switch (source.origin) {
				case "user": case "work_update": break;
				case "agent_collaboration": case "agent_tool_permission": case "collaboration_stage": {
					if (source.origin === "collaboration_stage" && source.input_ref.activation_id === null) {
						// A continuation with no request (admitStageInput wrote it with its own binding): the native entry must be that input's.
						const binding = source.authored_binding, ledger = this.getLedger(input.conv);
						if (!native || !binding || native.durableId !== binding.durableSessionId || ledger?.durableId !== native.durableId ||
							native.entry.sessionPath !== source.session_path || native.entry.clientInputId !== source.input_id || native.entry.role !== "user" ||
							this.ledgerUser(source.session_path, { clientInputId: binding.inputId })?.entryId !== native.entry.entryId) {
							throw new CollaborationStoreError("consumption_evidence_required");
						}
						break;
					}
					const activation = source.input_ref.activation_id === null ? null : this.getAgentActivation(source.input_ref.activation_id);
					const ledger = this.getLedger(input.conv);
					const stored = source.input_id ? this.ledgerUser(source.session_path, { clientInputId: source.input_id }) : null;
					if (!activation?.binding || !native || native.entry.sessionPath !== source.session_path ||
						native.durableId !== activation.binding.durableSessionId || native.entry.role !== "user" ||
						ledger?.durableId !== native.durableId || ledger.sessionPath !== source.session_path ||
						(source.native_identity && stored?.entryId !== native.entry.entryId) ||
						(source.native_identity ? native.entry.clientInputId !== source.input_id : native.entry.text !== source.wire_message)) {
						throw new CollaborationStoreError("consumption_evidence_required");
					}
					this.recordAgentActivationEvidence({ activationId: activation.id, expectedRevision: activation.revision,
						state: "consumed", consumedEntry: native.entry.entryId }, activation.binding);
					if (activation.direction === "owner_answer") this.deliverCollaborationAnswer(activation.id);
					if (activation.direction === "reply") {
						this.materializationOutbox.add(activation.id);
						this.scheduleCollaborationFlush();
					}
					break;
				}
				case "collaboration_artifact_read": {
					const hold = this.artifactSecurityHold(source.input_ref.holdId), binding = source.authored_binding;
					const ledger = this.getLedger(input.conv);
					if (!native || !binding || !hold || hold.readOperationId !== source.input_ref.readOperationId ||
						hold.continuation.id !== source.input_ref.continuationId || hold.scopeDigest !== source.input_ref.reviewedScopeDigest ||
						hold.continuation.targetBinding?.managedBindingDigest !== collaborationDigest(binding) ||
						hold.continuation.targetBinding.inputId !== source.input_id || native.durableId !== binding.durableSessionId ||
						ledger?.durableId !== native.durableId || native.entry.sessionPath !== source.session_path ||
						native.entry.clientInputId !== source.input_id || native.entry.role !== "user" ||
						this.ledgerUser(source.session_path, { clientInputId: binding.inputId })?.entryId !== native.entry.entryId) {
						throw new CollaborationStoreError("consumption_evidence_required");
					}
					break;
				}
				default: return collaborationNever(source);
			}
			this.ackMainInput(input);
			if (this.mainInputConsumed(input)) return null;
			for (const id of source.user_notes ?? []) this.readUserNote(id);
			return this.appendEvent(input.conv, "main.input.consumed", { input_seq: input.seq,
				...(native ? { input_id: source.input_id, entry_id: native.entry.entryId, session_path: native.entry.sessionPath,
					durable_session_id: native.durableId, source: mainInputSource(source) } : {}) });
		}).immediate();
	}

	/** The unique wire envelope prevents equal user text from matching another dispatch. */
	mainUserInput(conv: string, sessionPath: string, text: string, clientInputId?: string): StoredEvent | null {
		return this.mainTurn(conv)?.inputs.find((input) => {
			const data = input.data as MainInput;
			return data.origin !== "work_update" && data.session_path === sessionPath &&
				typeof data.input_id === "string" && (data.native_identity
					? data.input_id === clientInputId : data.wire_message === text);
		}) ?? null;
	}

	mainConsumedSource(conv: string): MainInputSource | null {
		const turn = this.mainTurn(conv);
		if (!turn) return null;
		const inputs = turn.inputs.filter((input) => this.mainInputConsumed(input));
		const data = ([...inputs].reverse().find((input) => (input.data as MainInput).origin === "user") ?? inputs[0])?.data as MainInput | undefined;
		if (data) return mainInputSource(data);
		// Older persisted turn.started events predate the durable input ledger.
		return turn.inputs.length === 0 ? turn.source : null;
	}

	/** Positive RPC receipt or the exact custom-message history entry, never merely agent idle. */
	ackMainInput(input: StoredEvent): void {
		this.db.transaction(() => {
			const data = input.data as MainInput;
			if (this.eventsFor(input.conv, "main.input.ack", input.seq).length === 0) this.appendEvent(input.conv, "main.input.ack", { input_seq: input.seq, session_path: data.session_path });
			if (data.origin === "work_update") {
				for (const id of data.input_ref.update_ids) this.markWorkUpdateNotified(id, data.session_path);
			}
			// A delayed receipt for a replaced main must not consume its successor's handoff.
			if (data.handoff !== null) {
				this.db.query("UPDATE conversations SET handoff = NULL WHERE id = ? AND thread_id = ? AND handoff = ?")
					.run(input.conv, data.session_path, data.handoff);
			}
		}).immediate();
		this.notifySecurityReceipts();
	}

	/** At most `limit` events after `seq`. A lookup names what it needs with eventsOf, eventsFor or latestEvent instead (bug 702). */
	eventsAfter(conv: string, seq: number, limit: number): StoredEvent[] {
		const rows = this.db
			.query<{ seq: number; conv: string; type: string; data: string; ts: string }, [string, number, number]>(
				"SELECT seq, conv, type, data, ts FROM events WHERE conv = ? AND seq > ? ORDER BY seq LIMIT ?",
			)
			.all(conv, seq, limit);
		return rows.map((r) => ({ ...r, data: JSON.parse(r.data) as unknown }));
	}

	/** The events of these types after `after`, oldest first. The caller picks a start near the events it needs. */
	eventsOf(conv: string, types: readonly string[], after: number): StoredEvent[] {
		return this.db.query<Omit<StoredEvent, "data"> & { data: string }, (string | number)[]>(
			`SELECT seq, conv, type, data, ts FROM events WHERE conv = ? AND type IN (${types.map(() => "?").join(", ")}) AND seq > ? ORDER BY seq`,
		).all(conv, ...types, after).map((row) => ({ ...row, data: JSON.parse(row.data) }));
	}

	/** The newest event of this type after `after`. */
	latestEvent(conv: string, type: string, after = 0): StoredEvent | null {
		const row = this.db.query<Omit<StoredEvent, "data"> & { data: string }, [string, string, number]>(
			"SELECT seq, conv, type, data, ts FROM events WHERE conv = ? AND type = ? AND seq > ? ORDER BY seq DESC LIMIT 1").get(conv, type, after);
		return row ? { ...row, data: JSON.parse(row.data) } : null;
	}

	/** The events of this type that belong to `key` (EVENT_REF names each type's key), oldest first. */
	eventsFor(conv: string, type: string, key: string | number): StoredEvent[] {
		return this.db.query<Omit<StoredEvent, "data"> & { data: string }, [string, string | number, string]>(
			`SELECT seq, conv, type, data, ts FROM events WHERE type = ? AND ${EVENT_REF} = ? AND +conv = ? ORDER BY seq`,
		).all(type, key, conv).map((row) => ({ ...row, data: JSON.parse(row.data) }));
	}

	/** The inputs that carried this message to the engine, oldest first. */
	messageInputs(conv: string, messageSeq: number): StoredEvent[] {
		return this.db.query<Omit<StoredEvent, "data"> & { data: string }, [number, string]>(
			"SELECT seq, conv, type, data, ts FROM events WHERE type='main.input' AND json_extract(data, '$.input_ref.message_seq') = ? AND +conv = ? ORDER BY seq",
		).all(messageSeq, conv).map((row) => ({ ...row, data: JSON.parse(row.data) }));
	}

	/** The `limit` newest events older than `seq`, oldest first. */
	eventsBefore(conv: string, seq: number, limit: number): StoredEvent[] {
		const rows = this.db
			.query<{ seq: number; conv: string; type: string; data: string; ts: string }, [string, number, number]>(
				"SELECT seq, conv, type, data, ts FROM (SELECT * FROM events WHERE conv = ? AND seq < ? ORDER BY seq DESC LIMIT ?) ORDER BY seq",
			)
			.all(conv, seq, limit);
		return rows.map((r) => ({ ...r, data: JSON.parse(r.data) as unknown }));
	}

	/** Internal callers retain access to hidden rows; snapshots request visible rows only. */
	listConversations(includeHidden = true): ConversationInfo[] {
		const rows = this.db
			.query<{ id: string; title: string; thread_id: string | null; created_at: string; agent_id: string | null }, [number]>(
				"SELECT id, title, thread_id, created_at, agent_id FROM conversations WHERE ? OR hidden = 0 ORDER BY created_at",
			)
			.all(Number(includeHidden));
		return rows.map((r) => ({ id: r.id, title: r.title, threadId: r.thread_id, createdAt: r.created_at, agentId: r.agent_id }));
	}

	getConversation(id: string): ConversationInfo | null {
		return this.listConversations().find((c) => c.id === id) ?? null;
	}

	createConversation(id: string, title: string, agentId?: string): ConversationInfo {
		return this.db.transaction(() => {
			if (agentId !== undefined && this.db.query("SELECT id FROM conversations WHERE agent_id = ?").get(agentId)) {
				throw new Error("agent_conversation_exists");
			}
			const createdAt = new Date().toISOString();
			this.db.query("INSERT OR IGNORE INTO conversations (id, title, thread_id, created_at, agent_id) VALUES (?, ?, NULL, ?, ?)").run(id, title, createdAt, agentId ?? null);
			const conv = this.getConversation(id);
			if (!conv) throw new Error(`conversation_create_failed:${id}`);
			return conv;
		}).immediate();
	}

	setConversationHidden(id: string, hidden: boolean): void {
		this.db.query("UPDATE conversations SET hidden = ? WHERE id = ?").run(Number(hidden), id);
	}

	/** Binds a conversation to another agent id: an archived agent restored under a new id keeps its history. */
	setConversationAgent(id: string, agentId: string): void {
		this.db.query("UPDATE conversations SET agent_id = ? WHERE id = ?").run(agentId, id);
	}

	setThread(convId: string, threadId: string): void {
		this.db.query("UPDATE conversations SET thread_id = ? WHERE id = ?").run(threadId, convId);
	}

	appendEvent(conv: string, type: string, data: unknown): StoredEvent {
		const ts = new Date().toISOString();
		const result = this.db.query("INSERT INTO events (conv, type, data, ts) VALUES (?, ?, ?, ?)").run(conv, type, JSON.stringify(data), ts);
		return { seq: Number(result.lastInsertRowid), conv, type, data, ts };
	}

	/** Bind to one persisted native answer; replay never creates another statistics row. */
	appendTurnStats(conv: string, durableSessionId: string, measured: NativeTurnStats): StoredEvent | null {
		return this.db.transaction(() => {
			if (this.eventsFor(conv, "message.stats", measured.turnId).length > 0) return null;
			const answer = this.db.query<{ seq: number; itemId: string }, [string, string, string, number, number]>(
				`SELECT seq, json_extract(data, '$.itemId') AS itemId FROM events
				WHERE +conv = ? AND type = 'message.final'
				AND json_extract(data, '$.engineTurn.sessionId') = ?
				AND ${EVENT_REF} = ?
				AND json_extract(data, '$.engineTurn.messageTimestamp') = ?
				AND json_extract(data, '$.engineTurn.messageIndex') = ?
				AND json_type(data, '$.itemId') = 'text'
				ORDER BY seq DESC LIMIT 1`,
			).get(conv, durableSessionId, measured.turnId, measured.finalMessageTimestamp, measured.finalMessageIndex);
			if (!answer) return null;
			return this.appendEvent(conv, "message.stats", {
				itemId: answer.itemId, messageSeq: answer.seq, turnId: measured.turnId, stats: measured.stats,
			});
		}).immediate();
	}

	/**
	 * Acceptance, unsent intent and the optional receipt link commit together before session admission. A `handled`
	 * message (improvement 230: `/compact`) is closed in the same transaction, so recovery never sends it as a prompt.
	 * The client's number of the message (bug 717) commits with it too, so what a client sends again is stored once.
	 */
	acceptMainUser(conv: string, data: unknown, receipt?: (ref: SecurityReceipt) => void, handled = false, submissionId?: string): StoredEvent {
		return this.db.transaction(() => {
			const message = this.appendEvent(conv, "message.user", data);
			if (submissionId !== undefined) this.db.query("INSERT INTO main_user_submissions(conv, submission_id, message_seq) VALUES (?, ?, ?)").run(conv, submissionId, message.seq);
			this.appendEvent(conv, "main.user.pending", { message_seq: message.seq });
			if (handled) this.appendEvent(conv, "main.user.dispatched", { message_seq: message.seq, reason: "compact" });
			receipt?.({ kind: "message", conv, messageSeq: message.seq });
			return message;
		}).immediate();
	}

	/** Bug 717: the message this conversation already stored under the client's number, or null. */
	submittedMessage(conv: string, submissionId: string): number | null {
		return this.db.query<{ message_seq: number }, [string, string]>("SELECT message_seq FROM main_user_submissions WHERE conv = ? AND submission_id = ?")
			.get(conv, submissionId)?.message_seq ?? null;
	}

	/** Bug 72: compactions of this conversation that completed after `afterSeq`. */
	completedCompactions(conv: string, afterSeq: number): number {
		return this.db.query<{ n: number }, [string, number]>(
			"SELECT COUNT(*) AS n FROM events WHERE conv = ? AND seq > ? AND type = 'session.compaction' AND json_extract(data, '$.status') = 'completed'",
		).get(conv, afterSeq)?.n ?? 0;
	}

	/** Bug 72: completed turns that carried this unconsumed input forward (their `pending_input_seqs`), counted up to `turns`. */
	carriedTurns(conv: string, inputSeq: number, turns: number): number {
		return this.db.query<{ n: number }, [string, number, number, number]>(
			`SELECT COUNT(*) AS n FROM (SELECT 1 FROM events AS e, json_each(e.data, '$.pending_input_seqs') AS carried
			WHERE e.conv = ? AND e.type = 'turn.completed' AND e.seq > ? AND carried.value = ? LIMIT ?)`,
		).get(conv, inputSeq, inputSeq, turns)?.n ?? 0;
	}

	/** Bug 720: a refused message is pending again (`reopenMainUser`), whatever was recorded before. */
	mainUserDispatched(conv: string, messageSeq: number): boolean {
		// The open row and not the dispatch record alone: a reopened message has both.
		const open = this.db.query("SELECT 1 FROM main_user_open WHERE conv = ? AND message_seq = ?").get(conv, messageSeq);
		return open === null && this.eventsFor(conv, "main.user.dispatched", messageSeq).length > 0;
	}

	/** Bug 720: the engine refused this message for `reason`, a summary or a handover, and ran nothing of it: it is unsent again, in its old place. */
	reopenMainUser(conv: string, messageSeq: number, reason: string): void {
		this.appendEvent(conv, "main.user.pending", { message_seq: messageSeq, reason });
	}

	/**
	 * Bug 702: the accepted messages without a dispatch are kept in a table of their own, so finding them does not read every message the
	 * conversation ever had. Triggers fill and empty it: during an update the gateway of the old version still writes to the same file.
	 */
	private trackOpenMainUsers(): void {
		const known = () => this.db.query("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='main_user_closed'").get() !== null;
		if (known()) return;
		this.db.transaction(() => {
			if (known()) return;
			this.db.exec(`
				CREATE TABLE main_user_open (conv TEXT NOT NULL, message_seq INTEGER NOT NULL, PRIMARY KEY (conv, message_seq)) WITHOUT ROWID;
				INSERT INTO main_user_open SELECT conv, seq FROM (
					SELECT conv, json_extract(data, '$.message_seq') AS seq FROM events WHERE type = 'main.user.pending'
					EXCEPT SELECT conv, json_extract(data, '$.message_seq') FROM events WHERE type = 'main.user.dispatched') WHERE seq IS NOT NULL;
				CREATE TRIGGER main_user_opened AFTER INSERT ON events WHEN NEW.type = 'main.user.pending' BEGIN
					INSERT OR IGNORE INTO main_user_open VALUES (NEW.conv, json_extract(NEW.data, '$.message_seq'));
				END;
				CREATE TRIGGER main_user_closed AFTER INSERT ON events WHEN NEW.type = 'main.user.dispatched' BEGIN
					DELETE FROM main_user_open WHERE conv = NEW.conv AND message_seq = json_extract(NEW.data, '$.message_seq');
				END;
			`);
		}).immediate();
	}

	/** The accepted messages that were not dispatched yet, oldest first. */
	pendingMainUsers(conv: string): StoredEvent[] {
		const rows = this.db.query<Omit<StoredEvent, "data"> & { data: string }, [string]>(`SELECT message.* FROM main_user_open AS open
			CROSS JOIN events AS message ON message.seq = open.message_seq
			WHERE open.conv = ?1 AND message.conv = ?1 AND message.type = 'message.user' ORDER BY open.message_seq`).all(conv);
		return rows.map((row) => ({ ...row, data: JSON.parse(row.data) }));
	}

	recentEvents(conv: string, limit = 500): StoredEvent[] {
		const rows = this.db
			.query<{ seq: number; conv: string; type: string; data: string; ts: string }, [string, number]>(
				"SELECT seq, conv, type, data, ts FROM (SELECT * FROM events WHERE conv = ? ORDER BY seq DESC LIMIT ?) ORDER BY seq",
			)
			.all(conv, limit);
		return rows.map((r) => ({ ...r, data: JSON.parse(r.data) as unknown }));
	}

	/**
	 * Text of the user and assistant messages in the one conversation that belongs to `agentId`.
	 * The agent join is the only scope: no caller-supplied conversation id exists. `%`, `_` and `\` in the query match literally.
	 */
	async searchAgentHistory(agentId: string, query: string, limit: number): Promise<{ seq: number; type: string; ts: string; text: string }[]> {
		const conv = this.db.query<{ id: string }, [string]>("SELECT id FROM conversations WHERE agent_id = ?").get(agentId)?.id;
		if (conv === undefined || query === "" || limit < 1) return [];
		const pattern = `%${query.replace(/[\\%_]/g, "\\$&")}%`, wanted = Math.min(limit, 50);
		const found: { seq: number; type: string; ts: string; text: string }[] = [];
		// Bug 733: a search has to read the messages one by one, so it reads a page, lets the gateway answer others, and goes on below it.
		for (let before = Number.MAX_SAFE_INTEGER; ;) {
			const page = this.db.query<{ seq: number; type: string; ts: string; text: string | null }, [string, string, number, number]>(`
				SELECT seq, type, ts, CASE WHEN json_extract(data, '$.text') LIKE ?1 ESCAPE '\\' THEN json_extract(data, '$.text') END AS text FROM events WHERE seq IN (
					SELECT seq FROM (SELECT seq FROM events WHERE conv = ?2 AND type = 'message.user' AND seq < ?3 ORDER BY seq DESC LIMIT ?4)
					UNION ALL SELECT seq FROM (SELECT seq FROM events WHERE conv = ?2 AND type = 'message.final' AND seq < ?3 ORDER BY seq DESC LIMIT ?4)
					ORDER BY seq DESC LIMIT ?4)
				ORDER BY seq DESC`).all(pattern, conv, before, HISTORY_SEARCH_PAGE);
			for (const { text, ...event } of page) if (text !== null) found.push({ ...event, text });
			if (found.length >= wanted || page.length < HISTORY_SEARCH_PAGE) return found.slice(0, wanted);
			before = page.at(-1)!.seq;
			await new Promise<void>((resolve) => setImmediate(resolve));
		}
	}

	getSetting(key: string): string | null {
		return this.db.query<{ value: string }, [string]>("SELECT value FROM settings WHERE key = ?").get(key)?.value ?? null;
	}

	setSetting(key: string, value: string): void {
		this.db.query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
	}

	deleteSetting(key: string): void {
		this.db.query("DELETE FROM settings WHERE key = ?").run(key);
	}

	/** `notification` null marks an answer as seen, so that no later read takes it for a new one. */
	recordReplyNotification(sessionPath: string, entryId: string, notification: ReplyNotification | null): void {
		this.db.query("INSERT OR IGNORE INTO reply_notifications (session_path, entry_id, id, data) VALUES (?, ?, ?, ?)")
			.run(sessionPath, entryId, notification?.id ?? crypto.randomUUID(), notification ? JSON.stringify(notification) : null);
	}

	/**
	 * Bug 713: deletes the empty ones of the next `limit` rows; false when no row is left to look at. The setting names the last row that
	 * stayed: every row up to it is a real notification, and a new row always gets a higher number. So a restart goes on there, and a
	 * finished cleanup costs one lookup. It is an id, as the copy a backup makes (VACUUM INTO) can number the rows anew. Rows are counted,
	 * not numbers, so a batch costs the same beside gaps and real rows.
	 */
	deleteReplyMarks(limit: number): boolean {
		const more = this.db.transaction(() => {
			const from = this.db.query<{ last: number }, [string | null]>("SELECT rowid AS last FROM reply_notifications WHERE id = ?")
				.get(this.getSetting("notifications.cleaned"))?.last ?? 0;
			const end = this.db.query<{ last: number | null }, [number, number]>(
				"SELECT MAX(rowid) AS last FROM (SELECT rowid FROM reply_notifications WHERE rowid > ? ORDER BY rowid LIMIT ?)").get(from, limit)!.last;
			if (end === null) return false;
			this.db.query("DELETE FROM reply_notifications WHERE data IS NULL AND rowid IN (SELECT rowid FROM reply_notifications WHERE rowid > ? ORDER BY rowid LIMIT ?)")
				.run(from, limit);
			const kept = this.db.query<{ id: string }, [number]>("SELECT id FROM reply_notifications WHERE rowid <= ? ORDER BY rowid DESC LIMIT 1").get(end);
			if (kept) this.setSetting("notifications.cleaned", kept.id);
			return true;
		}).immediate();
		// Left alone, SQLite copies the changed pages of several batches into the file at once, which held the gateway for up to 0.2 s.
		if (more) this.db.exec("PRAGMA wal_checkpoint(PASSIVE)");
		return more;
	}

	pendingReplyNotifications(deviceId: string): ReplyNotification[] {
		return this.db.query<{ data: string }, [string]>(`SELECT data FROM reply_notifications AS n
			WHERE data IS NOT NULL AND cancelled = 0 AND NOT EXISTS
			(SELECT 1 FROM reply_notification_acks AS a WHERE a.id = n.id AND a.device_id = ?) ORDER BY n.rowid`)
			.all(deviceId).map((row) => JSON.parse(row.data) as ReplyNotification);
	}

	ackReplyNotification(id: string, deviceId: string): void {
		this.db.query("INSERT OR IGNORE INTO reply_notification_acks (id, device_id) VALUES (?, ?)").run(id, deviceId);
	}

	setNotificationMode(mode: NotificationMode): void {
		this.db.transaction(() => {
			if (mode === "inbox-only") this.db.query("UPDATE reply_notifications SET cancelled = 1 WHERE data IS NOT NULL").run();
			this.setSetting("notifications.mode", mode);
			this.setSetting("notifications.revision", String(Number(this.getSetting("notifications.revision") ?? 0) + 1));
		}).immediate();
	}

	getMemo(): Memo {
		const row = this.db
			.query<{ text: string; width: number | null; height: number | null; images: string; updated_at: string }, []>(
				"SELECT text, width, height, images, updated_at FROM memo WHERE id = 1",
			)
			.get();
		return row
			? { text: row.text, width: row.width, height: row.height, images: decodeMemoImages(row.images), updatedAt: row.updated_at }
			: { text: "", width: null, height: null, images: [], updatedAt: null };
	}

	setMemo(patch: MemoPatch): Memo & { updatedAt: string } {
		const next = { ...this.getMemo(), ...patch, updatedAt: new Date().toISOString() };
		this.db
			.query(
				"INSERT INTO memo (id, text, width, height, images, updated_at) VALUES (1, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET text = excluded.text, width = excluded.width, height = excluded.height, images = excluded.images, updated_at = excluded.updated_at",
			)
			.run(next.text, next.width, next.height, JSON.stringify(next.images), next.updatedAt);
		return next;
	}

	/** One approved device. `replaces`: the earlier registration of the same phone, which stays until `finishReplacement`. */
	addDevice(device: { id: string; name: string; model: string | null; secretHash: string; code: string; encrypted: boolean; replaces: string | null; now: number }): void {
		this.db
			.query("INSERT INTO devices (id, name, secret_hash, code, status, created_at, model, encrypted, replaces) VALUES (?, ?, ?, ?, 'approved', ?, ?, ?, ?)")
			.run(device.id, device.name, device.secretHash, device.code, new Date(device.now).toISOString(), device.model, Number(device.encrypted), device.replaces);
	}

	/** The phone used this registration, so its earlier ones go: also one that was replaced before it was ever used. Returns the removed ids. */
	finishReplacement(device: Pick<DeviceRecord, "id" | "replaces">): string[] {
		return this.db.transaction(() => {
			const removed: string[] = [];
			for (let earlier = device.replaces; earlier !== null;) {
				const next: string | null = this.getDevice(earlier)?.replaces ?? null;
				if (this.deleteDevice(earlier)) removed.push(earlier);
				earlier = next;
			}
			this.db.query("UPDATE devices SET replaces = NULL WHERE id = ?").run(device.id);
			return removed;
		})();
	}

	getDevice(id: string): DeviceRecord | null {
		const row = this.db.query<DeviceRow, [string]>("SELECT * FROM devices WHERE id = ?").get(id);
		return row ? toDevice(row) : null;
	}

	/** Numbers only, for `GET /api/doctor`: approved devices and stored user turns. */
	doctorCounts(): { approved: number; turns: number } {
		const count = (sql: string) => this.db.query<{ n: number }, []>(sql).get()?.n ?? 0;
		return { approved: count("SELECT COUNT(*) AS n FROM devices WHERE status = 'approved'"), turns: count("SELECT COUNT(*) AS n FROM events WHERE type = 'message.user'") };
	}

	listDevices(): DeviceRecord[] {
		return this.db.query<DeviceRow, []>("SELECT * FROM devices ORDER BY created_at").all().map(toDevice);
	}

	deleteDevice(id: string): boolean {
		return this.db.query("DELETE FROM devices WHERE id = ?").run(id).changes > 0;
	}

	/** Stores only the token's hash. Tokens that ended a day ago are dropped here; nothing else reads them. */
	createEnrollToken(token: { id: string; tokenHash: string; createdBy: string; now: number; ttlMs: number; encrypted: boolean }): string {
		const expiresAt = new Date(token.now + token.ttlMs).toISOString();
		this.db.transaction(() => {
			this.db.query("DELETE FROM enroll_tokens WHERE expires_at < ?").run(new Date(token.now - 24 * 60 * 60 * 1000).toISOString());
			this.db
				.query("INSERT INTO enroll_tokens (id, token_hash, created_at, expires_at, used_at, created_by, encrypted) VALUES (?, ?, ?, ?, NULL, ?, ?)")
				.run(token.id, token.tokenHash, new Date(token.now).toISOString(), expiresAt, token.createdBy, Number(token.encrypted));
		})();
		return expiresAt;
	}

	/** Uses the token up. One of the other port kind is unknown and stays unused. */
	consumeEnrollToken(tokenHash: string, now: number, encrypted: boolean): { readonly id: string } | EnrollRefusal {
		const row = this.db
			.query<{ id: string; expires_at: string; used_at: string | null }, [string, number]>("SELECT id, expires_at, used_at FROM enroll_tokens WHERE token_hash = ? AND encrypted = ?")
			.get(tokenHash, Number(encrypted));
		if (!row) return "unknown";
		if (row.used_at !== null) return "used";
		if (Date.parse(row.expires_at) <= now) return "expired";
		return this.db.query("UPDATE enroll_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL").run(new Date(now).toISOString(), row.id).changes === 1 ? { id: row.id } : "used";
	}

	/** Consumes the token and creates the approved device in one transaction, so a token enrolls at most one device. */
	enrollDevice(tokenHash: string, device: Parameters<Store["addDevice"]>[0]): "enrolled" | EnrollRefusal {
		return this.db.transaction(() => {
			const token = this.consumeEnrollToken(tokenHash, device.now, device.encrypted);
			if (typeof token === "string") return token;
			this.addDevice(device);
			return "enrolled";
		})();
	}

	touchDevice(id: string): void {
		this.db.query("UPDATE devices SET last_seen = ? WHERE id = ?").run(new Date().toISOString(), id);
	}

	getWork(id: string): WorkItem | null {
		return this.db.query<WorkItem, [string]>(`SELECT ${workColumns} FROM work_items WHERE id = ?`).get(id);
	}

	/**
	 * Improvement 504: sets the display title only. updated_at stays, because the work watcher judges a work's state from it
	 * and a new title is not progress.
	 */
	retitleWork(workId: string, title: string): WorkItem {
		if (this.db.query("UPDATE work_items SET title = ? WHERE id = ?").run(title, workId).changes !== 1) throw new WorkStoreError("work_not_found", [workId]);
		return this.getWork(workId)!;
	}

	/** The last work-session entry id whose evidence has been fully applied: the `since` cursor of the next read. */
	workEntryCursor(workId: string): string | null {
		return this.db.query<{ entry_cursor: string | null }, [string]>("SELECT entry_cursor FROM work_items WHERE id = ?").get(workId)?.entry_cursor ?? null;
	}

	setWorkEntryCursor(workId: string, entryId: string): void {
		this.db.query("UPDATE work_items SET entry_cursor = ? WHERE id = ?").run(entryId, workId);
	}

	/** The unfinished works of a conversation, oldest first. */
	openWorks(ownerConv: string): WorkItem[] {
		return this.db.query<WorkItem, [string]>(`SELECT ${workColumns} FROM work_items INDEXED BY work_items_open WHERE owner_conv = ? AND ${unfinishedWork} ORDER BY created_at, id`).all(ownerConv);
	}

	/** The `limit` works of a conversation that finished last, newest first. */
	finishedWorks(ownerConv: string, limit: number): WorkItem[] {
		return this.db.query<WorkItem, [string, number]>(`SELECT ${workColumns} FROM work_items WHERE owner_conv = ? AND status IN ('completed','failed','cancelled')
			ORDER BY updated_at DESC LIMIT ?`).all(ownerConv, limit);
	}

	/** The works of a conversation whose state can still change: the unfinished ones, and finished ones with a command that is not settled. */
	unsettledWorks(ownerConv: string): WorkItem[] {
		return this.db.query<WorkItem, [string]>(`SELECT ${workColumns} FROM work_items INDEXED BY work_items_open WHERE owner_conv = ?1 AND ${unfinishedWork}
			UNION SELECT ${workColumns} FROM work_items WHERE +owner_conv = ?1 AND id IN (SELECT work_id FROM work_commands WHERE delivery IN ('pending','sending','unknown'))
			ORDER BY createdAt, id`).all(ownerConv);
	}

	/** One page of works, newest first, after work `after` (null: the newest), and how many there are. Null when `after` is not one of them. */
	workPage(ownerConv: string, after: string | null, limit: number): { works: WorkItem[]; total: number; more: boolean } | null {
		const last = after === null ? null : this.getWork(after);
		if (after !== null && last?.ownerConv !== ownerConv) return null;
		const rows = this.db.query<WorkItem, [string, string, string, number]>(`SELECT ${workColumns} FROM work_items WHERE owner_conv = ? AND (created_at, id) < (?, ?)
			ORDER BY created_at DESC, id DESC LIMIT ?`).all(ownerConv, last?.createdAt ?? "~", last?.id ?? "", limit + 1);
		const total = this.db.query<{ n: number }, [string]>("SELECT COUNT(*) AS n FROM work_items WHERE owner_conv = ?").get(ownerConv)!.n;
		return { works: rows.slice(0, limit), total, more: rows.length > limit };
	}

	/** The folders the works of a conversation ran in, each once. */
	workCwds(ownerConv: string): string[] {
		return this.db.query<{ cwd: string }, [string]>(`WITH RECURSIVE folder(cwd) AS (
			SELECT MIN(cwd) FROM work_items WHERE owner_conv = ?1
			UNION ALL SELECT (SELECT MIN(cwd) FROM work_items WHERE owner_conv = ?1 AND cwd > folder.cwd) FROM folder WHERE folder.cwd IS NOT NULL)
			SELECT cwd FROM folder WHERE cwd IS NOT NULL`).all(ownerConv).map((row) => row.cwd);
	}

	listWorks(ownerConv: string): WorkItem[] {
		return this.db.query<WorkItem, [string]>(`SELECT ${workColumns} FROM work_items WHERE owner_conv = ? ORDER BY created_at, id`).all(ownerConv);
	}

	/**
	 * Improvement 349: records the model [workId] runs on now. A repeat of the last row's model and thinking level adds
	 * nothing and returns null; a change adds one row and returns it.
	 */
	recordWorkModel(workId: string, model: WorkModel): WorkModel | null {
		return this.db.transaction(() => {
			const last = this.currentWorkModel(workId);
			if (last && last.provider === model.provider && last.modelId === model.modelId && last.thinkingLevel === model.thinkingLevel) return null;
			this.db.query("INSERT INTO work_models (work_id, provider, model_id, thinking_level, reason, at) VALUES (?, ?, ?, ?, ?, ?)")
				.run(workId, model.provider, model.modelId, model.thinkingLevel, model.reason, model.at);
			return model;
		}).immediate();
	}

	currentWorkModel(workId: string): WorkModel | null {
		return this.db.query<WorkModel, [string]>(`SELECT ${workModelColumns} FROM work_models WHERE work_id = ? ORDER BY seq DESC LIMIT 1`).get(workId);
	}

	/** The model a work was assigned with and the one it runs on now; the same row while the session never changed model. Null without a record. */
	workModelSpan(workId: string): { readonly assigned: WorkModel; readonly current: WorkModel } | null {
		const current = this.currentWorkModel(workId);
		return current && { assigned: this.db.query<WorkModel, [string]>(`SELECT ${workModelColumns} FROM work_models WHERE work_id = ? ORDER BY seq LIMIT 1`).get(workId)!, current };
	}

	/** Runtime evidence changes observation state, never command receipt or a known terminal result. */
	observeWork(workId: string, status: "running" | "waiting" | "waiting_input" | "unknown", reason: string): WorkItem {
		return this.db.transaction(() => {
			const work = this.getWork(workId);
			if (!work) throw new WorkStoreError("work_not_found", [workId]);
			if (terminalWork(work.status) || work.status === status) return work;
			const observation = this.recordWorkUpdate(workId, {
				sourceKey: `observation:${crypto.randomUUID()}`,
				kind: "observation",
				commandSeq: null,
				summary: reason,
				details: { status, previousStatus: work.status, previousReason: work.statusReason },
			});
			this.db.query("UPDATE work_items SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?")
				.run(status, reason, observation.receivedAt, workId);
			return { ...work, status, statusReason: reason, updatedAt: observation.receivedAt };
		}).immediate();
	}

	/**
	 * Bug 72: the work watcher judged that the work's latest accepted cancel stopped its run (`cancel_stopped`). Store that
	 * judgment as `cancelled`, so workSummary, zgw_work_list, main session rotation and the status board agree. Nothing
	 * changes unless that cancel is still the latest command and the work is unfinished. The change is an observation: it
	 * does not wake main, and a later failed or cancelled report on the cancel command can still set the final state (a later
	 * success cannot, agent isolation todo 18).
	 */
	closeStoppedCancel(workId: string, commandSeq: number): WorkItem | null {
		return this.db.transaction(() => {
			const work = this.getWork(workId);
			if (!work || terminalWork(work.status)) return null;
			const command = this.latestWorkCommand(workId);
			if (command?.seq !== commandSeq || command.kind !== "cancel" || command.delivery !== "accepted") return null;
			const observation = this.recordWorkUpdate(workId, {
				sourceKey: `cancel-stopped:${command.id}`,
				kind: "observation",
				commandSeq,
				summary: "cancel_stopped",
				details: { status: "cancelled", previousStatus: work.status, previousReason: work.statusReason },
			});
			this.db.query("UPDATE work_items SET status = 'cancelled', status_reason = 'cancel_stopped', updated_at = ? WHERE id = ?")
				.run(observation.receivedAt, workId);
			return this.getWork(workId);
		}).immediate();
	}

	/**
	 * Bug 282: housekeeping reconcile closes an unfinished work from recorded evidence (`reconcile_*` reason). Nothing changes
	 * unless `expectedSeq` is still the latest command that asks for a report (bug 931: the one the evidence is about) and the work is unfinished,
	 * not waiting_input and has no unresolved decision. In the same transaction every pending/sending/unknown command becomes rejected with the reason as its error,
	 * so it is never re-sent and a later instruct is not refused. The change is an observation, not a terminal report:
	 * it does not wake main, and a report on a newer command still sets the final state. With [tell], main also gets that text as an alert,
	 * stored with the close, so a stop of the gateway between them cannot lose it.
	 */
	closeByReconcile(workId: string, expectedSeq: number, status: "failed" | "cancelled", reason: string, evidence: Record<string, unknown>, tell?: string): WorkItem | null {
		return this.db.transaction(() => {
			const work = this.getWork(workId);
			if (!work || terminalWork(work.status) || work.status === "waiting_input") return null;
			const latest = this.lastWorkCommand(workId, ({ payload }) => !asksNoReport(payload));
			if (latest?.seq !== expectedSeq || this.unresolvedWorkDecisions(workId) > 0) return null;
			const settled = this.unsettledWorkCommands(workId).map((c) => c.id);
			for (const id of settled) this.setWorkCommandDelivery(id, "rejected", { error: reason });
			const observation = this.recordWorkUpdate(workId, {
				sourceKey: `reconcile:${reason}:${latest.id}`,
				kind: "observation",
				commandSeq: expectedSeq,
				summary: reason,
				details: { status, previousStatus: work.status, previousReason: work.statusReason, evidence, settledCommandIds: settled },
			});
			this.db.query("UPDATE work_items SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?")
				.run(status, reason, observation.receivedAt, workId);
			if (tell) this.recordWatchAlert(workId, { sourceKey: `reconcile:told:${reason}:${latest.id}`, commandSeq: expectedSeq, summary: tell,
				details: { source: "watcher", verdict: "closed", reason } });
			return this.getWork(workId);
		}).immediate();
	}

	/**
	 * Bug 767: main closes a work whose goal is met, so a work whose last report finished only an instruction does not stay open. What holds
	 * back a completed report holds this back too. The change is an observation, as in closeStoppedCancel: main did it and is not woken.
	 * Bug 931: so does the gateway when the work that took over the rest is done. No report is due from a work that main told to wait or
	 * whose rest another work has.
	 */
	completeWork(workId: string, sourceKey: string, summary: string): void {
		this.db.transaction(() => {
			const work = this.getWork(workId)!;
			if (terminalWork(work.status)) throw new WorkStoreError("work_already_finished", [workId]);
			this.reconcileWorkDecisionReceipts(workId);
			const required = this.requiredWorkDecisionIds(workId);
			if (required.length > 0) throw new WorkStoreError("required_decisions_pending", required);
			const unresolved = this.unsettledWorkCommands(workId);
			if (unresolved.length > 0) throw new WorkStoreError("unresolved_work_commands", unresolved.map((c) => c.id));
			if (this.reportsOnLastAsked(workId).length === 0 && this.standingHold(workId) === null) throw new WorkStoreError("work_still_running", [workId]);
			const { receivedAt } = this.recordWorkUpdate(workId, { sourceKey, kind: "observation", commandSeq: null, summary,
				details: { status: "completed", previousStatus: work.status, previousReason: work.statusReason } });
			this.closeWorkDecisions(workId, "completed", receivedAt);
			this.db.query("UPDATE work_items SET status = 'completed', status_reason = ?, updated_at = ? WHERE id = ?").run(summary, receivedAt, workId);
		}).immediate();
	}

	/** Bug 931: main says why the work stands still. It takes the place of the reason before it. */
	holdWork(workId: string, kind: WorkHold["kind"], toWork: string | null = null): void {
		this.db.transaction(() => {
			const { latestCommandSeq: seq } = this.getWork(workId)!;
			const { receivedAt } = this.recordWorkUpdate(workId, { sourceKey: `hold:${crypto.randomUUID()}`, kind: "observation", commandSeq: null, summary: `hold_${kind}`,
				details: { to_work: toWork } });
			this.db.query("INSERT OR REPLACE INTO work_holds (work_id, kind, to_work, seq, at) VALUES (?, ?, ?, ?, ?)").run(workId, kind, toWork, seq, receivedAt);
		}).immediate();
	}

	/**
	 * Bug 931: main's reason while it is true: nobody took it back, and the work got no instruction to report on and no cancel since. A message of
	 * the user also ends a wait: the user wants something now. It gives a work that was handed over nothing back.
	 */
	standingHold(workId: string): WorkHold | null {
		const hold = this.db.query<WorkHold, [string]>("SELECT kind, to_work AS toWork, seq, at, rested_at AS restedAt FROM work_holds WHERE work_id = ? AND ended_at IS NULL").get(workId);
		return hold !== null && this.workCommandsAfter(workId, hold.seq).every(({ payload }) =>
			workNotice(payload) || (asksNoReport(payload) && (hold.kind === "handover" || !byUser(payload)))) ? hold : null;
	}

	/** Bug 931: main's reason is no longer true. The work gets its full time to go on from [at]. */
	endWorkHold(workId: string, why: string, at: string): void {
		this.db.transaction(() => {
			if (this.db.query("UPDATE work_holds SET ended_at = ? WHERE work_id = ? AND ended_at IS NULL").run(at, workId).changes === 0) return;
			this.recordWorkUpdate(workId, { sourceKey: `hold:${crypto.randomUUID()}`, kind: "observation", commandSeq: null, summary: `hold_ended_${why}`, details: null });
		}).immediate();
	}

	/** Bug 931: the work came to rest after main told it to wait, so what it does or reports after [at] is something new. */
	restWorkHold(workId: string, at: string): void {
		this.db.query("UPDATE work_holds SET rested_at = ? WHERE work_id = ? AND ended_at IS NULL").run(at, workId);
	}

	/** Bug 931: when the last reason of main stopped being true without a new instruction (ms); null when none did. */
	workHoldEndedAt(workId: string): number | null {
		const at = this.db.query<{ at: string | null }, [string]>("SELECT ended_at AS at FROM work_holds WHERE work_id = ?").get(workId)?.at;
		return at ? Date.parse(at) : null;
	}

	/** Unresolved decisions (questions, permissions) of one work. */
	unresolvedWorkDecisions(workId: string): number {
		return this.db.query<{ n: number }, [string]>(`SELECT COUNT(*) AS n FROM decisions WHERE work_id = ? AND ${unresolvedDecisions}`).get(workId)?.n ?? 0;
	}

	/**
	 * Bug 427: decisions of one work that need a person now: unanswered, or answered but not confirmed. A submitted decision
	 * was answered and waits for the engine's receipt; nobody can act on it. Bug 847: a card the work does not wait on stays in
	 * the inbox only.
	 */
	awaitingWorkDecisions(workId: string): number {
		return this.db.query<{ n: number }, [string]>(`SELECT COUNT(*) AS n FROM decisions WHERE work_id = ? AND ${awaitedDecision}`).get(workId)?.n ?? 0;
	}

	/** Bug 847: every card of the work a person can still act on, with the facts that say whether the work still waits for it (src/work-watch.ts cardWait). */
	openWorkCards(workId: string): OpenWorkCard[] {
		return this.db.query<Omit<OpenWorkCard, "answered" | "changedAt"> & { answered: number; changedAt: string }, [string]>(`SELECT binding_state AS binding, status, reason,
			submission_id IS NOT NULL AS answered, updated_at AS changedAt, source_command_seq AS commandSeq FROM decisions WHERE work_id = ? AND status IN ('pending','needs_review')`)
			.all(workId).map((row) => ({ ...row, answered: row.answered === 1, changedAt: Date.parse(row.changedAt) }));
	}

	/**
	 * Bug 649: when a question or permission of one work last ended (ms): its answer reached the work, or its card was deleted or closed,
	 * or (bug 847) it is a question that timed out unanswered, which the work no longer waits on.
	 */
	workDecisionEndedAt(workId: string): number | null {
		const at = this.db.query<{ at: string | null }, [string]>(`SELECT MAX(at) AS at FROM (SELECT MAX(updated_at) AS at FROM decisions WHERE work_id = ?1 AND status = 'delivered' UNION ALL SELECT MAX(updated_at) FROM decisions WHERE work_id = ?1 AND status = 'closed' UNION ALL SELECT MAX(updated_at) FROM decisions WHERE work_id = ?1 AND ${expiredUnansweredQuestion})`).get(workId)?.at;
		return at ? Date.parse(at) : null;
	}

	/** The decisions that hold back a work's completion: required, unresolved, not an expired unanswered question (bugs 428, 846). */
	requiredWorkDecisionIds(workId: string): string[] {
		return this.db.query<{ id: string }, [string]>(`SELECT id FROM decisions WHERE work_id = ? AND required = 1 AND ${unresolvedDecisions} AND NOT ${expiredUnansweredQuestion} ORDER BY id`)
			.all(workId).map((row) => row.id);
	}

	/**
	 * A runtime alert (watcher or scheduled native error): an unreported update, recorded once per source key. It never
	 * changes the work's status, command receipts or decisions, so a work that runs again is judged again from its signals.
	 * Its kind is "failed" unless the caller names another one (a check that main booked is no failure).
	 */
	recordWatchAlert(workId: string, alert: Pick<WorkUpdate, "sourceKey" | "commandSeq" | "summary" | "details"> & { readonly kind?: WorkUpdateKind }): WorkUpdate | null {
		return this.db.transaction(() => {
			if (!this.getWork(workId)) throw new WorkStoreError("work_not_found", [workId]);
			if (this.db.query("SELECT 1 FROM work_updates WHERE work_id = ? AND source_key = ?").get(workId, alert.sourceKey)) return null;
			const update: WorkUpdate = { kind: "failed", ...alert, id: crypto.randomUUID(), workId, receivedAt: new Date().toISOString(), notifiedSessionPath: null, reportedEventSeq: null };
			this.db.query("INSERT INTO work_updates (id, work_id, source_key, kind, command_seq, summary, details, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
				.run(update.id, workId, update.sourceKey, update.kind, update.commandSeq, update.summary, JSON.stringify(update.details), update.receivedAt);
			return update;
		}).immediate();
	}

	getWorkCommand(id: string): WorkCommand | null {
		const row = this.db.query<Omit<WorkCommand, "payload"> & { payload: string }, [string]>(`SELECT ${commandColumns} FROM work_commands WHERE id = ?`).get(id);
		return row ? toWorkCommand(row) : null;
	}

	private workCommandByKey(key: string): WorkCommand | null {
		const row = this.db.query<Omit<WorkCommand, "payload"> & { payload: string }, [string]>(`SELECT ${commandColumns} FROM work_commands WHERE request_key = ?`).get(key);
		return row ? toWorkCommand(row) : null;
	}

	/** Every command of a work. Private, so only a test that names it in brackets reads them all (bug 702); see currentWorkCommands. */
	private listWorkCommands(workId: string): WorkCommand[] {
		return this.db.query<Omit<WorkCommand, "payload"> & { payload: string }, [string]>(`SELECT ${commandColumns} FROM work_commands WHERE work_id = ? ORDER BY seq`).all(workId).map(toWorkCommand);
	}

	/** The work's commands that wait for a send or a receipt, oldest first. */
	unsettledWorkCommands(workId: string): WorkCommand[] {
		return this.db.query<StoredWorkCommand, [string]>(`SELECT ${commandColumns} FROM work_commands WHERE work_id = ? AND delivery IN ('pending','sending','unknown') ORDER BY seq`).all(workId).map(toWorkCommand);
	}

	latestWorkCommand(workId: string): WorkCommand | null {
		const row = this.db.query<StoredWorkCommand, [string]>(`SELECT ${commandColumns} FROM work_commands WHERE work_id = ? ORDER BY seq DESC LIMIT 1`).get(workId);
		return row ? toWorkCommand(row) : null;
	}

	/** The command of this work with this request key. */
	workCommandOf(workId: string, requestKey: string): WorkCommand | undefined {
		const command = this.workCommandByKey(requestKey);
		return command?.workId === workId ? command : undefined;
	}

	/** The command of this work with this id. */
	workCommandById(workId: string, id: unknown): WorkCommand | undefined {
		const command = typeof id === "string" ? this.getWorkCommand(id) : null;
		return command?.workId === workId ? command : undefined;
	}

	workCommandAt(workId: string, seq: number): WorkCommand | null {
		const row = this.db.query<StoredWorkCommand, [string, number]>(`SELECT ${commandColumns} FROM work_commands WHERE work_id = ? AND seq = ?`).get(workId, seq);
		return row ? toWorkCommand(row) : null;
	}

	/** The commands after `seq`, oldest first. The caller starts near the latest one. */
	workCommandsAfter(workId: string, seq: number): WorkCommand[] {
		return this.db.query<StoredWorkCommand, [string, number]>(`SELECT ${commandColumns} FROM work_commands WHERE work_id = ? AND seq > ? ORDER BY seq`).all(workId, seq).map(toWorkCommand);
	}

	/**
	 * The commands that decide the state of a work, oldest first: the ones not settled yet, and all from the last command that asks for a
	 * report on (not a merge notice, a no-report instruction or the watcher's own status request).
	 */
	currentWorkCommands(workId: string): WorkCommand[] {
		const from = this.lastWorkCommand(workId, ({ payload }) => !workNotice(payload) && !asksNoReport(payload))?.seq ?? 0;
		return [...this.unsettledWorkCommands(workId).filter((command) => command.seq < from), ...this.workCommandsAfter(workId, from - 1)];
	}

	/** The newest command before `seq` (of all without it) that `matches`. Read newest first, a page at a time, so a match among the last ones reads few. */
	lastWorkCommand(workId: string, matches: (command: WorkCommand) => boolean, seq = Number.MAX_SAFE_INTEGER): WorkCommand | null {
		for (let before = seq; ;) {
			const page = this.db.query<StoredWorkCommand, [string, number]>(`SELECT ${commandColumns} FROM work_commands WHERE work_id = ? AND seq < ? ORDER BY seq DESC LIMIT 20`).all(workId, before).map(toWorkCommand);
			const found = page.find(matches);
			if (found || page.length < 20) return found ?? null;
			before = page.at(-1)!.seq;
		}
	}

	/** The newest `limit` commands, oldest first, and how many the work has. */
	workCommandPage(workId: string, limit: number): { commands: WorkCommand[]; total: number } {
		const rows = this.db.query<StoredWorkCommand, [string, number]>(`SELECT ${commandColumns} FROM work_commands WHERE work_id = ? ORDER BY seq DESC LIMIT ?`).all(workId, limit);
		return { commands: rows.reverse().map(toWorkCommand), total: this.latestWorkCommand(workId)?.seq ?? 0 };
	}

	/** Whether a work of this conversation started under `requestKey`, or with `mode` strictly after `at`. */
	workStartedWith(ownerConv: string, requestKey: string, mode: string, at: string): boolean {
		return this.db.query(`SELECT 1 FROM work_commands AS c CROSS JOIN work_items AS w ON w.id = c.work_id
			WHERE c.request_key = ?2 AND c.kind = 'start' AND w.owner_conv = ?1
			UNION ALL SELECT 1 FROM work_commands AS c CROSS JOIN work_items AS w ON w.id = c.work_id
			WHERE c.kind = 'start' AND c.created_at > ?4 AND json_extract(c.payload, '$.mode') = ?3 AND w.owner_conv = ?1 LIMIT 1`).get(ownerConv, requestKey, mode, at) !== null;
	}

	/** Persist the version claim and normal work/command in one transaction, before any dispatch. */
	createOmoCheck(version: string, request: WorkStartRequest): {
		readonly outcome: "started" | "unchanged"; readonly version: string; readonly workId: string | null;
	} {
		return this.db.transaction(() => {
			const last = this.getSetting("omo-check.last-attempted-version") ?? OMO_CHECK_BASELINE;
			if (version === last || version === OMO_CHECK_BASELINE) {
				this.setSetting("omo-check.last-attempted-version", version);
				return { outcome: "unchanged" as const, version, workId: null };
			}
			const existing = this.workCommandByKey(request.requestKey);
			if (existing) {
				this.setSetting("omo-check.last-attempted-version", version);
				return { outcome: "unchanged" as const, version, workId: existing.workId };
			}
			const { work } = this.createWork(request);
			this.setSetting(`omo-check.work.${work.id}`, version);
			this.setSetting("omo-check.last-attempted-version", version);
			return { outcome: "started" as const, version, workId: work.id };
		}).immediate();
	}

	/** Whether a scheduled run (improvement 477) started this work. */
	isScheduledWork(workId: string): boolean {
		return this.db.query("SELECT 1 FROM scheduled_run_occurrences WHERE work_id = ? LIMIT 1").get(workId) !== null;
	}

	isOmoCheckWork(workId: string): boolean {
		return this.getSetting(`omo-check.work.${workId}`) !== null;
	}

	listScheduledRuns(): ScheduledRun[] {
		return this.db.query<ScheduledRunRow, []>(`SELECT ${scheduledRunColumns} FROM scheduled_runs ORDER BY created_at, id`).all().map(toScheduledRun);
	}

	getScheduledRun(id: string): ScheduledRun | null {
		const row = this.db.query<ScheduledRunRow, [string]>(`SELECT ${scheduledRunColumns} FROM scheduled_runs WHERE id = ?`).get(id);
		return row ? toScheduledRun(row) : null;
	}

	createScheduledRun(input: ScheduledRunInput, now: string): ScheduledRun {
		return this.db.transaction(() => {
			const count = this.db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM scheduled_runs").get()?.n ?? 0;
			if (count >= SCHEDULE_LIMIT) throw new ScheduledRunStoreError("schedule_limit");
			const run: ScheduledRun = { ...input, id: crypto.randomUUID(), contentDigest: createHash("sha256").update(input.content).digest("hex"),
				createdAt: now, updatedAt: now, revision: 1 };
			this.writeScheduledRun("INSERT INTO scheduled_runs (name, rule, content_kind, content, content_digest, cwd, script_timeout_s, work_limit_min, enabled, created_by, created_at, updated_at, revision, id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", run);
			return run;
		}).immediate();
	}

	/** An edit names the revision it was made from; a stale one is refused, so two editors never overwrite each other. */
	updateScheduledRun(id: string, expectedRevision: number, patch: ScheduledRunPatch, now: string): ScheduledRun {
		return this.db.transaction(() => {
			const run = this.getScheduledRun(id);
			if (!run) throw new ScheduledRunStoreError("schedule_not_found", id);
			if (run.revision !== expectedRevision) throw new ScheduledRunStoreError("revision_conflict", id);
			const content = patch.content ?? run.content;
			const next: ScheduledRun = { ...run, ...patch, contentDigest: createHash("sha256").update(content).digest("hex"), updatedAt: now, revision: run.revision + 1 };
			this.writeScheduledRun("UPDATE scheduled_runs SET name = ?, rule = ?, content_kind = ?, content = ?, content_digest = ?, cwd = ?, script_timeout_s = ?, work_limit_min = ?, enabled = ?, created_by = ?, created_at = ?, updated_at = ?, revision = ? WHERE id = ?", next);
			return next;
		}).immediate();
	}

	/**
	 * The loop turns a `once` schedule off after its one occurrence. The revision stays (plan: only updated_at changes), so an
	 * edit the user started from that revision is not refused because of it. False when it is already off or gone.
	 */
	turnOffScheduledRun(id: string, now: string): boolean {
		return this.db.query("UPDATE scheduled_runs SET enabled = 0, updated_at = ? WHERE id = ? AND enabled = 1").run(now, id).changes === 1;
	}

	private writeScheduledRun(sql: string, run: ScheduledRun): void {
		this.db.query(sql).run(run.name, JSON.stringify(run.rule), run.contentKind, run.content, run.contentDigest, run.cwd, run.scriptTimeoutS,
			run.workLimitMin, run.enabled ? 1 : 0, run.createdBy, run.createdAt, run.updatedAt, run.revision, run.id);
	}

	/** Removes the schedule and its settled occurrences; open ones (and their works) stay until the work ends. */
	deleteScheduledRun(id: string): boolean {
		return this.db.transaction(() => {
			if (this.db.query("DELETE FROM scheduled_runs WHERE id = ?").run(id).changes !== 1) return false;
			this.deleteSettledOccurrences(this.occurrenceWorkRows("schedule_id = ?", id));
			return true;
		}).immediate();
	}

	/** Settled occurrences left by deleted schedules; returns how many were removed. */
	purgeOrphanOccurrences(): number {
		return this.db.transaction(() => {
			const orphans = this.db.query<{ id: string }, []>(`WITH RECURSIVE schedule(id) AS (
				SELECT MIN(schedule_id) FROM scheduled_run_occurrences
				UNION ALL SELECT (SELECT MIN(schedule_id) FROM scheduled_run_occurrences WHERE schedule_id > schedule.id) FROM schedule WHERE schedule.id IS NOT NULL)
				SELECT id FROM schedule WHERE id IS NOT NULL AND id NOT IN (SELECT id FROM scheduled_runs)`).all();
			return orphans.reduce((removed, { id }) => removed + this.deleteSettledOccurrences(this.occurrenceWorkRows("schedule_id = ?", id)), 0);
		}).immediate();
	}

	private deleteSettledOccurrences(rows: readonly OccurrenceWorkRow[]): number {
		let removed = 0;
		for (const row of rows) {
			if (occurrenceOpen(row)) continue;
			removed += this.db.query("DELETE FROM scheduled_run_occurrences WHERE schedule_id = ? AND due_at = ?").run(row.scheduleId, row.dueAt).changes;
		}
		return removed;
	}

	private occurrenceWorkRows(where: string, ...params: string[]): OccurrenceWorkRow[] {
		return this.db.query<OccurrenceWorkRow, string[]>(`SELECT ${occurrenceColumns}, w.status AS workStatus FROM scheduled_run_occurrences
			LEFT JOIN work_items w ON w.id = work_id WHERE ${where} ORDER BY due_at`).all(...params);
	}

	/** The occurrences that are not over: a running script, or a started work that is unfinished. */
	private openOccurrences(): OccurrenceWorkRow[] {
		return this.db.query<OccurrenceWorkRow, []>(`SELECT ${occurrenceColumns}, NULL AS workStatus FROM scheduled_run_occurrences WHERE state = 'running'
			UNION ALL SELECT ${occurrenceColumns}, w.status AS workStatus FROM work_items w INDEXED BY work_items_open
			CROSS JOIN scheduled_run_occurrences ON work_id = w.id WHERE w.${unfinishedWork} AND state = 'started' ORDER BY dueAt`).all();
	}

	private scheduledOccurrence(key: OccurrenceKey): ScheduledOccurrence | null {
		const row = this.db.query<OccurrenceRow, [string, string]>(`SELECT ${occurrenceColumns} FROM scheduled_run_occurrences WHERE schedule_id = ? AND due_at = ?`)
			.get(key.scheduleId, key.dueAt);
		return row ? toOccurrence(row) : null;
	}

	/**
	 * False only when the occurrence already has a row. Not INSERT OR IGNORE: that also skips CHECK and NOT NULL violations,
	 * which must throw instead of looking like a written row.
	 */
	private insertOccurrence(occurrence: ScheduledOccurrence): boolean {
		return this.db.query(`INSERT INTO scheduled_run_occurrences (schedule_id, due_at, source, state, reason, detail, work_id, owner_slot,
			script_timeout_s, work_limit_min, recorded_at, started_at, finished_at, work_cancel_sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(schedule_id, due_at) DO NOTHING`)
			.run(occurrence.scheduleId, occurrence.dueAt, occurrence.source, occurrence.state, occurrence.reason,
				occurrence.detail === null ? null : JSON.stringify(occurrence.detail), occurrence.workId, occurrence.ownerSlot, occurrence.scriptTimeoutS,
				occurrence.workLimitMin, occurrence.recordedAt, occurrence.startedAt, occurrence.finishedAt, occurrence.workCancelSentAt).changes === 1;
	}

	/** A new occurrence row of [run] with the schedule's limits copied into it. */
	private newOccurrence(run: ScheduledRun, fields: Pick<ScheduledOccurrence, "dueAt" | "source" | "state" | "reason" | "detail" | "ownerSlot" | "recordedAt" | "finishedAt">): ScheduledOccurrence {
		return { ...fields, scheduleId: run.id, workId: null, scriptTimeoutS: run.scriptTimeoutS, workLimitMin: run.workLimitMin, startedAt: null, workCancelSentAt: null };
	}

	/**
	 * Takes one occurrence for this gateway, in one immediate transaction so two Stores (two gateway slots) never both get
	 * `claimed`. An occurrence that already has a row is `exists`. An open earlier occurrence of the same schedule turns this
	 * one into a recorded `skipped_overlap`.
	 */
	claimScheduledOccurrence(claim: OccurrenceClaim): ClaimResult {
		return this.db.transaction((): ClaimResult => {
			const run = this.getScheduledRun(claim.scheduleId);
			if (!run) throw new ScheduledRunStoreError("schedule_not_found", claim.scheduleId);
			const existing = this.scheduledOccurrence(claim);
			if (existing) return { kind: "exists", occurrence: existing };
			const blocking = this.openOccurrences().find((row) => row.scheduleId === claim.scheduleId);
			// The existence check above runs in this immediate transaction, so an insert that writes nothing is a Store bug:
			// fail rather than report a claim or a skip with no row behind it.
			const written = (occurrence: ScheduledOccurrence): ScheduledOccurrence => {
				if (!this.insertOccurrence(occurrence)) throw new Error(`scheduled occurrence not written: ${occurrence.scheduleId}@${occurrence.dueAt}`);
				return occurrence;
			};
			if (!blocking) {
				return { kind: "claimed", occurrence: written(this.newOccurrence(run, { dueAt: claim.dueAt, source: claim.source, state: "running", reason: null,
					detail: null, ownerSlot: claim.slot, recordedAt: claim.now, finishedAt: null })) };
			}
			const reason = blocking.workId === null ? `blocked_by_script:${blocking.dueAt}` : `blocked_by:${blocking.workId}`;
			const firstForWork = blocking.workId !== null && !this.db.query("SELECT 1 FROM scheduled_run_occurrences WHERE schedule_id = ? AND state = 'skipped_overlap' AND reason = ?")
				.get(claim.scheduleId, reason);
			const occurrence = written(this.newOccurrence(run, { dueAt: claim.dueAt, source: claim.source, state: "skipped_overlap", reason, detail: null,
				ownerSlot: claim.slot, recordedAt: claim.now, finishedAt: claim.now }));
			return { kind: "overlap", occurrence, blockingWorkId: blocking.workId, firstForWork };
		}).immediate();
	}

	/**
	 * Ends a running occurrence (compare-and-set: any other state is left alone and null comes back). `started` creates its
	 * work in the same transaction, like createOmoCheck; the caller dispatches the work after this returns.
	 */
	finishScheduledOccurrence(key: OccurrenceKey, outcome: OccurrenceOutcome, now: string): ScheduledOccurrence | null {
		return this.db.transaction(() => {
			if (this.scheduledOccurrence(key)?.state !== "running") return null;
			switch (outcome.kind) {
				case "skipped_empty":
					this.db.query("UPDATE scheduled_run_occurrences SET state = 'skipped_empty', finished_at = ? WHERE schedule_id = ? AND due_at = ?")
						.run(now, key.scheduleId, key.dueAt);
					break;
				case "failed":
					this.db.query("UPDATE scheduled_run_occurrences SET state = 'failed', reason = ?, detail = ?, finished_at = ? WHERE schedule_id = ? AND due_at = ?")
						.run(outcome.reason, outcome.detail ? JSON.stringify(outcome.detail) : null, now, key.scheduleId, key.dueAt);
					break;
				case "started": {
					const requestKey = `schedule:${key.scheduleId}@${key.dueAt}`;
					const { title, goal, cwd, instructions, sessionDir } = outcome.work;
					// Same session file naming as a main-started work (WorkRouter start); no thinkingLevel, so the engine default applies (IS-9).
					const { work } = this.createWork({ ownerConv: "main", title, goal, cwd,
						sessionPath: join(sessionDir, `zgw-work-${createHash("sha256").update(requestKey).digest("hex")}.jsonl`),
						requestKey, sourceSessionPath: "/internal/schedule",
						payload: { automation: "scheduled-run", scheduleId: key.scheduleId, dueAt: key.dueAt, instructions } });
					this.db.query("UPDATE scheduled_run_occurrences SET state = 'started', work_id = ?, started_at = ? WHERE schedule_id = ? AND due_at = ?")
						.run(work.id, now, key.scheduleId, key.dueAt);
					break;
				}
			}
			return this.scheduledOccurrence(key);
		}).immediate();
	}

	/** Records a final occurrence without a claim (`missed`, or `failed` before it started); false when it already has a row. */
	recordScheduledOccurrence(record: OccurrenceRecord): boolean {
		return this.db.transaction(() => {
			const run = this.getScheduledRun(record.scheduleId);
			if (!run) throw new ScheduledRunStoreError("schedule_not_found", record.scheduleId);
			return this.insertOccurrence(this.newOccurrence(run, { dueAt: record.dueAt, source: record.source, state: record.state, reason: record.reason,
				detail: record.detail ?? null, ownerSlot: null, recordedAt: record.now, finishedAt: record.now }));
		}).immediate();
	}

	/** The look-back cursor: the latest due time recorded from the rule. Manual runs do not move it. */
	lastRecordedDue(scheduleId: string): string | null {
		return this.db.query<{ due: string | null }, [string]>("SELECT MAX(due_at) AS due FROM scheduled_run_occurrences WHERE schedule_id = ? AND source = 'timer'")
			.get(scheduleId)?.due ?? null;
	}

	recentScheduledOccurrences(scheduleId: string, limit: number): ScheduledOccurrence[] {
		return this.db.query<OccurrenceRow, [string, number]>(`SELECT ${occurrenceColumns} FROM scheduled_run_occurrences WHERE schedule_id = ?
			ORDER BY recorded_at DESC, due_at DESC LIMIT ?`).all(scheduleId, limit).map(toOccurrence);
	}

	lastStartedOccurrence(scheduleId: string): ScheduledOccurrence | null {
		const row = this.db.query<OccurrenceRow, [string]>(`SELECT ${occurrenceColumns} FROM scheduled_run_occurrences
			WHERE schedule_id = ? AND state = 'started' ORDER BY started_at DESC LIMIT 1`).get(scheduleId);
		return row ? toOccurrence(row) : null;
	}

	/** Running occurrences recorded before [olderThan]: candidates for `interrupted` after a restart. */
	staleRunningOccurrences(olderThan: string): ScheduledOccurrence[] {
		return this.db.query<OccurrenceRow, [string]>(`SELECT ${occurrenceColumns} FROM scheduled_run_occurrences
			WHERE state = 'running' AND recorded_at < ? ORDER BY recorded_at, schedule_id`).all(olderThan).map(toOccurrence);
	}

	/** Started occurrences whose work is unfinished and has not been sent the time-limit cancel. */
	openStartedOccurrences(): ScheduledOccurrence[] {
		return this.openOccurrences().filter((row) => row.state === "started" && row.workCancelSentAt === null)
			.map(({ workStatus: _, ...row }) => toOccurrence(row));
	}

	markScheduledCancelSent(key: OccurrenceKey, now: string): boolean {
		return this.db.query(`UPDATE scheduled_run_occurrences SET work_cancel_sent_at = ?
			WHERE schedule_id = ? AND due_at = ? AND state = 'started' AND work_cancel_sent_at IS NULL`).run(now, key.scheduleId, key.dueAt).changes === 1;
	}

	/** Atomically creates the work and its first command; retries return the original identities. */
	createWork(request: WorkStartRequest): { work: WorkItem; command: WorkCommand } {
		return this.db.transaction(() => {
			const existing = this.workCommandByKey(request.requestKey);
			if (existing) {
				const work = this.getWork(existing.workId);
				if (!work || existing.kind !== "start" || existing.sourceSessionPath !== request.sourceSessionPath ||
					!isDeepStrictEqual(existing.payload, request.payload) || work.ownerConv !== request.ownerConv ||
					work.title !== request.title || work.goal !== request.goal || work.cwd !== request.cwd || work.sessionPath !== request.sessionPath) {
					throw new WorkStoreError("request_key_conflict", [request.requestKey]);
				}
				return { work, command: existing };
			}
			const now = new Date().toISOString();
			const work: WorkItem = { id: crypto.randomUUID(), ownerConv: request.ownerConv, title: request.title, goal: request.goal,
				cwd: request.cwd, sessionPath: request.sessionPath, status: "submitted", statusReason: null,
				latestCommandSeq: 1, omoCursor: null, createdAt: now, updatedAt: now, thinkingLevel: request.thinkingLevel ?? null };
			this.db.query("INSERT INTO work_items (id, owner_conv, title, goal, cwd, session_path, status, latest_command_seq, created_at, updated_at, thinking_level) VALUES (?, ?, ?, ?, ?, ?, 'submitted', 0, ?, ?, ?)")
				.run(work.id, work.ownerConv, work.title, work.goal, work.cwd, work.sessionPath, now, now, work.thinkingLevel);
			const command = this.insertWorkCommand(work.id, { ...request, kind: "start" }, now);
			return { work, command };
		}).immediate();
	}

	addWorkCommand(workId: string, request: WorkCommandRequest & { readonly kind: "instruct" | "cancel" }): WorkCommand {
		return this.db.transaction(() => {
			const existing = this.workCommandByKey(request.requestKey);
			if (existing) {
				if (existing.workId !== workId || existing.kind !== request.kind || existing.sourceSessionPath !== request.sourceSessionPath || !isDeepStrictEqual(existing.payload, request.payload)) {
					throw new WorkStoreError("request_key_conflict", [request.requestKey]);
				}
				return existing;
			}
			return this.insertWorkCommand(workId, request, new Date().toISOString());
		}).immediate();
	}

	private insertWorkCommand(workId: string, request: WorkCommandRequest & { readonly kind: WorkCommandKind }, now: string): WorkCommand {
		const work = this.getWork(workId);
		if (!work) throw new WorkStoreError("work_not_found", [workId]);
		const command: WorkCommand = { id: crypto.randomUUID(), workId, seq: work.latestCommandSeq + 1,
			requestKey: request.requestKey, kind: request.kind, payload: request.payload, delivery: "pending", disposition: null,
			sourceSessionPath: request.sourceSessionPath, createdAt: now, acceptedAt: null, error: null };
		this.db.query("INSERT INTO work_commands (id, work_id, seq, request_key, kind, payload, delivery, source_session_path, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)")
			.run(command.id, workId, command.seq, command.requestKey, command.kind, JSON.stringify(command.payload), command.sourceSessionPath, now);
		// Bug 767: a gateway notice asks for nothing, so it does not end the wait of a work, for its next instruction or for an answer. Work
		// 5417268e: an ended work answers a message without being opened again, so there is no state to put back after the answer.
		const answer = answersOnly(request.payload);
		const keeps = request.kind !== "instruct" || answer || (isGatewayNotice(request.payload) && (work.status === "waiting" || work.status === "waiting_input"));
		this.db.query("UPDATE work_items SET latest_command_seq = ?, status = ?, status_reason = ?, updated_at = ? WHERE id = ?")
			.run(command.seq, keeps ? work.status : "submitted", keeps ? work.statusReason : null, answer ? work.updatedAt : now, workId);
		// Bug 931: main tells the work to wait. A work whose rest another work has stays handed over, so it still closes with that work.
		if (object(request.payload) && request.payload.wait === true && this.standingHold(workId)?.kind !== "handover") this.holdWork(workId, "wait");
		return command;
	}

	/** Work 5417268e: a command of the user and main's note about it are stored together. A retry under the same key adds neither again. */
	addUserCommand(workId: string, kind: Exclude<UserNoteKind, "stop_answer">, request: WorkCommandRequest & { readonly kind: "instruct" | "cancel" }): WorkCommand {
		return this.db.transaction(() => {
			const command = this.addWorkCommand(workId, request);
			this.db.query("INSERT OR IGNORE INTO work_user_notes (work_id, kind, command_id, seq, at) VALUES (?, ?, ?, ?, ?)")
				.run(workId, kind, command.id, command.seq, command.createdAt);
			return command;
		}).immediate();
	}

	/** The newest messages of the user to the work, oldest first. */
	userMessages(workId: string, limit: number): WorkCommand[] {
		return this.db.query<{ seq: number }, [string, number]>("SELECT seq FROM work_user_notes WHERE work_id = ? AND kind IN ('message','reopen') ORDER BY id DESC LIMIT ?")
			.all(workId, limit).reverse().map(({ seq }) => this.workCommandAt(workId, seq)!);
	}

	/** The user stopped the answer of a work, which then waits for the next message. Returns the note, so a stop that failed can take it back. */
	noteAnswerStopped(workId: string): number {
		return this.db.transaction(() => {
			const at = new Date().toISOString();
			this.observeWork(workId, "waiting", "answer_stopped");
			return this.db.query<{ id: number }, [string, string]>(`INSERT INTO work_user_notes (work_id, kind, seq, at)
				SELECT id, 'stop_answer', latest_command_seq, ? FROM work_items WHERE id = ? RETURNING id`).get(at, workId)!.id;
		}).immediate();
	}

	dropAnswerStopped(id: number): void {
		this.db.query("DELETE FROM work_user_notes WHERE id = ? AND kind = 'stop_answer'").run(id);
	}

	/**
	 * When the user stopped the answer of the work, while that stands: the work got no instruction to report on since and reported nothing. It
	 * waits because the user wanted it to, also after it answered a question of the user, so it is neither stalled nor broken.
	 */
	standingAnswerStop(workId: string): string | null {
		const stop = this.db.query<{ seq: number; at: string }, [string]>("SELECT seq, at FROM work_user_notes WHERE work_id = ? AND kind = 'stop_answer' ORDER BY id DESC LIMIT 1").get(workId);
		if (!stop || (this.latestWorkReport(workId)?.receivedAt ?? "") > stop.at) return null;
		return this.workCommandsAfter(workId, stop.seq).every(({ payload }) => workNotice(payload) || asksNoReport(payload)) ? stop.at : null;
	}

	/** The notes main has not read, oldest first: of one work, or of every work of the conversation. It starts from them: finished works pile up. */
	unreadUserNotes(ownerConv: string, workId: string | null = null): UserNote[] {
		return this.db.query<Omit<UserNote, "payload"> & { payload: string | null }, [string, string | null]>(`SELECT n.id, n.work_id AS workId, w.title, n.kind, n.at,
			c.seq AS commandSeq, c.payload FROM work_user_notes n INDEXED BY work_user_notes_unread CROSS JOIN work_items w ON w.id = n.work_id LEFT JOIN work_commands c ON c.id = n.command_id
			WHERE n.read_at IS NULL AND w.owner_conv = ?1 AND (?2 IS NULL OR n.work_id = ?2) ORDER BY n.id`).all(ownerConv, workId)
			.map((row) => ({ ...row, payload: row.payload === null ? null : JSON.parse(row.payload) }));
	}

	readUserNote(id: number): void {
		this.db.query("UPDATE work_user_notes SET read_at = ? WHERE id = ? AND read_at IS NULL").run(new Date().toISOString(), id);
	}

	/**
	 * A positive receipt wins over a delayed timeout. Unknown is never made pending for retry. Bug 720: a command on its way is, when the
	 * engine's refusal proves that nothing of it ran; it keeps its seq, so it goes again before the later ones.
	 */
	setWorkCommandDelivery(id: string, delivery: WorkDelivery, evidence: { disposition?: string; error?: string } = {}): WorkCommand {
		return this.db.transaction(() => {
			const command = this.getWorkCommand(id);
			if (!command) throw new WorkStoreError("command_not_found", [id]);
			if (command.delivery === "accepted" || command.delivery === "superseded") return command;
			const transitions: Record<WorkDelivery, readonly WorkDelivery[]> = {
				pending: ["sending", "accepted", "rejected", "superseded"], sending: ["pending", "accepted", "rejected", "unknown"],
				unknown: ["accepted", "rejected", "superseded"], rejected: ["superseded"], accepted: [], superseded: [],
			};
			if (command.delivery !== delivery && !transitions[command.delivery].includes(delivery)) throw new WorkStoreError("invalid_delivery_transition", [id]);
			const next: WorkCommand = { ...command, delivery, disposition: evidence.disposition ?? command.disposition,
				acceptedAt: delivery === "accepted" ? new Date().toISOString() : command.acceptedAt,
				error: delivery === "accepted" ? null : evidence.error ?? command.error };
			this.db.query("UPDATE work_commands SET delivery = ?, disposition = ?, accepted_at = ?, error = ? WHERE id = ?")
				.run(next.delivery, next.disposition, next.acceptedAt, next.error, id);
			return next;
		}).immediate();
	}

	getWorkUpdate(id: string): WorkUpdate | null {
		const row = this.db.query<Omit<WorkUpdate, "details"> & { details: string }, [string]>(`SELECT ${updateColumns} FROM work_updates WHERE id = ?`).get(id);
		return row ? toWorkUpdate(row) : null;
	}

	/** Every update of a work, for tests only like listWorkCommands; see workReportsSince and workUpdatePage. */
	private listWorkUpdates(workId: string): WorkUpdate[] {
		return this.db.query<Omit<WorkUpdate, "details"> & { details: string }, [string]>(`SELECT ${updateColumns} FROM work_updates WHERE work_id = ? ORDER BY rowid`).all(workId).map(toWorkUpdate);
	}

	workUpdateBySource(workId: string, sourceKey: string): WorkUpdate | null {
		const row = this.db.query<StoredWorkUpdate, [string, string]>(`SELECT ${updateColumns} FROM work_updates WHERE work_id = ? AND source_key = ?`).get(workId, sourceKey);
		return row ? toWorkUpdate(row) : null;
	}

	/** The work's own reports (no observation, no watcher alert) on command `seq` or a later one, oldest first. */
	workReportsSince(workId: string, seq: number): WorkUpdate[] {
		return this.db.query<StoredWorkUpdate, [string, number]>(`SELECT ${updateColumns} FROM work_updates WHERE work_id = ? AND kind != 'observation' AND command_seq >= ?
			AND json_extract(details, '$.source') IS NOT 'watcher' ORDER BY rowid`).all(workId, seq).map(toWorkUpdate);
	}

	/** The work's own reports (no observation, no watcher alert), newest first, at most `limit`. */
	newestWorkReports(workId: string, limit: number): WorkUpdate[] {
		return this.db.query<StoredWorkUpdate, [string, number]>(`SELECT ${updateColumns} FROM work_updates WHERE work_id = ? AND kind != 'observation'
			AND json_extract(details, '$.source') IS NOT 'watcher' ORDER BY rowid DESC LIMIT ?`).all(workId, limit).map(toWorkUpdate);
	}

	/** The work's own newest report. */
	latestWorkReport(workId: string): WorkUpdate | null {
		return this.newestWorkReports(workId, 1)[0] ?? null;
	}

	/** The work's own reports on the last command that asks for one, oldest first. Every work has its start command (createWork). */
	private reportsOnLastAsked(workId: string): WorkUpdate[] {
		return this.workReportsSince(workId, this.lastWorkCommand(workId, ({ payload }) => !asksNoReport(payload))!.seq);
	}

	/** Bug 767: the report of a work that waits: its newest one on the last command that asks for a report, when that says it waits. */
	standingWait(workId: string): WorkUpdate | null {
		const report = this.reportsOnLastAsked(workId).at(-1);
		return report?.kind === "waiting" ? report : null;
	}

	/** What the watcher stored about the work's compactions and model errors, oldest first. */
	workSignals(workId: string): WorkUpdate[] {
		return this.db.query<StoredWorkUpdate, [string]>(`SELECT ${updateColumns} FROM work_updates WHERE work_id = ? AND kind = 'observation'
			AND json_extract(details, '$.source') IN ('compaction-watcher','error-watcher') ORDER BY rowid`).all(workId).map(toWorkUpdate);
	}

	/** One page of updates, oldest first: the `limit` before update `before` (null: the newest), and how many there are. Null when `before` is not one of them. */
	workUpdatePage(workId: string, before: string | null, limit: number, observations: boolean): { updates: WorkUpdate[]; total: number; more: boolean } | null {
		const first = before === null ? null : this.db.query<{ rowid: number; kind: WorkUpdateKind }, [string, string]>("SELECT rowid, kind FROM work_updates WHERE id = ? AND work_id = ?").get(before, workId);
		if (before !== null && (first === null || (!observations && first.kind === "observation"))) return null;
		const [page, count] = observations
			? [`SELECT ${updateColumns} FROM work_updates WHERE work_id = ? AND rowid < ? ORDER BY rowid DESC LIMIT ?`, "SELECT COUNT(*) AS n FROM work_updates WHERE work_id = ?"]
			: [`SELECT ${updateColumns} FROM work_updates INDEXED BY work_updates_reports WHERE work_id = ? AND kind != 'observation' AND rowid < ? ORDER BY rowid DESC LIMIT ?`,
				"SELECT COUNT(*) AS n FROM work_updates INDEXED BY work_updates_reports WHERE work_id = ? AND kind != 'observation'"];
		const rows = this.db.query<StoredWorkUpdate, [string, number, number]>(page).all(workId, first?.rowid ?? Number.MAX_SAFE_INTEGER, limit + 1);
		const total = this.db.query<{ n: number }, [string]>(count).get(workId)!.n;
		return { updates: rows.slice(0, limit).reverse().map(toWorkUpdate), total, more: rows.length > limit };
	}

	/**
	 * Updates main still has to pass on to the user. A status observation (agent_start, streaming_state,
	 * runtime_not_running, ...) is never passed on, so it counts as delivered once recorded: it does not wake main and
	 * does not keep the conversation busy. Reports, failures and questions stay here until main publishes them.
	 */
	unreportedWorkUpdates(ownerConv: string, now = Date.now()): WorkUpdate[] {
		return this.db.query<Omit<WorkUpdate, "details"> & { details: string }, [string]>(`SELECT ${updateColumns} FROM work_updates INDEXED BY work_updates_waiting
			WHERE reported_event_seq IS NULL AND kind != 'observation' AND (SELECT owner_conv FROM work_items WHERE id = work_id) = ? ORDER BY rowid`).all(ownerConv).map(toWorkUpdate)
			.filter((update) => !this.isOmoCheckWork(update.workId) || (omoCheckDaytime(now) && omoCheckActionable(update)));
	}

	/** The caller supplies a cursor only while consuming entries in session order, never from live HTTP. */
	recordWorkUpdate(workId: string, report: WorkReport, cursor?: string): WorkUpdate {
		const result = this.db.transaction(() => {
			let work = this.getWork(workId);
			if (!work) throw new WorkStoreError("work_not_found", [workId]);
			const row = this.db.query<Omit<WorkUpdate, "details"> & { details: string }, [string, string]>(`SELECT ${updateColumns} FROM work_updates WHERE work_id = ? AND source_key = ?`).get(workId, report.sourceKey);
			if (row) {
				const existing = toWorkUpdate(row);
				if (existing.kind !== report.kind || existing.commandSeq !== report.commandSeq || existing.summary !== report.summary || !isDeepStrictEqual(existing.details, report.details)) {
					throw new WorkStoreError("report_conflict", [existing.id]);
				}
				if (cursor !== undefined) this.db.query("UPDATE work_items SET omo_cursor = ? WHERE id = ?").run(cursor, workId);
				return existing;
			}
			const command = report.commandSeq === null ? null : this.workCommandAt(workId, report.commandSeq);
			// A gateway notice (status request, merge notice) does not make this report stale. Any later main or user command still does.
			const current = command !== null && this.workCommandsAfter(workId, command.seq).every((c) => workNotice(c.payload));
			if ((!command && report.commandSeq !== null) || (!command && report.kind !== "observation")) {
				throw new WorkStoreError("invalid_report_command", [workId]);
			}
			// Structured reports prove receipt of this envelope; an ordinary observation does not.
			if (command && report.kind !== "observation" && (command.delivery === "pending" || command.delivery === "sending" || command.delivery === "unknown")) {
				this.setWorkCommandDelivery(command.id, "accepted", { disposition: "work_report" });
			}
			// Bug 127: a question report on a recheck command must carry its replacement as an object; anything else would be
			// accepted without replacing and leave the old question recheck-only.
			const replacing = object(report.details) && typeof report.details.replaces_decision_id === "string";
			if (command && report.kind === "question" && !replacing && object(command.payload) &&
				(command.payload.decision_operation === "recheck" || command.payload.decision_operation === "request_permission")) {
				throw new WorkStoreError("invalid_replacement_details", [workId]);
			}
			// Bug 401: closing a consumed dialog card is not a question, so any report kind may carry it.
			// Bug 845: nor is closing a question that is no longer needed, whatever kind the report has.
			const unneeded = replacing && (report.details as Record<string, unknown>).no_longer_needed !== undefined;
			if (command && replacing && (report.kind === "question" || unneeded || (report.details as Record<string, unknown>).answer_consumed !== undefined)) {
				try {
					this.replaceDecisionFromReport({
						scope: `work:${workId}`, sourceSessionPath: work.sessionPath,
						reportId: report.sourceKey, commandId: command.id, details: report.details,
					});
				} catch (error) {
					if (!(error instanceof DecisionStoreError)) throw error;
					// Bug 591: the work still gets the refusal, and the card it rechecked says so instead of waiting for a result.
					this.noteReplacementRejected(command.id, report, error);
					return error;
				}
			}
			// A report can prove the answer command's receipt even if its prompt ACK was lost.
			// Reconcile before inspecting required decisions, inside this same transaction.
			this.reconcileWorkDecisionReceipts(workId);
			// Bug 845: the cards that changed above can have ended the wait for input; the row read before them would write it back.
			work = this.getWork(workId)!;
			const accepted = command && this.getWorkCommand(command.id)?.delivery === "accepted";
			let status = work.status;
			// Bug 845: a report that only closes a question asks nothing: the work goes on, or waits for the answer of another required one.
			const goesOn: WorkStatus = unneeded && this.requiredWorkDecisionIds(workId).length > 0 ? "waiting_input" : "running";
			const states: Record<WorkUpdateKind, WorkStatus | null> = {
				progress: goesOn, waiting: "waiting", question: unneeded ? goesOn : "waiting_input", completed: "completed", failed: "failed", cancelled: "cancelled", observation: null,
			};
			// Bug 767: a finished instruction answers no question, so the work still waits for the answer of a required one.
			const nextStatus = instructionDone(report) && this.requiredWorkDecisionIds(workId).length > 0 ? "waiting_input" : states[report.kind];
			// Agent isolation todo 18: a success reported on a cancel command arrives after that cancel; it never turns a cancelled work
			// back into a completed one.
			const lateSuccess = work.status === "cancelled" && nextStatus === "completed" && command?.kind === "cancel";
			if (accepted && current && nextStatus !== null && !lateSuccess) {
				const lastTerminal = this.db.query<{ seq: number | null }, [string]>("SELECT MAX(command_seq) AS seq FROM work_updates WHERE work_id = ? AND kind IN ('completed','failed','cancelled')").get(workId)?.seq ?? 0;
				if (!terminalWork(work.status) || (terminalWork(nextStatus) && command.seq > lastTerminal)) status = nextStatus;
			}
			// Only an inbox decision can be answered. A question report with none would wait forever (bug 24):
			// refuse it, rolling back this transaction, so the worker sees why and asks with ask_user_question.
			if (report.kind === "question" && accepted && current && status === "waiting_input" && this.unresolvedWorkDecisions(workId) === 0) {
				throw new WorkStoreError("question_without_decision", [workId]);
			}
			if (status === "completed" && status !== work.status) {
				const required = this.requiredWorkDecisionIds(workId);
				if (required.length > 0) {
					this.db.query("UPDATE work_items SET status = 'waiting_input', status_reason = 'required_decisions_pending', updated_at = ? WHERE id = ?")
						.run(new Date().toISOString(), workId);
					// Commit the positive receipt and waiting_input, but not completion or its cursor.
					// Throw only after the transaction commits, as for unresolved commands below.
					return new WorkStoreError("required_decisions_pending", required);
				}
			}
			if (accepted && report.kind === "completed" && current) {
				const unresolved = this.unsettledWorkCommands(workId);
				if (unresolved.length > 0) return new WorkStoreError("unresolved_work_commands", unresolved.map((c) => c.id));
			}
			const update: WorkUpdate = { ...report, id: crypto.randomUUID(), workId, receivedAt: new Date().toISOString(), notifiedSessionPath: null, reportedEventSeq: null };
			if (status !== work.status && terminalWork(status)) this.closeWorkDecisions(workId, status, update.receivedAt);
			this.db.query("INSERT INTO work_updates (id, work_id, source_key, kind, command_seq, summary, details, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
				.run(update.id, workId, report.sourceKey, report.kind, report.commandSeq, report.summary, JSON.stringify(report.details), update.receivedAt);
			// Work 5417268e: the time of an ended work is the time it ended, not the time it answered a message.
			const answers = terminalWork(work.status) && status === work.status && answersOnly(this.latestWorkCommand(workId)?.payload);
			this.db.query("UPDATE work_items SET status = ?, status_reason = ?, omo_cursor = ?, updated_at = ? WHERE id = ?")
				.run(status, status !== work.status ? report.summary : work.statusReason, cursor ?? work.omoCursor, answers ? work.updatedAt : update.receivedAt, workId);
			return update;
		}).immediate();
		if (result instanceof WorkStoreError || result instanceof DecisionStoreError) throw result;
		return result;
	}

	/**
	 * Closes the questions a work leaves open when it ends. Completed has passed the required guard: only optional and expired-unanswered
	 * leftovers (also those held for review, bug 846) can close. Failure/cancellation closes all leftovers. Observed unknown never closes any.
	 */
	private closeWorkDecisions(workId: string, status: WorkStatus, at: string): void {
		this.db.query(`UPDATE decisions SET status = 'closed', binding_state = 'closed', reason = ?, revision = revision + 1, updated_at = ?
			WHERE work_id = ? AND ${unresolvedDecisions} AND (? <> 'completed' OR required = 0 OR ${expiredUnansweredQuestion})`)
			.run(`work_${status}`, at, workId, status);
	}

	/**
	 * Bug 591: inside recordWorkUpdate. Only the card this work's recheck command (its own command id) asked about, while that is the
	 * card's latest operation. Bug 849: also after the 30 s the card shows as submitted, since a work often takes longer to answer.
	 */
	private noteReplacementRejected(commandId: string, report: WorkReport, error: DecisionStoreError): void {
		const details = report.details as Record<string, unknown>;
		const old = this.getDecision(String(details.replaces_decision_id));
		const operation = old ? this.latestDecisionOperation(old.id) : null;
		if (!old || !["submitted", "needs_review"].includes(old.status) || old.reason === REPLACEMENT_REJECTED || operation?.data.commandId !== commandId ||
			!["recheck", "request_permission"].includes(operation.data.request.mode)) return;
		this.transitionDecision(old.id, old.revision, { status: "needs_review", reason: REPLACEMENT_REJECTED });
		this.appendEvent(old.ownerConv, "decision.replacement_rejected", { scope: old.scope, reportId: report.sourceKey, oldId: old.id, code: error.code });
	}

	/** The event seq of the latest report of this work that main published to the user, 0 without one; status observations are not reports. */
	publishedReportSeq(workId: string): number {
		return this.db.query<{ seq: number | null }, [string]>("SELECT MAX(reported_event_seq) AS seq FROM work_updates WHERE work_id = ? AND reported_event_seq IS NOT NULL AND kind != 'observation'").get(workId)?.seq ?? 0;
	}

	markWorkUpdateNotified(id: string, sessionPath: string): boolean {
		return this.db.query("UPDATE work_updates SET notified_session_path = ? WHERE id = ?").run(sessionPath, id).changes > 0;
	}

	/** All reported: return prior events. Mixed reported/unreported: require a rewritten message. */
	publishWorkUpdates(ownerConv: string, updateIds: readonly string[], text: string): StoredEvent[] {
		return this.db.transaction(() => {
			if (!updateIds.length) throw new WorkStoreError("invalid_publish");
			const updates = [...new Set(updateIds)].map((id) => {
				const update = this.getWorkUpdate(id);
				if (!update || this.getWork(update.workId)?.ownerConv !== ownerConv) throw new WorkStoreError("invalid_publish", [id]);
				return update;
			});
			const unreported = updates.filter((u) => u.reportedEventSeq === null);
			if (unreported.some((update) => this.isOmoCheckWork(update.workId)
				&& (!omoCheckDaytime(Date.now()) || !omoCheckActionable(update)))) {
				throw new WorkStoreError("invalid_publish", unreported.map((update) => update.id));
			}
			if (unreported.length === 0) {
				return [...new Set(updates.map((u) => u.reportedEventSeq))].map((seq) => {
					const event = this.db.query<Omit<StoredEvent, "data"> & { data: string }, [number | null]>("SELECT * FROM events WHERE seq = ?").get(seq);
					if (!event) throw new WorkStoreError("invalid_publish");
					return { ...event, data: JSON.parse(event.data) };
				});
			}
			if (unreported.length !== updates.length) throw new WorkStoreError("publish_conflict", unreported.map((u) => u.id));
			const event = this.appendEvent(ownerConv, "message.final", { text, work_update_ids: updates.map((update) => update.id) });
			// Publishing is a distinct complete chat reply, not a replay of the worker's native message.
			// Admit it in this transaction so a restart between commit and fan-out cannot lose it.
			if (this.getSetting("notifications.mode") === "all-replies" && text.trim()) {
				this.recordReplyNotification("gateway:work-publication", String(event.seq), {
					id: crypto.randomUUID(), conv: ownerConv,
					title: this.getConversation(ownerConv)?.title ?? "Reply", text,
				});
			}
			for (const update of updates) this.db.query("UPDATE work_updates SET reported_event_seq = ? WHERE id = ?").run(event.seq, update.id);
			return [event];
		}).immediate();
	}

	/** 294 permission ledger on this connection (src/agent/tool-permissions.ts). */
	readonly toolPermissions: AgentToolPermissionStore;

	/** 294 D4: the Aside tab picker's card rebind and bound-call reads on this connection (no second connection). */

	/** Records the tool request and its gateway-owned inbox card (purpose agent_tool_grant) in one transaction. */
	createAgentToolRequest(input: AgentToolRequestInput): AgentToolRequestRecord {
		return this.db.transaction(() => {
			const existing = this.toolPermissions.existingRequest(input);
			if (existing) return existing;
			const proposal = this.toolPermissions.proposal(input);
			const decision = this.createDecision({
				ownerConv: input.convId, scope: `conv:${input.convId}`, sourceSessionPath: null,
				sourceRequestId: `agent-tool:${proposal.requestId}`, method: "confirm", permission: false, required: true,
				payload: proposal.payload, bindingState: "closed",
			});
			return this.toolPermissions.insertRequest(input, proposal, decision.id);
		}).immediate();
	}

	/**
	 * Q-07: the 294 grant card of a call made inside a collaboration execution. The signed activation must be the
	 * conversation's current binding and the named request the one it executes. Its original input is that execution's
	 * input (a target the owner never messaged has no owner message to name); the card is linked to that execution in
	 * the same transaction, so the request and every request below it wait for the owner while independent ones run.
	 */
	createCollaborationToolRequest(input: Omit<AgentToolRequestInput, "originInputSeq">): AgentToolRequestRecord {
		return this.db.transaction(() => {
			const binding = this.agentBinding(input.convId);
			const activation = binding?.activationId ? this.getAgentActivation(binding.activationId) : null;
			if (!activation || activation.id !== input.activationId || this.agentExecutionRequest(activation)?.id !== input.collaborationRequestId) {
				throw new AgentToolPermissionError("tool_request_invalid");
			}
			const request = this.createAgentToolRequest({ ...input, originInputSeq: activation.inputSeq });
			if (!this.db.query("SELECT 1 FROM agent_question_links WHERE decision_id=?").get(request.decisionId)) this.linkAgentDecision(request.decisionId, activation.id);
			return request;
		}).immediate();
	}

	/** Q-07: the owner's stored outcome of a collaboration 294 card (null for any other decision or before the answer). */
	collaborationPermissionOutcome(decisionId: string): CollaborationPermissionOutcome | null {
		return permissionOutcome(this.db, decisionId);
	}

	/** Q-07: the answered collaboration 294 cards an execution asked, oldest first. */
	collaborationPermissionDecisions(activationId: string): string[] {
		return this.db.query<{ decision_id: string }, [string]>(`SELECT l.decision_id FROM agent_question_links l JOIN agent_tool_outcomes o ON o.decision_id=l.decision_id
			WHERE l.activation_id=? AND json_extract(o.data,'$.collaborationRequestId') IS NOT NULL ORDER BY l.rowid`).all(activationId).map(row => row.decision_id);
	}

	/**
	 * 294 C5: an execution whose outcome cannot be proven (started without a stored result, a lost execute answer, an engine
	 * that reported unknown) is marked outcome_unknown and shown once on the existing needs_review surface with the original
	 * operation and its state. Nothing is re-run; the owner decides what to do next. The same execution keeps one card.
	 */
	reviewAgentToolOutcome(invocationId: string, reason: string): Decision | null {
		return this.db.transaction(() => {
			const target = this.toolPermissions.deliveryTarget(invocationId);
			if (!target) return null;
			this.toolPermissions.markOutcomeUnknown(invocationId);
			const source = { scope: `conv:${target.convId}`, sourceSessionPath: null, sourceRequestId: `agent-tool-outcome:${invocationId}` };
			const existing = this.getDecisionBySource(source);
			if (existing) return existing;
			const request = this.db.query<{ tool_key_json: string; operation: string }, [string]>(
				"SELECT r.tool_key_json, r.operation FROM agent_tool_invocations i JOIN agent_tool_requests r ON r.id = i.request_id WHERE i.id = ?").get(invocationId)!;
			const toolKey = JSON.parse(request.tool_key_json) as { originalName?: unknown };
			const tool = typeof toolKey.originalName === "string" ? OWNER_GRANT_TOOLS.find((row) => row.name === toolKey.originalName)?.label ?? toolKey.originalName : "tool";
			return this.createDecision({
				ownerConv: target.convId, ...source, method: "confirm", permission: false, required: true, bindingState: "unknown",
				payload: {
					kind: "agent_tool_outcome_unknown", title: `Tool result unknown: ${tool} ${request.operation}`,
					message: "The tool may have run, but its result was not recorded. It will not run again by itself. Check the target before asking again.",
					agentId: target.agentId, invocationId, operationId: target.operationId, toolKey, operation: request.operation,
					state: "outcome_unknown", reason,
				},
			});
		}).immediate();
	}

	/**
	 * 294 item 11: the migration card of a legacy agent (purpose agent_tool_migration) in one transaction. The open card is
	 * returned again (one card per agent and lifecycle); a managed agent gets none. Creating it grants nothing.
	 */
	createAgentToolMigration(agentId: string, convId: string, items: readonly LegacyScopeItem[]): AgentToolMigrationCard | null {
		return this.db.transaction(() => {
			const current = this.toolPermissions.currentMigration(agentId);
			if (current && current.state !== "applied") return current;
			if (this.toolPermissions.mode(agentId) === "managed") return null;
			const proposal = this.toolPermissions.migrationProposal(agentId, items);
			const decision = this.createDecision({
				ownerConv: convId, scope: `conv:${convId}`, sourceSessionPath: null,
				sourceRequestId: `agent-tool-migration:${agentId}:${crypto.randomUUID()}`, method: "confirm", permission: false, required: true,
				payload: proposal.payload, bindingState: "closed",
			});
			return this.toolPermissions.insertMigration(agentId, convId, items, proposal, decision.id);
		}).immediate();
	}

	/** 294 grant scope edit: a narrowing applies at once; a widening opens its agent_tool_grant inbox card. One transaction. */
	editAgentToolGrant(agentId: string, grantId: string, input: GrantEditInput, principal: OwnerPrincipal): GrantEditResult {
		return this.db.transaction(() => this.toolPermissions.editGrant(agentId, grantId, input, principal, (ownerConv, sourceRequestId, payload) => this.createDecision({
			ownerConv, scope: `conv:${ownerConv}`, sourceSessionPath: null, sourceRequestId, method: "confirm", permission: false, required: true,
			payload, bindingState: "closed",
		}).id)).immediate();
	}

	/**
	 * The owner answer to a tool purpose decision: answer, grant, policy revision and execution intent commit together.
	 * The same submission with the same body returns the stored result; another body is submission_conflict.
	 */
	answerAgentToolDecision(id: string, request: AgentToolGrantAnswer, principal: OwnerPrincipal): { decision: Decision; fresh: boolean; result: AnswerResult | null } {
		return this.db.transaction(() => {
			const decision = this.getDecision(id);
			if (!decision) throw new DecisionStoreError("decision_not_found");
			if (!this.toolPermissions.isToolPurpose(id)) throw new DecisionStoreError("invalid_decision_answer", decision);
			const previous = this.decisionOperation(request.submissionId);
			if (previous) {
				if (previous.data.decisionId !== id || !isDeepStrictEqual(previous.data.request, request)) throw new DecisionStoreError("submission_conflict", decision);
				return { decision, fresh: false, result: null };
			}
			if (decision.revision !== request.expectedRevision || decision.status !== "pending" || decision.submissionId !== null) {
				throw new DecisionStoreError("decision_conflict", decision);
			}
			const result = this.toolPermissions.answerToolDecision(id, decision.revision + 1, request, principal);
			this.db.query(`UPDATE decisions SET status = 'closed', reason = ?, revision = revision + 1, submission_id = ?, submission_revision = ?,
				submission_mode = 'answer', answer = ?, updated_at = ? WHERE id = ?`)
				.run(`tool_grant_${result.outcome}`, request.submissionId, request.expectedRevision, JSON.stringify(request.response), new Date().toISOString(), id);
			this.appendEvent(decision.ownerConv, "decision.operation", { decisionId: id, request, targetScope: decision.scope, commandId: null, mainInputSeq: null });
			return { decision: this.getDecision(id)!, fresh: true, result };
		}).immediate();
	}

	/**
	 * Improvement 477 todo 8: main's schedule proposal and its confirm card commit together. The card is told apart by this
	 * table, not by decision_purposes (the tool permission table keeps its own CHECK). A replayed tool call gets the same card.
	 * The card is live: the gateway itself waits for the owner's answer and applies it here, so it takes an answer now. A
	 * closed binding would be stamped report_only, which the web and the app read as a question its owner asked again.
	 */
	createScheduledRunProposal(input: { readonly ownerConv: string; readonly sourceRequestId: string; readonly proposal: ScheduleProposal; readonly digest: string; readonly payload: Record<string, unknown> }): Decision {
		return this.db.transaction(() => {
			const decision = this.createDecision({ ownerConv: input.ownerConv, scope: `conv:${input.ownerConv}`, sourceSessionPath: null,
				sourceRequestId: input.sourceRequestId, method: "confirm", permission: false, required: false, payload: input.payload, bindingState: "live" });
			this.db.query(`INSERT OR IGNORE INTO scheduled_run_proposals (decision_id, payload, digest, state, reason, schedule_id, answered_by, created_at, updated_at)
				VALUES (?, ?, ?, 'open', NULL, ?, NULL, ?, ?)`).run(decision.id, JSON.stringify(input.proposal), input.digest, input.proposal.scheduleId, decision.createdAt, decision.createdAt);
			return decision;
		}).immediate();
	}

	isScheduledRunProposal(decisionId: string): boolean {
		return this.db.query("SELECT 1 FROM scheduled_run_proposals WHERE decision_id = ?").get(decisionId) !== null;
	}

	scheduledRunProposal(decisionId: string): StoredProposal | null {
		const row = this.db.query<ProposalRow, [string]>(`SELECT ${proposalColumns()} FROM scheduled_run_proposals WHERE decision_id = ?`).get(decisionId);
		return row ? toStoredProposal(row) : null;
	}

	/** The proposals main can still act on: open ones whose card is still waiting, and conflicts. */
	listedScheduledRunProposals(): StoredProposal[] {
		return this.db.query<ProposalRow, []>(`SELECT ${proposalColumns("p")} FROM scheduled_run_proposals p JOIN decisions d ON d.id = p.decision_id
			WHERE p.state IN ('open','conflict') AND (p.state = 'conflict' OR d.status = 'pending') ORDER BY p.created_at, p.decision_id`).all().map(toStoredProposal);
	}

	/**
	 * The owner's answer to a schedule proposal card: the card closes, the proposal settles and (on approval) the schedule
	 * changes in one transaction, at most once. The approval applies only the stored proposal whose digest the card carries,
	 * and rechecks what may have changed since: the schedule's revision and a `once` time that has passed are a conflict.
	 */
	answerScheduledRunProposal(id: string, answer: { readonly expectedRevision: number; readonly submissionId: string; readonly confirmed: boolean }, principal: OwnerPrincipal, now: number): { decision: Decision; fresh: boolean; changed: boolean } {
		const request: DecisionAnswerRequest = { expectedRevision: answer.expectedRevision, submissionId: answer.submissionId, mode: "answer", response: { confirmed: answer.confirmed } };
		return this.db.transaction(() => {
			const decision = this.getDecision(id);
			if (!decision) throw new DecisionStoreError("decision_not_found");
			const row = this.db.query<ProposalRow, [string]>(`SELECT ${proposalColumns()} FROM scheduled_run_proposals WHERE decision_id = ?`).get(id);
			if (!row) throw new DecisionStoreError("invalid_decision_answer", decision);
			const previous = this.decisionOperation(request.submissionId);
			if (previous) {
				if (previous.data.decisionId !== id || !isDeepStrictEqual(previous.data.request, request)) throw new DecisionStoreError("submission_conflict", decision);
				return { decision, fresh: false, changed: false };
			}
			if (decision.revision !== request.expectedRevision || decision.status !== "pending" || decision.submissionId !== null || row.state !== "open") {
				throw new DecisionStoreError("decision_conflict", decision);
			}
			const stored = toStoredProposal(row);
			const cardDigest = object(decision.payload) ? decision.payload.proposalDigest : undefined;
			const intact = cardDigest === row.digest && createHash("sha256").update(row.payload).digest("hex") === row.digest;
			const outcome = !answer.confirmed ? { state: "rejected" as const, reason: null, scheduleId: stored.scheduleId }
				: intact ? this.applyScheduledRunProposal(stored.proposal, now) : { state: "conflict" as const, reason: "digest_mismatch", scheduleId: stored.scheduleId };
			const at = new Date(now).toISOString();
			this.db.query("UPDATE scheduled_run_proposals SET state = ?, reason = ?, schedule_id = ?, answered_by = ?, updated_at = ? WHERE decision_id = ?")
				.run(outcome.state, outcome.reason, outcome.scheduleId, principal.client, at, id);
			this.db.query(`UPDATE decisions SET status = 'closed', reason = ?, revision = revision + 1, submission_id = ?, submission_revision = ?,
				submission_mode = 'answer', answer = ?, updated_at = ? WHERE id = ?`)
				.run(`schedule_proposal_${outcome.state}`, request.submissionId, request.expectedRevision, JSON.stringify({ confirmed: answer.confirmed }), at, id);
			this.appendEvent(decision.ownerConv, "decision.operation", { decisionId: id, request, targetScope: decision.scope, commandId: null, mainInputSeq: null });
			return { decision: this.getDecision(id)!, fresh: true, changed: outcome.state === "applied" };
		}).immediate();
	}

	private applyScheduledRunProposal(proposal: ScheduleProposal, now: number): { state: "applied" | "conflict"; reason: string | null; scheduleId: string | null } {
		const at = new Date(now).toISOString();
		const conflict = (reason: string) => ({ state: "conflict" as const, reason, scheduleId: proposal.scheduleId });
		const passed = (rule: ScheduledRun["rule"]) => !validateRule(rule, now, proposal.timeZone).ok;
		if (proposal.action === "create") {
			if (passed(proposal.fields.rule)) return conflict("once_in_past");
			try {
				return { state: "applied", reason: null, scheduleId: this.createScheduledRun({ ...proposal.fields, createdBy: "main" }, at).id };
			} catch (error) {
				if (error instanceof ScheduledRunStoreError) return conflict(error.code);
				throw error;
			}
		}
		const run = this.getScheduledRun(proposal.scheduleId);
		if (!run) return conflict("schedule_not_found");
		if (run.revision !== proposal.expectedRevision) return conflict("revision_conflict");
		switch (proposal.action) {
			case "update":
				if (passed(proposal.fields.rule)) return conflict("once_in_past");
				this.updateScheduledRun(run.id, run.revision, proposal.fields, at);
				break;
			case "enable":
				if (passed(run.rule)) return conflict("once_in_past");
				this.updateScheduledRun(run.id, run.revision, { enabled: true }, at);
				break;
			case "disable":
				this.updateScheduledRun(run.id, run.revision, { enabled: false }, at);
				break;
			case "delete":
				this.deleteScheduledRun(run.id);
				break;
		}
		return { state: "applied", reason: null, scheduleId: run.id };
	}

	getDecision(id: string): Decision | null {
		const row = this.db.query<DecisionRow, [string]>(`SELECT ${decisionColumns} FROM decisions WHERE id = ?`).get(id);
		return row ? toDecision(row) : null;
	}

	getDecisionBySource(source: Pick<Decision, "scope" | "sourceSessionPath" | "sourceRequestId">): Decision | null {
		const row = this.db.query<DecisionRow, [string, string | null, string]>(`SELECT ${decisionColumns} FROM decisions WHERE scope = ? AND source_session_path IS ? AND source_request_id = ?`)
			.get(source.scope, source.sourceSessionPath, source.sourceRequestId);
		return row ? toDecision(row) : null;
	}

	getDecisionByAlias(scope: string, actionId: string): Decision | null {
		const row = this.db.query<DecisionRow, [string, string]>(`SELECT ${decisionColumns} FROM decisions WHERE scope = ? AND legacy_action_id = ?`).get(scope, actionId);
		return row ? toDecision(row) : null;
	}

	/** The decisions that still wait for an answer or its receipt, oldest first. */
	openDecisions(scope?: string): Decision[] {
		return this.db.query<DecisionRow, [string | null]>(`SELECT ${decisionColumns} FROM decisions WHERE ${unresolvedDecisions} AND (?1 IS NULL OR scope = ?1) ORDER BY created_at, id`)
			.all(scope ?? null).map(toDecision);
	}

	/**
	 * Bug 975: the cards that wait for the user's answer, whatever their kind, oldest first: not answered, nothing to look into first,
	 * and their asker still waits (an expired one went on without the answer).
	 */
	awaitingDecisions(): Decision[] {
		// Without the hint SQLite takes the index of submission_id and reads every card that never got an answer.
		return this.db.query<DecisionRow, []>(`SELECT ${decisionColumns} FROM decisions INDEXED BY decisions_inbox WHERE ${unresolvedDecisions}
			AND status = 'pending' AND submission_id IS NULL AND binding_state <> 'expired' ORDER BY created_at, id`).all().map(toDecision);
	}

	/** The open decisions and the ones changed at `at` or later, oldest first. */
	openAndChangedDecisions(at: string): Decision[] {
		return this.db.query<DecisionRow, [string]>(`SELECT ${decisionColumns} FROM decisions WHERE ${unresolvedDecisions}
			UNION SELECT ${decisionColumns} FROM decisions WHERE updated_at >= ? ORDER BY createdAt, id`).all(at).map(toDecision);
	}

	/** When a decision last changed. */
	decisionsChangedAt(): string | null {
		return this.db.query<{ at: string | null }, []>("SELECT MAX(updated_at) AS at FROM decisions").get()?.at ?? null;
	}

	/** The decisions a chat card's action id names. */
	decisionsForAction(actionId: string): Decision[] {
		return this.db.query<DecisionRow, [string]>(`SELECT ${decisionColumns} FROM decisions WHERE legacy_action_id = ?1
			UNION SELECT ${decisionColumns} FROM decisions WHERE scope || '::' || source_request_id = ?1`).all(actionId).map(toDecision);
	}

	/** The open decisions of a scope and its newest `limit` that are no permission. */
	questionDecisions(scope: string, limit: number): Decision[] {
		return this.db.query<DecisionRow, [string, number]>(`SELECT ${decisionColumns} FROM decisions INDEXED BY decisions_inbox WHERE ${unresolvedDecisions} AND scope = ?1
			UNION SELECT * FROM (SELECT ${decisionColumns} FROM decisions INDEXED BY decisions_questions WHERE scope = ?1 AND permission = 0 ORDER BY created_at DESC, id DESC LIMIT ?2)
			ORDER BY createdAt, id`).all(scope, limit).map(toDecision);
	}

	/** The newest `limit` settled decisions of a scope, created at `since` or later, that a replacement report may name, oldest first. */
	replacementCandidates(scope: string, since: string, limit: number): Decision[] {
		return this.db.query<DecisionRow, [string, string, number]>(`SELECT ${decisionColumns} FROM decisions WHERE scope = ? AND created_at >= ? AND NOT ${unresolvedDecisions}
			AND superseded_by IS NULL AND source_request_id NOT LIKE 'legacy:%' ORDER BY created_at DESC, id DESC LIMIT ?`).all(scope, since, limit).reverse().map(toDecision);
	}

	/** Every decision, for tests only like listWorkCommands; see openDecisions. */
	private allDecisions(scope?: string): Decision[] {
		return this.db.query<DecisionRow, [string | null, string | null]>(
			`SELECT ${decisionColumns} FROM decisions WHERE (? IS NULL OR scope = ?) ORDER BY created_at, id`,
		).all(scope ?? null, scope ?? null).map(toDecision);
	}

	/** Bug 597: the gateway's cards about broken work [workId] in its owner's conversation, oldest first (src/work-broken-card.ts). */
	workBrokenCards(conv: string, workId: string): Decision[] {
		const prefix = `${WORK_BROKEN_SOURCE}${workId}:`;
		return this.db.query<DecisionRow, [string, number, string]>(
			`SELECT ${decisionColumns} FROM decisions WHERE scope = ? AND work_id IS NULL AND source_session_path IS NULL AND substr(source_request_id, 1, ?) = ?`,
		).all(`conv:${conv}`, prefix.length, prefix)
			.map(toDecision).filter((decision) => brokenCardRef(decision)?.workId === workId)
			.sort((a, b) => brokenCardRef(a)!.commandSeq - brokenCardRef(b)!.commandSeq || brokenCardRef(a)!.number - brokenCardRef(b)!.number);
	}

	/** Bug 597: opens the next broken-work card for [commandSeq] of [work]; the caller decides that a new one is due. */
	createWorkBrokenCard(work: Pick<WorkItem, "id" | "ownerConv">, commandSeq: number, payload: Record<string, unknown>): Decision {
		return this.db.transaction(() => {
			const number = this.workBrokenCards(work.ownerConv, work.id).filter((card) => brokenCardRef(card)!.commandSeq === commandSeq).length + 1;
			return this.createDecision({
				ownerConv: work.ownerConv, scope: `conv:${work.ownerConv}`, sourceSessionPath: null,
				sourceRequestId: brokenCardSource(work.id, commandSeq, number), method: "question", permission: false, required: true,
				payload, bindingState: "closed",
			});
		}).immediate();
	}

	decisionOperation(submissionId: string): DecisionOperationEvent | null {
		const row = this.db.query<Omit<StoredEvent, "data"> & { data: string }, [string]>(
			"SELECT * FROM events WHERE type = 'decision.operation' AND json_extract(data, '$.request.submissionId') = ?",
		).get(submissionId);
		return row ? { ...row, data: JSON.parse(row.data) as DecisionOperation } : null;
	}

	/** Bug 794: when this decision's answer or recheck last went out. A question asked again gets its stored answer without a new operation. */
	lastDecisionSend(id: string): Pick<StoredEvent, "seq" | "ts"> | null {
		return this.db.query<Pick<StoredEvent, "seq" | "ts">, [string]>(
			"SELECT seq, ts FROM events WHERE type IN ('decision.operation','decision.rebound') AND json_extract(data, '$.decisionId') = ? ORDER BY seq DESC LIMIT 1",
		).get(id);
	}

	latestDecisionOperation(id: string): DecisionOperationEvent | null {
		const row = this.db.query<Omit<StoredEvent, "data"> & { data: string }, [string]>(
			"SELECT * FROM events WHERE type = 'decision.operation' AND json_extract(data, '$.decisionId') = ? ORDER BY seq DESC LIMIT 1",
		).get(id);
		return row ? { ...row, data: JSON.parse(row.data) as DecisionOperation } : null;
	}

	/**
	 * Only ordinary instructions change work-question context. An answer or recheck
	 * for sibling A cannot invalidate sibling B's options.
	 */
	decisionContextReason(decision: Decision): string | null {
		if (securityDecision(decision)) return null;
		// Bug 597: the gateway's broken-work card answers to the conversation's current main, whatever its session; it ends with its work.
		const broken = brokenCardRef(decision);
		if (broken) {
			const work = this.getWork(broken.workId);
			return !work ? "owner_unknown" : terminalWork(work.status) ? `work_${work.status}` : null;
		}
		if (decision.workId !== null) {
			const work = this.getWork(decision.workId);
			if (!work) return "owner_unknown";
			if (terminalWork(work.status)) return `work_${work.status}`;
			if (decision.sourceSessionPath !== work.sessionPath || decision.sourceCommandSeq === null) return "owner_unknown";
			if (blockedQuestion(decision) || releasedWorkQuestion(decision) || gitGuardCard(decision)) return null;
			// Bug 508: only a main or user instruction changes the card's context; a gateway notice does not.
			const newer = this.workCommandsAfter(work.id, decision.sourceCommandSeq).some((command) =>
				command.kind === "instruct" && !workNotice(command.payload) &&
				(!object(command.payload) || !Object.hasOwn(command.payload, "decision_operation")));
			return newer ? "context_changed" : null;
		}
		const current = this.getConversation(decision.ownerConv)?.threadId;
		if (!decision.sourceSessionPath || (decision.sourceSessionPath !== current && !releasedMainCard(decision))) return "owner_unknown";
		// Bug 93: an answer to a main question reaches main after any chat sent since (the native wait, or a follow-up
		// command carrying the question), and main judges it there; a chat line alone never discards the chosen answer.
		if (gitGuardCard(decision) || (decision.method === "question" && !decision.permission)) return null;
		const sourceEventSeq = object(decision.payload) ? decision.payload.sourceEventSeq : undefined;
		if (typeof sourceEventSeq === "number" && this.db.query(`SELECT 1 FROM events WHERE conv = ? AND type = 'message.user' AND seq > ?
			AND json_type(data, '$.decision_operation') IS NULL ORDER BY seq LIMIT 1`).get(decision.ownerConv, sourceEventSeq) !== null) {
			return "context_changed";
		}
		return null;
	}

	/**
	 * One transaction owns submission dedupe, revision CAS, route choice and the
	 * entire durable follow-up. No caller may dispatch until this returns fresh.
	 */
	claimDecision(id: string, request: DecisionAnswerRequest, liveBinding?: DecisionSubmission["liveBinding"]): DecisionClaim {
		const result = this.db.transaction((): DecisionClaim | DecisionStoreError => {
			let decision = this.getDecision(id);
			if (!decision) throw new DecisionStoreError("decision_not_found");
			if (collaborationStageDecision(decision)) throw new CollaborationStoreError("collaboration_stage_endpoint_required", 403);
			if (securityDecision(decision)) throw new DecisionStoreError("security_endpoint_required");
			if (!Number.isSafeInteger(request.expectedRevision) || request.expectedRevision < 1 ||
				!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(request.submissionId)) {
				throw new DecisionStoreError("invalid_decision_answer", decision);
			}
			const previous = this.decisionOperation(request.submissionId);
			if (previous) {
				if (previous.data.decisionId !== id || !isDeepStrictEqual(previous.data.request, request)) {
					throw new DecisionStoreError("submission_conflict", decision);
				}
				return { decision, operation: previous, fresh: false };
			}
			const answerOwner = this.db.query<{ id: string }, [string]>(
				"SELECT id FROM decisions WHERE submission_id = ?",
			).get(request.submissionId);
			if (answerOwner) {
				if (answerOwner.id !== id || (request.mode !== "answer" && request.mode !== "resume")) {
					throw new DecisionStoreError("submission_conflict", decision);
				}
				// A pre-service submission is never replayed to manufacture a missing receipt.
				decision = this.submitDecision(id, { ...request, liveBinding });
				return { decision, operation: null, fresh: false };
			}
			if (this.toolPermissions.isToolPurpose(id)) throw new DecisionStoreError("tool_grant_response_required", decision);
			const held = heldGuard(decision);
			// Bug 597, improvement 822: nothing can replace a card the gateway keeps itself, so it takes only the operator's answer (by resume).
			if ((brokenCardRef(decision) || held) && request.mode !== "resume") throw new DecisionStoreError("invalid_decision_answer", decision);
			if (decision.revision !== request.expectedRevision || decision.status === "closed" || decision.status === "delivered") {
				throw new DecisionStoreError("decision_conflict", decision);
			}
			const contextReason = this.decisionContextReason(decision);
			if (contextReason?.startsWith("work_")) throw new DecisionStoreError("decision_conflict", decision);
			const guardCard = gitGuardCard(decision) && !held;
			// Bug 591: any other git guard card takes a choice only live, from the git tool call that waits on it. A resume or an answer with
			// no waiting call would hand "proceed" to a session that has nothing to approve with it.
			if (guardCard && (request.mode === "resume" ||
				(request.mode === "answer" && liveBinding === undefined))) throw new DecisionStoreError("invalid_decision_answer", decision);
			if (contextReason && request.mode !== "recheck") {
				if (decision.status !== "needs_review" || decision.reason !== contextReason) {
					decision = this.transitionDecision(id, decision.revision, { status: "needs_review", reason: contextReason });
				}
				// Preserve this newly observed stale state, then return the conflict after commit.
				return new DecisionStoreError("decision_conflict", decision);
			}
			// Bug 591: the gateway settles a guard card's recheck; its session cannot replace the card. A tool call that still
			// waits makes the card answerable again, one that ended closes it as expired. No command goes out and no choice is set.
			if (guardCard && request.mode === "recheck" && decision.submissionId === null && decision.status !== "submitted") {
				const live = liveBinding !== undefined && liveBinding.sourceSessionPath === decision.sourceSessionPath && liveBinding.sourceRequestId === decision.sourceRequestId;
				const now = new Date().toISOString();
				this.db.query("UPDATE decisions SET binding_state = ?, status = ?, reason = ?, revision = revision + 1, updated_at = ? WHERE id = ?")
					.run(live ? "live" : "closed", live ? "pending" : "closed", live ? null : "git_guard_expired", now, id);
				// Bug 675: the expired card can be the work's last open question, and its end ends the wait for input, as every other close does.
				if (!live) this.endInputWait(decision.workId, "decision_closed", now);
				const operation = this.appendEvent(decision.ownerConv, "decision.operation", { decisionId: id, request, targetScope: decision.scope, commandId: null, mainInputSeq: null } satisfies DecisionOperation) as DecisionOperationEvent;
				return { decision: this.getDecision(id)!, operation, fresh: true };
			}
			// Bug 511: a recheck of an answer that never left the gateway sends that answer; the owner is not asked again.
			const resend = request.mode === "recheck" && contextReason === null && unsentAnswer(decision);
			const control = !resend && (request.mode === "recheck" || request.mode === "request_permission");
			if (request.mode === "recheck" || request.mode === "request_permission") {
				if ("response" in request || decision.status === "submitted" ||
					(request.mode === "request_permission" && (!decision.permission || decision.bindingState === "live"))) {
					throw new DecisionStoreError("invalid_decision_answer", decision);
				}
				if (resend) {
					const live = liveBinding !== undefined && liveBinding.sourceSessionPath === decision.sourceSessionPath &&
						liveBinding.sourceRequestId === decision.sourceRequestId;
					this.db.query("UPDATE decisions SET status = 'submitted', reason = 'recheck_resend', answer_route = ?, revision = revision + 1, updated_at = ? WHERE id = ?")
						.run(live ? "live_response" : "follow_up_command", new Date().toISOString(), id);
				} else {
					this.db.query("UPDATE decisions SET status = 'submitted', reason = ?, revision = revision + 1, updated_at = ? WHERE id = ?")
						.run(`${request.mode}_requested`, new Date().toISOString(), id);
				}
				decision = this.getDecision(id)!;
			} else {
				if (request.mode !== "answer" && request.mode !== "resume") throw new DecisionStoreError("invalid_decision_answer", decision);
				decision = this.submitDecision(id, {
					expectedRevision: request.expectedRevision, submissionId: request.submissionId,
					mode: request.mode, response: request.response, liveBinding,
				});
			}

			let commandId: string | null = null;
			let mainInputSeq: number | null = null;
			const work = decision.workId === null ? null : this.getWork(decision.workId);
			const knownWork = work !== null && decision.sourceSessionPath === work.sessionPath && decision.sourceCommandSeq !== null;
			const linkedId = decision.permission ? null : this.db.query<{ request_id: string | null }, [string]>(
				"SELECT request_id FROM agent_question_links WHERE decision_id=? AND transfer_id IS NULL AND read_operation_id IS NULL").get(decision.id)?.request_id ?? null;
			const linked = linkedId ? this.getAgentRequest(linkedId) : null;
			const targetScope = knownWork ? decision.scope : `conv:${decision.ownerConv}`;
			if (control || decision.answerRoute === "follow_up_command") {
				const operation = control ? request.mode : "answer";
				const instructions = control
					? decision.permission
						? "Recheck the current execution and obtain a NEW native permission request. Do not reuse an old approval. Report kind=question with details.replaces_decision_id, details.submission_id and the actual new replacement_decision_id. ACK alone does not answer the old decision."
						: "Recheck the current question without resending an earlier answer. Report kind=question with details as a JSON object naming replaces_decision_id, submission_id and either replacement:{method,payload,required} or the replacement_decision_id of a newer question already asked. Do not complete work while required decisions are unresolved." +
							(gitGuardCard(decision) ? "" : ` If the answer is no longer needed, report details {replaces_decision_id, submission_id, no_longer_needed:"why"} and no replacement${knownWork ? ", as kind=progress, or kind=completed when the instruction is done" : ""}. This closes the card.`) +
							(consumableDialog(decision)
								? " If this card was an extension dialog (such as the git security guard card) that already returned this answer to your tool call, no replacement exists: report with details {replaces_decision_id, submission_id, answer_consumed:true} and no replacement, as kind=progress, or kind=completed when the work is done. This closes the card."
								: "")
					: brokenCardRef(decision) ? WORK_BROKEN_ANSWER_INSTRUCTIONS
					: held ? heldCardInstructions(held, held.allow, object(decision.answer) ? decision.answer.value : null)
					: "Receive this explicit answer to the original question in the current context. Report the actual work outcome through the existing work report path.";
				const payload = {
					decision_id: decision.id, decision_operation: operation,
					decision_revision: resend ? decision.submissionRevision : request.expectedRevision,
					submission_id: resend ? decision.submissionId : request.submissionId,
					method: decision.method, question: commandQuestion(decision), instructions,
					...(resend ? { response: decision.answer } : !control && "response" in request ? { response: request.response } : {}),
				};
				if (knownWork && work) {
					commandId = this.addWorkCommand(work.id, {
						kind: "instruct", requestKey: `decision:${request.submissionId}`,
						sourceSessionPath: work.sessionPath, payload,
					}).id;
				} else if (!control && linked) {
					// The owner's answer resumes the request that asked, through its own continuation, never a plain owner turn.
					// A request that already ended keeps the answer in history only and wakes no model.
					const message = this.appendEvent(decision.ownerConv, "message.collaboration.answer", {
						text: `ZGW_DECISION_COMMAND ${JSON.stringify(payload)}`, src: { channel: "web", adapter: "decision-inbox" }, trust: "owner",
						decision_id: decision.id, decision_operation: operation, requestId: linked.id,
					});
					const open = !agentRequestTerminal(linked.state) && linked.state !== "cancel_requested";
					commandId = open ? `collaboration:${this.newAgentActivation(linked, "owner_answer", message.seq).id}` : "collaboration:ended";
				} else {
					const input = this.acceptMainUser(decision.ownerConv, {
						text: `ZGW_DECISION_COMMAND ${JSON.stringify(payload)}`,
						src: { channel: "web", adapter: "decision-inbox" }, trust: "owner",
						decision_id: decision.id, decision_operation: operation,
					});
					mainInputSeq = input.seq;
					commandId = `main:${input.seq}`;
				}
				if (!control) {
					// This is part of the original submission revision, not a second claim.
					this.db.query("UPDATE decisions SET command_id = ?, reason = 'command_pending' WHERE id = ?")
						.run(commandId, id);
					decision = this.getDecision(id)!;
				}
			}
			if (commandId === "collaboration:ended") decision = this.transitionDecision(id, decision.revision, { status: "closed", reason: "collaboration_request_ended" });
			const data: DecisionOperation = { decisionId: id, request, targetScope, commandId, mainInputSeq };
			const operation = this.appendEvent(decision.ownerConv, "decision.operation", data) as DecisionOperationEvent;
			return { decision, operation, fresh: true };
		}).immediate();
		if (result instanceof DecisionStoreError) throw result;
		return result;
	}

	/**
	 * Recheck of a blocked question (main's or a work's) whose native request is still pending (positive live binding, and no ended wait
	 * recorded: binding live or unknown), settled here
	 * instead of queuing a command behind the blocked turn. It rebinds the question so it is answerable again; an answer
	 * already committed is routed to the pending request once more (the caller sends it). Both record the operation (no
	 * work command, no main input) so a replayed submission is deduplicated.
	 */
	recheckBlockedQuestion(id: string, request: DecisionAnswerRequest, liveBinding: NonNullable<DecisionSubmission["liveBinding"]>): DecisionClaim {
		return this.db.transaction((): DecisionClaim => {
			const decision = this.getDecision(id);
			if (!decision) throw new DecisionStoreError("decision_not_found");
			const previous = this.decisionOperation(request.submissionId);
			if (previous) {
				if (previous.data.decisionId !== id || !isDeepStrictEqual(previous.data.request, request)) {
					throw new DecisionStoreError("submission_conflict", decision);
				}
				return { decision, operation: previous, fresh: false };
			}
			if (decision.revision !== request.expectedRevision || decision.status === "closed" ||
				decision.status === "delivered" || decision.status === "submitted") throw new DecisionStoreError("decision_conflict", decision);
			if (request.mode !== "recheck" || liveBinding.sourceSessionPath !== decision.sourceSessionPath ||
				liveBinding.sourceRequestId !== decision.sourceRequestId || (decision.bindingState !== "live" && decision.bindingState !== "unknown") ||
				!blockedQuestion({ ...decision, bindingState: "live" })) {
				throw new DecisionStoreError("invalid_decision_answer", decision);
			}
			const resend = decision.submissionId !== null;
			this.db.query(`UPDATE decisions SET binding_state = 'live', status = ?, reason = ?, answer_route = ?, revision = revision + 1,
				updated_at = ? WHERE id = ?`).run(resend ? "submitted" : "pending", resend ? "recheck_resend" : null,
				resend ? "live_response" : decision.answerRoute, new Date().toISOString(), id);
			const operation = this.appendEvent(decision.ownerConv, "decision.operation", {
				decisionId: id, request, targetScope: decision.scope, commandId: null, mainInputSeq: null,
			} satisfies DecisionOperation) as DecisionOperationEvent;
			return { decision: this.getDecision(id)!, operation, fresh: true };
		}).immediate();
	}

	/**
	 * A native reload may reissue one owning tool's question under a new request ID.
	 * Positive current binding plus the old empty native cancellation is required;
	 * engine_wait_closed alone can also mean an answer we never submitted/received.
	 */
	reconcileReissuedQuestion(id: string, liveBinding: DecisionSubmission["liveBinding"]): void {
		this.db.transaction(() => {
			const replacement = this.getDecision(id);
			if (!replacement || replacement.method !== "question" || replacement.permission || !replacement.required ||
				replacement.status !== "pending" || replacement.bindingState !== "live" ||
				replacement.answer !== null || replacement.submissionId !== null || this.latestDecisionOperation(id) ||
				!liveBinding || liveBinding.sourceSessionPath !== replacement.sourceSessionPath ||
				liveBinding.sourceRequestId !== replacement.sourceRequestId || this.decisionContextReason(replacement) ||
				!object(replacement.payload) || typeof replacement.payload.toolCallId !== "string" || !replacement.payload.toolCallId ||
				!Array.isArray(replacement.payload.questions) || replacement.payload.questions.length === 0) return;
			const payload = replacement.payload;
			const siblings = this.openDecisions(replacement.scope).filter((decision) =>
				decision.sourceSessionPath === replacement.sourceSessionPath &&
				object(decision.payload) && decision.payload.toolCallId === payload.toolCallId);
			// Never pick an arbitrary winner among concurrent native waits.
			if (siblings.filter((decision) => decision.bindingState === "live" &&
				decision.status !== "closed" && decision.status !== "delivered").length !== 1) return;
			for (const old of siblings) {
				if (old.id === id || old.ownerConv !== replacement.ownerConv || old.workId !== replacement.workId ||
					old.sourceCommandSeq !== replacement.sourceCommandSeq || old.method !== "question" || old.permission ||
					old.status !== "needs_review" || old.bindingState !== "closed" || old.reason !== "engine_wait_closed" ||
					old.answer !== null || old.submissionId !== null || this.latestDecisionOperation(old.id) ||
					this.decisionContextReason(old) || !isDeepStrictEqual(old.payload, payload) ||
					old.legacyActionId !== `${old.scope}::${old.sourceRequestId}`) continue;
				const resolutions = this.eventsFor(old.ownerConv, "action.resolved", old.legacyActionId);
				if (!resolutions.length || !resolutions.every((event) => {
					const data = event.data;
					return object(data) && data.by === "cancelled" && object(data.answer) &&
						data.answer.kind === "question" && data.answer.outcome === "cancelled" &&
						isDeepStrictEqual(data.answer.answers, {}) && data.answer.comment === "";
				})) continue;
				this.db.query("UPDATE decisions SET status = 'closed', superseded_by = ?, reason = 'replaced', revision = revision + 1, updated_at = ? WHERE id = ?")
					.run(id, new Date().toISOString(), old.id);
				this.appendEvent(old.ownerConv, "decision.replacement", {
					scope: old.scope, sourceSessionPath: old.sourceSessionPath, oldId: old.id, replacementId: id,
					details: { reason: "native_question_reissued", toolCallId: payload.toolCallId,
						sourceRequestId: old.sourceRequestId, replacementSourceRequestId: replacement.sourceRequestId,
						resolutionEventSeqs: resolutions.map((event) => event.seq) },
				});
			}
		}).immediate();
	}

	/**
	 * The router authenticates the source and its persisted report entry first.
	 * Ordinary replacement creation and old-question closure cannot split.
	 */
	replaceDecisionFromReport(report: {
		readonly scope: string;
		readonly sourceSessionPath: string;
		readonly reportId: string;
		readonly commandId?: string;
		readonly submissionId?: string;
		readonly details: unknown;
	}): Decision {
		return this.db.transaction(() => {
			const details = report.details;
			if (!object(details) || typeof details.replaces_decision_id !== "string") throw new DecisionStoreError("invalid_decision");
			const old = this.getDecision(details.replaces_decision_id);
			if (!old) throw new DecisionStoreError("decision_not_found");
			const operation = this.latestDecisionOperation(old.id);
			if (!operation || operation.data.targetScope !== report.scope ||
				!["recheck", "request_permission"].includes(operation.data.request.mode) ||
				(report.commandId !== undefined && operation.data.commandId !== report.commandId) ||
				(report.submissionId !== undefined && operation.data.request.submissionId !== report.submissionId) ||
				(report.commandId === undefined && report.submissionId === undefined)) {
				throw new DecisionStoreError("decision_conflict", old);
			}
			if (details.submission_id !== undefined && details.submission_id !== operation.data.request.submissionId) {
				throw new DecisionStoreError("submission_conflict", old);
			}
			const work = old.workId === null ? null : this.getWork(old.workId);
			if (work && (terminalWork(work.status) || report.scope !== old.scope || report.sourceSessionPath !== work.sessionPath)) {
				throw new DecisionStoreError("decision_conflict", old);
			}
			if (report.scope.startsWith("conv:") &&
				(report.scope !== `conv:${old.ownerConv}` || this.getConversation(old.ownerConv)?.threadId !== report.sourceSessionPath)) {
				throw new DecisionStoreError("decision_conflict", old);
			}
			const previous = this.db.query<{ data: string }, [string, string]>(
				`SELECT data FROM events WHERE type = 'decision.replacement' AND json_extract(data, '$.scope') = ? AND ${EVENT_REF} = ?`,
			).get(report.scope, report.reportId);
			if (previous) {
				const saved = JSON.parse(previous.data) as { details: unknown; replacementId: string; oldId: string };
				if (saved.oldId !== old.id || !isDeepStrictEqual(saved.details, details)) throw new DecisionStoreError("source_conflict", old);
				const replacement = this.getDecision(saved.replacementId);
				if (!replacement) throw new DecisionStoreError("invalid_decision_transition", old);
				return replacement;
			}
			// Bug 401: an extension dialog (the git guard card) answered live already handed its answer to the tool call, so
			// it has no replacement. The owning work session (checked above: operation scope, command and session path)
			// closes it. A native question or a permission never takes this path.
			// Bug 845: the asker also closes a question whose answer it no longer needs, and says why. A permission and a git guard card
			// belong to the tool call that waits on them, so no report closes them this way.
			const unneeded = details.no_longer_needed !== undefined;
			if (unneeded || details.answer_consumed !== undefined) {
				const type = unneeded ? "decision.no_longer_needed" : "decision.answer_consumed";
				const replay = this.eventsOf(old.ownerConv, [type], 0).map((event) => event.data as { reportId: string; details: unknown })
					.find((saved) => saved.reportId === report.reportId);
				if (replay) {
					if (!isDeepStrictEqual(replay.details, details)) throw new DecisionStoreError("source_conflict", old);
					return old;
				}
				const closable = unneeded
					? typeof details.no_longer_needed === "string" && /[^\s\p{C}]/u.test(details.no_longer_needed) &&
						details.answer_consumed === undefined && !old.permission && !gitGuardCard(old)
					: details.answer_consumed === true && consumableDialog(old);
				if (!closable || details.replacement !== undefined || details.replacement_decision_id !== undefined) throw new DecisionStoreError("invalid_decision", old);
				if (old.status === "closed" || old.status === "delivered") throw new DecisionStoreError("decision_conflict", old);
				const now = new Date().toISOString();
				this.db.query("UPDATE decisions SET status = 'closed', binding_state = 'closed', reason = ?, revision = revision + 1, updated_at = ? WHERE id = ?")
					.run(unneeded ? "no_longer_needed" : "dialog_answer_consumed", now, old.id);
				this.appendEvent(old.ownerConv, type, { scope: report.scope, reportId: report.reportId, oldId: old.id, details });
				this.endInputWait(old.workId, "decision_closed", now);
				return this.getDecision(old.id)!;
			}
			if (old.status === "closed" || old.status === "delivered") throw new DecisionStoreError("decision_conflict", old);
			const command = report.commandId ? this.getWorkCommand(report.commandId) : null;
			let replacement: Decision;
			// A permission is always replaced by a newer native permission. A question may
			// name a newer question already asked (even already answered) instead of a new one.
			if (old.permission || details.replacement_decision_id !== undefined) {
				if (details.replacement !== undefined || typeof details.replacement_decision_id !== "string") {
					throw new DecisionStoreError("invalid_decision", old);
				}
				const native = this.getDecision(details.replacement_decision_id);
				if (!native || native.id === old.id || native.permission !== old.permission ||
					(old.permission && (!native.required || native.reason === "report_only")) || native.supersededBy !== null ||
					native.ownerConv !== old.ownerConv || native.scope !== old.scope || native.sourceSessionPath !== report.sourceSessionPath ||
					native.sourceRequestId.startsWith("legacy:") ||
					(command !== null
						? native.sourceCommandSeq === null || native.sourceCommandSeq < command.seq
						: !object(native.payload) || typeof native.payload.sourceEventSeq !== "number" ||
							operation.data.mainInputSeq === null || native.payload.sourceEventSeq < operation.data.mainInputSeq)) {
					throw new DecisionStoreError("invalid_decision", old);
				}
				replacement = native;
			} else {
				const next = details.replacement;
				if (details.replacement_decision_id !== undefined || !object(next) || !object(next.payload) ||
					!["select", "confirm", "input", "editor", "question"].includes(String(next.method)) ||
					(next.required !== undefined && typeof next.required !== "boolean") || next.payload.permission === true ||
					// Improvement 822: only the git guard raises its cards; a session's report must not make one that approves git.
					next.payload.gitGuard !== undefined || next.payload.guard !== undefined) {
					throw new DecisionStoreError("invalid_decision", old);
				}
				const nextPayload = next.method === "question" ? replacementQuestionPayload(next.payload) : next.payload;
				replacement = this.createDecision({
					ownerConv: old.ownerConv, scope: old.scope, workId: old.workId,
					sourceSessionPath: report.sourceSessionPath, sourceRequestId: report.reportId,
					sourceCommandSeq: command?.seq ?? null,
					legacyActionId: `${old.scope}::${report.reportId}`,
					method: next.method as Exclude<DecisionMethod, "unknown">,
					required: old.required || next.required !== false,
					payload: {
						...nextPayload,
						...(old.workId === null ? { sourceEventSeq: operation.data.mainInputSeq } : {}),
					},
					bindingState: "closed", deadlineAt: null,
				});
				this.appendEvent(old.ownerConv, "action.request", {
					...nextPayload, actionId: replacement.legacyActionId, decisionId: replacement.id,
					method: replacement.method, required: replacement.required, permission: false,
					scope: replacement.scope, conv: replacement.ownerConv,
					createdAt: Date.parse(replacement.createdAt), deadlineAt: replacement.deadlineAt,
				});
			}
			this.db.query("UPDATE decisions SET status = 'closed', binding_state = 'closed', superseded_by = ?, reason = 'replaced', revision = revision + 1, updated_at = ? WHERE id = ?")
				.run(replacement.id, new Date().toISOString(), old.id);
			this.appendEvent(old.ownerConv, "decision.replacement", {
				scope: report.scope, reportId: report.reportId, oldId: old.id,
				replacementId: replacement.id, details,
			});
			this.appendEvent(old.ownerConv, "action.resolved", {
				actionId: old.legacyActionId ?? `${old.scope}::${old.sourceRequestId}`,
				by: "cancelled", answer: { kind: "cancel", reason: "replaced", supersededBy: replacement.id },
			});
			return replacement;
		}).immediate();
	}

	/**
	 * Main may report only a replacement question for its own conversation.
	 * Both the persisted report and the exact received decision envelope are
	 * supplied from the authenticated current session's native history.
	 */
	recordMainDecisionReport(conv: string, sessionPath: string, value: unknown, userMessages: readonly string[]): Decision {
		return this.db.transaction(() => {
			if (!object(value) || value.kind !== "question" || value.work_id !== null ||
				value.owner_conv !== conv || value.command_seq !== null ||
				typeof value.report_id !== "string" || typeof value.command_id !== "string" ||
				!object(value.details) || typeof value.details.replaces_decision_id !== "string" ||
				this.getConversation(conv)?.threadId !== sessionPath) {
				throw new DecisionStoreError("invalid_decision");
			}
			let source: unknown;
			try { source = JSON.parse(value.report_id); }
			catch { throw new DecisionStoreError("invalid_decision"); }
			if (!Array.isArray(source) || source.length !== 2 || source[0] !== sessionPath ||
				typeof source[1] !== "string" || !source[1]) throw new DecisionStoreError("invalid_decision");
			const operation = this.decisionOperation(value.command_id);
			const old = this.getDecision(value.details.replaces_decision_id);
			if (!old || old.ownerConv !== conv || old.workId !== null || !operation ||
				operation.conv !== conv || operation.data.decisionId !== old.id ||
				operation.data.targetScope !== `conv:${conv}` || operation.data.mainInputSeq === null ||
				!["recheck", "request_permission"].includes(operation.data.request.mode)) {
				throw new DecisionStoreError("invalid_decision");
			}
			const input = this.getEvent(operation.data.mainInputSeq);
			if (!input || !object(input.data) || typeof input.data.text !== "string") throw new DecisionStoreError("invalid_decision");
			const expected = input.data.text;
			if (!userMessages.some((message) => message.split("\n").includes(expected))) throw new DecisionStoreError("invalid_decision", null, true);
			const replacement = this.replaceDecisionFromReport({
				scope: `conv:${conv}`, sourceSessionPath: sessionPath, reportId: value.report_id,
				submissionId: value.command_id, details: value.details,
			});
			if (!this.decisionOperationReceived(operation)) this.appendEvent(conv, "decision.command.receipt", {
				submissionId: operation.data.request.submissionId, sourceSessionPath: sessionPath,
			});
			return replacement;
		}).immediate();
	}

	/**
	 * Bug 743: records, once, a main report the gateway refused while the card it was to replace is open. Returns that card for the first
	 * record. The live request records what main reads in its tool result, so a turn end that finds the record has nothing to tell.
	 */
	noteMainReportRefused(conv: string, value: unknown, error: DecisionStoreError): Decision | null {
		if (!object(value) || !object(value.details)) return null;
		const { report_id: reportId } = value;
		const oldId = value.details.replaces_decision_id;
		const old = this.openDecisions(`conv:${conv}`).find((decision) => decision.id === oldId);
		if (!old || this.eventsOf(conv, ["decision.replacement_rejected"], 0)
			.some((event) => (event.data as { reportId?: unknown }).reportId === reportId)) return null;
		this.appendEvent(conv, "decision.replacement_rejected", { scope: old.scope, reportId, oldId: old.id, code: error.code });
		return old;
	}

	/**
	 * Bug 743: a report refused by rule is a finished record, so its entry counts as applied. Main has not seen a refusal that has no
	 * record yet: with `tell`, the message for main is stored in the same transaction and returned for the caller to send.
	 */
	refuseMainDecisionReport(conv: string, entry: LedgerEntry, error: DecisionStoreError, tell: boolean): StoredEvent | null {
		return this.db.transaction(() => {
			this.markLedgerApplied(entry.sessionPath, entry.entryId);
			const old = this.noteMainReportRefused(conv, entry.data, error);
			if (!old || !tell) return null;
			const payload = {
				decision_id: old.id, decision_operation: "report_refused",
				report_id: (entry.data as { report_id?: unknown }).report_id, code: error.code,
				instructions: "This note is from the gateway, not the user's answer. The gateway refused this question report, so the card is still open and unchanged. Do not send the same report again. If the question still matters, report once more with the submission_id of the latest recheck of this card and either replacement:{method,payload,required} or the replacement_decision_id of a question asked after that recheck. If its answer is no longer needed, send no_longer_needed:\"why\" instead of a replacement.",
			};
			return this.acceptMainUser(conv, {
				text: `ZGW_DECISION_COMMAND ${JSON.stringify(payload)}`,
				src: { channel: "web", adapter: "decision-inbox" }, trust: "owner",
				decision_id: old.id, decision_operation: "report_refused",
			});
		}).immediate();
	}

	/** Exact owning main-session history is positive receipt evidence, never text similarity. */
	reconcileMainDecisionHistory(conv: string, sessionPath: string, userMessages: readonly string[]): void {
		this.db.transaction(() => {
			if (this.getConversation(conv)?.threadId !== sessionPath) return;
			for (const decision of this.openDecisions()) {
				if (decision.ownerConv !== conv) continue;
				const operation = this.latestDecisionOperation(decision.id);
				const seq = operation?.data.mainInputSeq;
				if (!operation || seq === null || seq === undefined) continue;
				const input = this.getEvent(seq);
				if (!input || !object(input.data) || typeof input.data.text !== "string") continue;
				const expected = input.data.text;
				if (!userMessages.some((message) => message.split("\n").includes(expected))) continue;
				const existing = this.eventsFor(conv, "decision.command.receipt", operation.data.request.submissionId).some((event) => event.seq > operation.seq);
				if (!existing) this.appendEvent(conv, "decision.command.receipt", {
					submissionId: operation.data.request.submissionId, sourceSessionPath: sessionPath,
				});
			}
			this.reconcileDecisionReceipts();
		}).immediate();
	}

	/** Improvement 822: the owner's answer to main's git guard card that the stored message `messageSeq` carries; null for any other message. */
	guardCardAnswer(messageSeq: number): { readonly actionId: string; readonly allow: GuardAllow | null; readonly answer: { readonly card: string; readonly answer: string; readonly at: number } } | null {
		const message = this.getEvent(messageSeq)?.data;
		const decision = object(message) && typeof message.decision_id === "string" ? this.getDecision(message.decision_id) : null;
		const held = decision && heldGuard(decision);
		if (!held || decision.commandId !== `main:${messageSeq}`) return null;
		// A card the owner deleted has a message, too, but no answer.
		const value = object(decision.answer) ? decision.answer.value : null;
		if (typeof value !== "string") return null;
		return { actionId: decision.legacyActionId ?? decision.id, allow: held.allow?.option === value ? held.allow : null,
			answer: { card: held.card, answer: value, at: Date.parse(this.decisionOperation(decision.submissionId!)!.ts) } };
	}

	decisionOperationReceived(operation: DecisionOperationEvent): boolean {
		if (operation.data.mainInputSeq === null) {
			return operation.data.commandId !== null && this.getWorkCommand(operation.data.commandId)?.delivery === "accepted";
		}
		const { mainInputSeq, request } = operation.data;
		if (this.eventsFor(operation.conv, "decision.command.receipt", request.submissionId).some((event) => event.seq > mainInputSeq)) return true;
		return this.messageInputs(operation.conv, mainInputSeq).some((input) => {
			const { origin, session_path: sessionPath } = input.data as MainInput;
			return origin === "user" && this.eventsFor(operation.conv, "main.input.ack", input.seq)
				.some((event) => (event.data as { session_path?: string }).session_path === sessionPath);
		});
	}

	/** Used on GET, ready, ACK and settled; no polling or automatic uncertain resend. */
	reconcileDecisionReceipts(): void {
		this.db.transaction(() => {
			this.reconcileNativePermissionReceipts();
			const decisions = this.openDecisions();
			// Native permission receipts of every work were reconciled just above; only the command receipts remain per work.
			for (const workId of new Set(decisions.flatMap((decision) => decision.workId ? [decision.workId] : []))) {
				this.reconcileWorkCommandReceipts(workId);
			}
			for (const decision of decisions) {
				if (decision.workId !== null || decision.permission || decision.answerRoute !== "follow_up_command" ||
					!["submitted", "needs_review"].includes(decision.status) || decision.submissionId === null) continue;
				// The operation that made the answer's command: the resume itself, or (bug 511) the recheck that sent the stored answer.
				const operation = decision.submissionMode === "resume" ? this.decisionOperation(decision.submissionId) : this.latestDecisionOperation(decision.id);
				if (!operation || operation.data.commandId !== decision.commandId || !this.decisionOperationReceived(operation)) continue;
				const current = this.getDecision(decision.id)!;
				this.transitionDecision(current.id, current.revision, { status: "delivered", reason: "command_receipt" });
			}
		}).immediate();
	}

	/** Current-owner native evidence, never a gateway UI write or a title match. */
	recordNativePermissionEvidence(owner: { conv: string; scope: string; sessionPath: string }, kind: "asked" | "replied", value: unknown): void {
		if (!object(value)) return;
		const requestID = kind === "asked" ? value.id : value.requestID;
		if (typeof requestID !== "string" || typeof value.sessionID !== "string" ||
			typeof value.correlationId !== "string" || !value.correlationId) return;
		if (kind === "replied" && (typeof value.reply !== "string" || typeof value.source !== "string" ||
			(value.choice !== undefined && typeof value.choice !== "string"))) return;
		const nativePermission = { requestID, sessionID: value.sessionID, correlationId: value.correlationId };
		if (kind === "replied" && !this.hasNativePermissionAsked(owner.scope, owner.sessionPath, nativePermission)) return;
		const type = `decision.native.${kind}`;
		const existing = this.db.query<{ data: string }, [string, string, string, string]>(
			`SELECT data FROM events WHERE type = ? AND json_extract(data, '$.scope') = ? AND json_extract(data, '$.sourceSessionPath') = ? AND ${EVENT_REF} = ? LIMIT 1`,
		).get(type, owner.scope, owner.sessionPath, value.correlationId);
		const data = {
			scope: owner.scope, sourceSessionPath: owner.sessionPath, nativePermission,
			...(kind === "replied" ? {
				reply: value.reply, source: value.source,
				...(typeof value.choice === "string" ? { choice: value.choice } : {}),
			} : {}),
		};
		if (existing) {
			if (!isDeepStrictEqual(JSON.parse(existing.data), data)) throw new Error("native_permission_evidence_conflict");
			return;
		}
		this.appendEvent(owner.conv, type, data);
	}

	hasNativePermissionAsked(scope: string, path: string, key: unknown): boolean {
		if (!object(key) || typeof key.requestID !== "string" || typeof key.sessionID !== "string" || typeof key.correlationId !== "string") return false;
		return this.db.query<{ seq: number }, [string, string, string, string, string]>(
			`SELECT seq FROM events WHERE type = 'decision.native.asked'
			 AND json_extract(data, '$.scope') = ? AND json_extract(data, '$.sourceSessionPath') = ?
			 AND json_extract(data, '$.nativePermission.requestID') = ? AND json_extract(data, '$.nativePermission.sessionID') = ?
			 AND ${EVENT_REF} = ? LIMIT 1`,
		).get(scope, path, key.requestID, key.sessionID, key.correlationId) !== null;
	}

	/** Also invoked inside the work-completion transaction, before its required guard. */
	private reconcileNativePermissionReceipts(workId?: string): void {
		// Bug 113: read only the answered native permissions (of this work), not every decision, on each reconcile.
		const answered = this.db.query<DecisionRow, [string | null, string | null]>(`SELECT ${decisionColumns} FROM decisions
			WHERE ${unresolvedDecisions} AND (? IS NULL OR work_id = ?) AND permission = 1 AND status IN ('submitted','needs_review')
			AND answer_route = 'live_response' AND submission_mode = 'answer' AND submission_id IS NOT NULL
			ORDER BY created_at, id`).all(workId ?? null, workId ?? null).map(toDecision);
		for (const decision of answered) {
			if (!decision.submissionId || !object(decision.payload) || !object(decision.payload.nativePermission) ||
				!object(decision.answer) || typeof decision.answer.value !== "string" || !decision.sourceSessionPath) continue;
			const key = decision.payload.nativePermission;
			if (!this.hasNativePermissionAsked(decision.scope, decision.sourceSessionPath, key)) continue;
			const operation = this.decisionOperation(decision.submissionId);
			if (!operation || operation.data.request.mode !== "answer") continue;
			const replies: Record<string, string> = { "Allow once": "once", "Allow always": "always", Deny: "reject", "Deny with feedback": "reject" };
			const choice = decision.answer.value;
			const expected = replies[choice];
			if (!expected) continue;
			const evidence = this.eventsFor(decision.ownerConv, "decision.native.replied", String(key.correlationId)).find((event) => {
				const data = event.data;
				return event.seq > operation.seq && object(data) &&
					data.scope === decision.scope && data.sourceSessionPath === decision.sourceSessionPath &&
					isDeepStrictEqual(data.nativePermission, key) &&
					data.source === "user" && data.choice === choice && data.reply === expected;
			});
			if (!evidence) continue;
			const closed = this.setDecisionBinding(decision.id, decision.revision, { state: "closed", reason: "native_permission_receipt" });
			this.transitionDecision(closed.id, closed.revision, { status: "delivered", reason: "native_permission_receipt" });
		}
	}

	private decisionAtRevision(id: string, revision: number): Decision {
		const decision = this.getDecision(id);
		if (!decision) throw new DecisionStoreError("decision_not_found");
		if (collaborationStageDecision(decision)) throw new CollaborationStoreError("collaboration_stage_endpoint_required", 403);
		if (decision.revision !== revision) throw new DecisionStoreError("decision_conflict", decision);
		return decision;
	}

	createDecision(request: DecisionRequest): Decision {
		if (!request.ownerConv || !request.sourceRequestId || !object(request.payload) ||
			request.scope !== (request.workId ? `work:${request.workId}` : `conv:${request.ownerConv}`) ||
			(request.sourceSessionPath !== null && !request.sourceSessionPath) ||
			(request.sourceCommandSeq != null && (!Number.isSafeInteger(request.sourceCommandSeq) || request.sourceCommandSeq < 1)) ||
			(request.deadlineAt != null && !Number.isSafeInteger(request.deadlineAt))) throw new DecisionStoreError("invalid_decision");
		return this.db.transaction(() => {
			const existing = this.getDecisionBySource(request);
			const required = request.permission === true || request.required !== false;
			if (existing) {
				if (existing.ownerConv !== request.ownerConv || existing.workId !== (request.workId ?? null) ||
					existing.sourceCommandSeq !== (request.sourceCommandSeq ?? null) || existing.method !== request.method ||
					existing.permission !== (request.permission ?? false) || existing.required !== required ||
					!isDeepStrictEqual(existing.payload, request.payload) || existing.legacyActionId !== (request.legacyActionId ?? null)) {
					throw new DecisionStoreError("source_conflict", existing);
				}
				return existing;
			}
			if (request.legacyActionId && this.getDecisionByAlias(request.scope, request.legacyActionId)) throw new DecisionStoreError("source_conflict");
			const now = new Date().toISOString();
			const decision: Decision = { id: crypto.randomUUID(), revision: 1, ownerConv: request.ownerConv, scope: request.scope,
				workId: request.workId ?? null, sourceSessionPath: request.sourceSessionPath, sourceRequestId: request.sourceRequestId,
				sourceCommandSeq: request.sourceCommandSeq ?? null, legacyActionId: request.legacyActionId ?? null,
				method: request.method, permission: request.permission ?? false, required, payload: request.payload,
				bindingState: request.bindingState, deadlineAt: request.deadlineAt ?? null,
				status: request.bindingState === "unknown" ? "needs_review" : "pending",
				submissionId: null, submissionRevision: null, submissionMode: null, answer: null, commandId: null, answerRoute: null,
				supersededBy: null, reason: request.bindingState === "unknown" ? "binding_unknown" : request.bindingState === "closed" ? request.reason ?? "report_only" : null,
				createdAt: now, updatedAt: now };
			this.insertDecision(decision);
			return decision;
		}).immediate();
	}

	private insertDecision(d: Decision): void {
		this.db.query(`INSERT INTO decisions (id, revision, owner_conv, scope, work_id, source_session_path, source_request_id,
			source_command_seq, legacy_action_id, method, permission, required, payload, binding_state, deadline_at, status,
			submission_id, submission_revision, submission_mode, answer, command_id, answer_route, superseded_by, reason, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
			.run(d.id, d.revision, d.ownerConv, d.scope, d.workId, d.sourceSessionPath, d.sourceRequestId, d.sourceCommandSeq,
				d.legacyActionId, d.method, Number(d.permission), Number(d.required), JSON.stringify(d.payload), d.bindingState, d.deadlineAt,
				d.status, d.submissionId, d.submissionRevision, d.submissionMode, d.answer === null ? null : JSON.stringify(d.answer),
				d.commandId, d.answerRoute, d.supersededBy, d.reason, d.createdAt, d.updatedAt);
	}

	/** Question/options edits share the same revision as binding and submission changes. */
	reviseDecision(id: string, expectedRevision: number, question: { readonly payload: unknown; readonly required?: boolean }): Decision {
		if (!object(question.payload)) throw new DecisionStoreError("invalid_decision");
		return this.db.transaction(() => {
			const d = this.decisionAtRevision(id, expectedRevision);
			if (d.submissionId !== null || d.status === "delivered" || d.status === "closed") throw new DecisionStoreError("decision_conflict", d);
			const next = { ...d, payload: question.payload, required: d.permission || (question.required ?? d.required), revision: d.revision + 1, updatedAt: new Date().toISOString() };
			this.db.query("UPDATE decisions SET payload = ?, required = ?, revision = ?, updated_at = ? WHERE id = ?")
				.run(JSON.stringify(next.payload), Number(next.required), next.revision, next.updatedAt, id);
			return next;
		}).immediate();
	}

	/**
	 * Expiry changes only the binding; it never disposes of pending intent or switches routes. A binding seen live again
	 * returns a question held for review back to pending only when nothing else needs the review: no committed answer
	 * and an unchanged context.
	 */
	setDecisionBinding(id: string, expectedRevision: number, binding: { readonly state: DecisionBinding; readonly reason: string; readonly deadlineAt?: number | null }): Decision {
		if (!binding.reason) throw new DecisionStoreError("invalid_decision_transition");
		return this.db.transaction(() => {
			const d = this.decisionAtRevision(id, expectedRevision);
			if (d.status === "delivered" || d.status === "closed") return d;
			if (d.bindingState === binding.state && d.reason === binding.reason &&
				(binding.deadlineAt === undefined || binding.deadlineAt === d.deadlineAt)) return d;
			let next: Decision = { ...d, bindingState: binding.state, reason: binding.reason,
				deadlineAt: binding.deadlineAt === undefined ? d.deadlineAt : binding.deadlineAt,
				status: binding.state === "unknown" ? "needs_review" as const : d.status, revision: d.revision + 1, updatedAt: new Date().toISOString() };
			if (binding.state === "live" && d.status === "needs_review" && d.submissionId === null && this.decisionContextReason(next) === null) {
				next = { ...next, status: "pending", reason: null };
			}
			this.db.query("UPDATE decisions SET binding_state = ?, deadline_at = ?, status = ?, reason = ?, revision = ?, updated_at = ? WHERE id = ?")
				.run(next.bindingState, next.deadlineAt, next.status, next.reason, next.revision, next.updatedAt, id);
			// Bug 847: the asker was told that nobody answered. After a lost link or a restart (closed, unknown) it was not, so the work keeps
			// waiting for input (bug 671).
			if (binding.state === "expired") this.endInputWait(d.workId, "decision_expired", next.updatedAt);
			return next;
		}).immediate();
	}

	/**
	 * Improvement 77: moves a question decision to the request id its reissued question carries. Bug 511: a decision that holds
	 * an answer not sent yet (stored without a route, or in a work command the work has not received) takes the reissued
	 * request as its live route; that command is superseded so the answer goes once. The caller sends the answer.
	 */
	rebindQuestion(id: string, expectedRevision: number, next: { readonly sourceRequestId: string; readonly legacyActionId: string }): Decision {
		return this.db.transaction(() => {
			const d = this.decisionAtRevision(id, expectedRevision);
			const resend = this.undeliveredAnswer(d);
			if (resend && d.commandId !== null) this.setWorkCommandDelivery(d.commandId, "superseded", { disposition: `reissued_question:${next.sourceRequestId}` });
			const updated: Decision = { ...d, sourceRequestId: next.sourceRequestId, legacyActionId: next.legacyActionId, bindingState: "live",
				status: resend ? "submitted" : "pending", reason: resend ? "reissue_resend" : null, answerRoute: resend ? "live_response" : d.answerRoute,
				commandId: resend ? null : d.commandId, revision: d.revision + 1, updatedAt: new Date().toISOString() };
			this.db.query(`UPDATE decisions SET source_request_id = ?, legacy_action_id = ?, binding_state = ?, status = ?, reason = ?, answer_route = ?,
				command_id = ?, revision = ?, updated_at = ? WHERE id = ?`).run(updated.sourceRequestId, updated.legacyActionId, updated.bindingState,
				updated.status, updated.reason, updated.answerRoute, updated.commandId, updated.revision, updated.updatedAt, id);
			this.appendEvent(d.ownerConv, "decision.rebound", {
				decisionId: id, scope: d.scope, sourceSessionPath: d.sourceSessionPath, oldSourceRequestId: d.sourceRequestId,
				sourceRequestId: next.sourceRequestId, toolCallId: object(d.payload) ? d.payload.toolCallId : null,
			});
			return updated;
		}).immediate();
	}

	/** Persists the actual selection and the one chosen route before any external dispatch. */
	submitDecision(id: string, request: DecisionSubmission): Decision {
		if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(request.submissionId) ||
			!Number.isSafeInteger(request.expectedRevision) || request.expectedRevision < 1) throw new DecisionStoreError("invalid_decision_answer");
		return this.db.transaction(() => {
			const d = this.getDecision(id);
			if (!d) throw new DecisionStoreError("decision_not_found");
			if (collaborationStageDecision(d) || securityDecision(d)) throw new CollaborationStoreError("purpose_endpoint_required", 403);
			const prior = this.db.query<{ id: string }, [string]>("SELECT id FROM decisions WHERE submission_id = ?").get(request.submissionId);
			if (prior) {
				if (prior.id !== id || d.submissionRevision !== request.expectedRevision || d.submissionMode !== request.mode || !isDeepStrictEqual(d.answer, request.response)) {
					throw new DecisionStoreError("submission_conflict", d);
				}
				return d;
			}
			if (d.revision !== request.expectedRevision || d.submissionId !== null || d.status === "delivered" || d.status === "closed") throw new DecisionStoreError("decision_conflict", d);
			const response = request.response;
			const cancelled = object(response) && response.cancelled === true && Object.keys(response).length === 1;
			const keys = d.method === "question" ? ["answers", "comment"] : d.method === "confirm" ? ["confirmed"] : ["value"];
			if (!object(response) || (!cancelled && (!completeDecisionAnswer(d.method, d.payload, response) ||
				Object.keys(response).some((key) => !keys.includes(key)) || (response.comment !== undefined && typeof response.comment !== "string")))) {
				throw new DecisionStoreError("invalid_decision_answer", d);
			}
			let route: DecisionRoute | null = null;
			switch (request.mode) {
				case "answer":
					if (d.bindingState === "expired" || d.bindingState === "closed" || (cancelled && d.bindingState !== "live")) throw new DecisionStoreError("invalid_decision_answer", d);
					if (d.bindingState === "live" && d.sourceSessionPath !== null &&
						request.liveBinding?.sourceSessionPath === d.sourceSessionPath && request.liveBinding.sourceRequestId === d.sourceRequestId) route = "live_response";
					break;
				case "resume":
					if (cancelled || d.permission || d.bindingState === "live") throw new DecisionStoreError("invalid_decision_answer", d);
					if (d.bindingState === "expired" || (d.bindingState === "closed" && RESUMABLE_CLOSED.has(d.reason ?? ""))) route = "follow_up_command";
					break;
				default: throw new DecisionStoreError("invalid_decision_answer", d);
			}
			const next: Decision = { ...d, submissionId: request.submissionId, submissionRevision: d.revision, submissionMode: request.mode,
				answer: response, answerRoute: route, status: cancelled || route === null ? "needs_review" : "submitted",
				reason: cancelled ? "user_deferred" : route === null ? "binding_unknown" : null,
				revision: d.revision + 1, updatedAt: new Date().toISOString() };
			this.db.query(`UPDATE decisions SET submission_id = ?, submission_revision = ?, submission_mode = ?, answer = ?, answer_route = ?,
				status = ?, reason = ?, revision = ?, updated_at = ? WHERE id = ?`)
				.run(next.submissionId, next.submissionRevision, next.submissionMode, JSON.stringify(response), route, next.status, next.reason, next.revision, next.updatedAt, id);
			return next;
		}).immediate();
	}

	/** Bug 511: the decision holds an answer that has not left the gateway: stored without a route, or in a work command not sent yet. */
	undeliveredAnswer(decision: Decision): boolean {
		return unsentAnswer(decision) || (decision.answerRoute === "follow_up_command" && decision.commandId !== null &&
			this.getWorkCommand(decision.commandId)?.delivery === "pending");
	}

	/** Bug 511: a submitted decision whose command waits for its owner says why; its status, route and command stay. */
	noteSubmittedDecision(id: string, expectedRevision: number, reason: string): Decision {
		return this.db.transaction(() => {
			const d = this.decisionAtRevision(id, expectedRevision);
			if (d.status !== "submitted") throw new DecisionStoreError("invalid_decision_transition", d);
			const next: Decision = { ...d, reason, revision: d.revision + 1, updatedAt: new Date().toISOString() };
			this.db.query("UPDATE decisions SET reason = ?, revision = ?, updated_at = ? WHERE id = ?").run(next.reason, next.revision, next.updatedAt, id);
			return next;
		}).immediate();
	}

	/** Storage transition only: receipt correlation and system-close authorization belong to the decision service. */
	transitionDecision(id: string, expectedRevision: number, transition: { readonly status: "delivered" | "needs_review" | "closed"; readonly reason: string; readonly commandId?: string }): Decision {
		if (!transition.reason) throw new DecisionStoreError("invalid_decision_transition");
		return this.db.transaction(() => {
			const d = this.decisionAtRevision(id, expectedRevision);
			if (d.status === "delivered" || d.status === "closed" ||
				(transition.status === "delivered" && (d.submissionId === null || d.answerRoute === null || (object(d.answer) && d.answer.cancelled === true))) ||
				(transition.commandId !== undefined && (d.answerRoute !== "follow_up_command" || (d.commandId !== null && d.commandId !== transition.commandId)))) {
				throw new DecisionStoreError("invalid_decision_transition", d);
			}
			const next: Decision = { ...d, status: transition.status, reason: transition.reason, commandId: transition.commandId ?? d.commandId,
				revision: d.revision + 1, updatedAt: new Date().toISOString() };
			this.db.query("UPDATE decisions SET status = ?, reason = ?, command_id = ?, revision = ?, updated_at = ? WHERE id = ?")
				.run(next.status, next.reason, next.commandId, next.revision, next.updatedAt, id);
			this.endInputWait(d.workId, `decision_${next.status}`, next.updatedAt);
			return next;
		}).immediate();
	}

	/**
	 * The last question the work waited on ended, so it is no longer waiting for input: the answer reached it, (bug 649) the card was
	 * deleted or closed, or (bug 847) its wait timed out. An answer or a recheck on its way still holds it. Only the work's next report or
	 * command set its status otherwise, and a stopped work sends none.
	 */
	private endInputWait(workId: string | null, reason: string, now: string): void {
		if (workId === null) return;
		this.db.query(`UPDATE work_items SET status = 'running', status_reason = ?, updated_at = ?
			WHERE id = ? AND status = 'waiting_input' AND NOT EXISTS (SELECT 1 FROM decisions WHERE work_id = ? AND (status = 'submitted' OR ${awaitedDecision}))`)
			.run(reason, now, workId, workId);
	}

	/**
	 * Closes an unresolved decision the user deleted from the inbox. The row, any earlier answer and the event log stay,
	 * so the audit record is kept; the inbox lists unresolved decisions only. An answer in transit cannot be deleted.
	 * A cancel for a live wait is sent by the caller after commit; any other cancel is queued here as a follow-up.
	 */
	dismissDecision(id: string, expectedRevision: number, liveBinding?: DecisionSubmission["liveBinding"]): DecisionDismissal {
		return this.db.transaction((): DecisionDismissal => {
			const d = this.getDecision(id);
			if (!d) throw new DecisionStoreError("decision_not_found");
			if (collaborationStageDecision(d)) throw new CollaborationStoreError("collaboration_stage_endpoint_required", 403);
			if (securityDecision(d)) throw new DecisionStoreError("security_endpoint_required");
			if (d.revision !== expectedRevision || d.status === "delivered" || d.status === "closed" || d.status === "submitted") {
				throw new DecisionStoreError("decision_conflict", d);
			}
			const work = d.workId === null ? null : this.getWork(d.workId);
			const now = new Date().toISOString();
			const hide = d.submissionId !== null || (d.workId !== null && (!work || terminalWork(work.status)));
			let commandId: string | null = null;
			let mainInputSeq: number | null = null;
			let route: DecisionRoute | null = null;
			if (hide) {
				this.db.query("UPDATE decisions SET status = 'closed', binding_state = 'closed', reason = 'user_dismissed', revision = revision + 1, updated_at = ? WHERE id = ?")
					.run(now, id);
			} else {
				if (d.bindingState === "live" && d.sourceSessionPath !== null &&
					liveBinding?.sourceSessionPath === d.sourceSessionPath && liveBinding.sourceRequestId === d.sourceRequestId) {
					route = "live_response";
				} else {
					route = "follow_up_command";
					const payload = {
						decision_id: d.id, decision_operation: "cancel", decision_revision: d.revision,
						method: d.method, question: commandQuestion(d),
						instructions: "The user deleted this question from the confirmation inbox without answering. Treat it as cancelled: do not wait for an answer and do not invent one. Continue without it if you can, otherwise stop, and report the actual outcome through the existing report path.",
					};
					if (work) {
						commandId = this.addWorkCommand(work.id, {
							kind: "instruct", requestKey: `decision-cancel:${d.id}`, sourceSessionPath: work.sessionPath, payload,
						}).id;
					} else {
						const input = this.acceptMainUser(d.ownerConv, {
							text: `ZGW_DECISION_COMMAND ${JSON.stringify(payload)}`,
							src: { channel: "web", adapter: "decision-inbox" }, trust: "owner",
							decision_id: d.id, decision_operation: "cancel",
						});
						mainInputSeq = input.seq;
						commandId = `main:${input.seq}`;
					}
				}
				this.db.query(`UPDATE decisions SET status = 'closed', binding_state = 'closed', reason = 'user_cancelled', answer = ?, answer_route = ?,
					command_id = ?, revision = revision + 1, updated_at = ? WHERE id = ?`)
					.run(JSON.stringify({ cancelled: true }), route, commandId, now, id);
			}
			this.endInputWait(d.workId, "decision_closed", now);
			// Improvement 477: a schedule proposal whose card is deleted ends with it, so no open proposal outlives its card.
			this.db.query("UPDATE scheduled_run_proposals SET state = 'rejected', reason = 'dismissed', updated_at = ? WHERE decision_id = ? AND state = 'open'").run(now, id);
			const mode = hide ? "hide" : "cancel";
			this.appendEvent(d.ownerConv, "decision.dismissed", { decisionId: id, expectedRevision, mode, route, commandId, mainInputSeq });
			return { decision: this.getDecision(id)!, mode, commandId, mainInputSeq };
		}).immediate();
	}

	/** Called only inside recordWorkUpdate's transaction. Permission/recheck ACKs are not answers. */
	private reconcileWorkDecisionReceipts(workId: string): void {
		this.reconcileNativePermissionReceipts(workId);
		this.reconcileWorkCommandReceipts(workId);
	}

	private reconcileWorkCommandReceipts(workId: string): void {
		const decisions = this.db.query<DecisionRow, [string]>(`SELECT ${decisionColumns} FROM decisions WHERE work_id = ?
			AND ${unresolvedDecisions} AND permission = 0 AND submission_mode IN ('answer', 'resume') AND submission_id IS NOT NULL
			AND answer_route = 'follow_up_command' AND command_id IS NOT NULL`).all(workId).map(toDecision);
		for (const decision of decisions) {
			const command = decision.commandId === null ? null : this.getWorkCommand(decision.commandId);
			const payload = command?.payload;
			if (!command || command.workId !== workId || command.kind !== "instruct" || command.delivery !== "accepted" || !object(payload) ||
				payload.decision_id !== decision.id || payload.decision_operation !== "answer" ||
				payload.decision_revision !== decision.submissionRevision || payload.submission_id !== decision.submissionId ||
				!isDeepStrictEqual(payload.response, decision.answer)) continue;
			this.transitionDecision(decision.id, decision.revision, { status: "delivered", reason: "command_receipt" });
		}
	}

	/** Titles of the decisions that wait for the user (the inbox badge: pending and needs_review), oldest first. */
	waitingDecisionTitles(): string[] {
		return this.db.query<{ payload: string }, []>(`SELECT payload FROM decisions WHERE ${unresolvedDecisions} AND status <> 'submitted' ORDER BY created_at, rowid`).all()
			.map((row) => {
				const payload: unknown = JSON.parse(row.payload);
				const title = object(payload) ? payload.title : null;
				return typeof title === "string" && title.trim() !== "" ? title : say(UNTITLED_QUESTION);
			});
	}

	decisionCounters(): DecisionCounters {
		const counts = this.db.query<{ status: DecisionStatus; count: number; required: number }, []>(`SELECT status, COUNT(*) AS count, SUM(required) AS required FROM decisions WHERE ${unresolvedDecisions} GROUP BY status`).all();
		return { pending: counts.find((c) => c.status === "pending")?.count ?? 0,
			submitted: counts.find((c) => c.status === "submitted")?.count ?? 0,
			needsReview: counts.find((c) => c.status === "needs_review")?.count ?? 0,
			unresolved: counts.reduce((sum, c) => sum + c.count, 0), required: counts.reduce((sum, c) => sum + c.required, 0) };
	}

	listDecisions(options: { readonly limit?: number; readonly cursor?: string } = {}): DecisionPage {
		const limit = Math.min(options.limit ?? 50, 200);
		if (!Number.isSafeInteger(limit) || limit < 1) throw new DecisionStoreError("invalid_decision_cursor");
		let cursor: { createdAt: string; id: string } | null = null;
		if (options.cursor !== undefined) {
			let value: unknown;
			try { value = JSON.parse(Buffer.from(options.cursor, "base64url").toString()); }
			catch (error) {
				if (error instanceof SyntaxError) throw new DecisionStoreError("invalid_decision_cursor");
				throw error;
			}
			if (!object(value) || typeof value.createdAt !== "string" || typeof value.id !== "string" || !value.createdAt || !value.id) throw new DecisionStoreError("invalid_decision_cursor");
			cursor = { createdAt: value.createdAt, id: value.id };
		}
		return this.db.transaction(() => {
			const rows = this.db.query<DecisionRow, [string | null, string | null, string | null, number]>(`SELECT ${decisionColumns} FROM decisions WHERE ${unresolvedDecisions}
				AND (? IS NULL OR (created_at, id) < (?, ?)) ORDER BY created_at DESC, id DESC LIMIT ?`)
				.all(cursor?.createdAt ?? null, cursor?.createdAt ?? null, cursor?.id ?? null, limit + 1);
			const decisions = rows.slice(0, limit).map(toDecision);
			const last = decisions.at(-1);
			return { decisions, counters: this.decisionCounters(), nextCursor: rows.length > limit && last
				? Buffer.from(JSON.stringify({ createdAt: last.createdAt, id: last.id })).toString("base64url") : null };
		})();
	}

	/** Called inside the schema transaction: both every imported row and the one-time marker roll back together. */
	private backfillDecisions(): void {
		if (this.getSetting("decisions_backfill_v1") !== null) return;
		const rows = this.db.query<Omit<StoredEvent, "data"> & { data: string }, []>("SELECT * FROM events WHERE type IN ('action.request','action.resolved') ORDER BY seq").all();
		const actions = new Map<string, { conv: string; alias: string | null; first: string; request?: StoredEvent; resolution?: StoredEvent }>();
		for (const row of rows) {
			const event: StoredEvent = { ...row, data: JSON.parse(row.data) };
			const alias = object(event.data) && typeof event.data.actionId === "string" && event.data.actionId ? event.data.actionId : null;
			const key = JSON.stringify([row.conv, alias ?? row.seq]);
			const action = actions.get(key) ?? { conv: row.conv, alias, first: row.ts };
			if (row.type === "action.request") action.request = event;
			else action.resolution = event;
			actions.set(key, action);
		}
		for (const action of actions.values()) {
			const payload = action.request?.data ?? { legacyResolution: action.resolution?.data };
			const request = object(payload) ? payload : {};
			const resolution = object(action.resolution?.data) ? action.resolution.data : {};
			const answer = object(resolution.answer) ? resolution.answer : null;
			const method: DecisionMethod = request.method === "select" || request.method === "confirm" || request.method === "input" || request.method === "editor" || request.method === "question" ? request.method : "unknown";
			const originalComplete = action.alias !== null && action.request !== undefined && method !== "unknown" &&
				(method !== "select" || (Array.isArray(request.options) && request.options.every((option: unknown) => typeof option === "string"))) &&
				(method === "question" ? Array.isArray(request.questions) && request.questions.length > 0 && request.questions.every((q: unknown) => object(q) &&
					typeof q.question === "string" && typeof q.id === "string" && Array.isArray(q.options) &&
					q.options.every((option: unknown) => object(option) && typeof option.label === "string")) : typeof request.title === "string");
			const complete = originalComplete && resolution.by === "user" && answer !== null &&
				(method === "question" ? answer.kind === "question" && (answer.outcome === "answered" || answer.outcome === undefined) : answer.kind === (method === "confirm" ? "confirm" : "value")) &&
				completeDecisionAnswer(method, payload, answer);
			const timeout = originalComplete && (resolution.by === "timeout" || answer?.outcome === "timed_out");
			const reason = complete ? "legacy_answered" : !originalComplete ? "legacy_missing_original" : timeout ? "timeout" :
				resolution.by === "cancelled" || answer?.kind === "cancel" || answer?.outcome === "cancelled" ? "legacy_cancelled" : action.resolution ? "legacy_partial_answer" : "legacy_unresolved";
			const event = action.request ?? action.resolution;
			if (!event) continue;
			this.insertDecision({ id: crypto.randomUUID(), revision: 1, ownerConv: action.conv, scope: `conv:${action.conv}`, workId: null,
				sourceSessionPath: null, sourceRequestId: action.alias === null ? `legacy-event:${action.conv}:${event.seq}` : `legacy:${action.conv}:${action.alias}`, sourceCommandSeq: null,
				legacyActionId: action.alias, method, permission: request.permission === true, required: request.permission === true || request.required !== false,
				payload, bindingState: complete ? "closed" : timeout ? "expired" : "unknown", deadlineAt: typeof request.deadlineAt === "number" ? request.deadlineAt : null,
				status: complete ? "delivered" : timeout ? "pending" : "needs_review", submissionId: null, submissionRevision: null, submissionMode: null,
				answer: resolution.answer ?? null, commandId: null, answerRoute: null, supersededBy: null, reason,
				createdAt: action.first, updatedAt: action.resolution?.ts ?? event.ts });
		}
		this.setSetting("decisions_backfill_v1", "complete");
	}

	snapshotTo(path: string): void {
		this.db.query("VACUUM INTO ?").run(path);
	}

	close(): void {
		// A late reply wake or flush after close must not read this database: nothing is left to publish and nobody is called.
		this.collaborationOutbox.clear();
		this.materializationOutbox.clear();
		this.onCollaborationEvents = null;
		this.db.close();
	}
}
