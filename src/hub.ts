import { scopedActionId, type DialogAnswer, type DialogGate, type DialogMethod, type DialogRequest, type DialogResolution } from "./approvals.ts";
import { GIT_GUARD_CLEARED, PERMISSION_WITHDRAWN, type DecisionOwner, type DecisionService } from "./decisions.ts";
import { judgeMainQuestion, openWorkQuestions } from "./main-question-guard.ts";
import { MAIN_WAITS_ANSWER_MS, MAIN_WAITS_HEARD_MS, MAIN_WAITS_RETRY_MAX_MS, MAIN_WAITS_RETRY_MS, MAIN_WAITS_RPC, MAIN_WAITS_UNKNOWN, MAIN_WAITS_WANTED } from "./main-waits.ts";
import { CACHE_WARM_RPC, cacheWarmPlan, hiddenAfter, PROMPT_CACHE_EVENT, promptCacheReport } from "./cache-warm.ts";
import type { SttProvider } from "./adapters/voice/stt.ts";
import { blockingCompaction, COMPACTION_FAILURE_KINDS, compactionOutcome, goesAgain, OmoCommandError, type CompactionFailureKind, type OmoEvent, type OmoStatus } from "./omo/client.ts";
import { GenerationUnavailableError, type OmoRpc, sessionPathRetryMs } from "./omo/generations.ts";
import { entryNotFound, readHistory } from "./omo/session-entries.ts";
import { ACCOUNTS_ATTENTION, type AccountsAttentionData, type ActionAnswerData, type ConversationActivity, type ConversationInfo, type Envelope, FORCE_AGENT_UNSUPPORTED, FORCE_BLOCKER_KINDS, ROTATION_HELD_MESSAGE, ROTATION_HELD_CODE, type ForceBlockerKind, type ForcePreview, type ForcePreviewItem, type MessageReference, PROTOCOL_VERSION, type SessionForceData, type Source, type TextReceipt, type Trust } from "./protocol.ts";
import type { AccountsStatus } from "./accounts/types.ts";
import { existsSync, readFileSync, statSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { mediaFile } from "./media.ts";
import { defaultSessionFile, sessionFileIn, storedSessionFile } from "./session-path.ts";
import { CLEANUP_MESSAGE, type UpdateCleanup } from "./update/cleanup.ts";
import { CLEANUP_LOOK, type CleanupLook } from "./update/cleanup-look.ts";
import { DecisionStoreError, heldGuard, releasedWorkQuestion, instructionDone, type Decision, type DecisionSubmission, type LedgerEntry, type LedgerEntryInput, type LedgerState, type MainInput, type MainInputSource, type Store, type StoredEvent, type WorkUpdate } from "./store.ts";
import { type TranscriptLog, toRecord } from "./transcript.ts";
import { MaintenanceError, nativeMaintenanceBlocker } from "./maintenance.ts";
import { answered } from "./work-recovery.ts";
import { isVersionCommand, VERSION_COMMAND } from "./version.ts";
import { isUsageCommand, USAGE_COMMAND } from "./usage.ts";
import { COMPACT_COMMAND, compactInstructions } from "./compact.ts";
import {
	MessageReferenceError, quotedMemo, referencedInput, resolveMessageReferences, SendModeError, sendMode, sendModePrompt, startsWithSkillCommand, withContext, type SendMode,
} from "./message-references.ts";
import type { AttachmentService } from "./attachments/service.ts";
import { AttachmentStoreError, type AttachmentMetadata } from "./attachments/types.ts";
import { readProfile } from "./profile.ts";
import { countFindings, type MessageGuard, type SecurityChecker, type SecurityFinding } from "./security-check.ts";
import { SecurityRuntimeError, type SecurityReceipt } from "./security-allow.ts";
import { nativeReplyEntry, type NativeReplyObserver } from "./reply-notifications.ts";
import { notificationHistory } from "./notification-history.ts";
import { messageTimestamp, nativeTurnStarted, nativeTurnStats, TURN_STARTED_EVENT, TURN_STATS_EVENT } from "./turn-stats.ts";
import { join } from "node:path";
import { mergeAgentDefinition, AgentDefinitionError, type MergedAgentDefinition } from "./agent/definition.ts";
import { legacyToolScopes } from "./agent/definition.ts";
import type { AgentToolMigrationCard } from "./agent/tool-permissions.ts";
import { AgentFileStore } from "./agent/files.ts";
import { AGENTS_LOCKED } from "./agent/lock.ts";
import { INSTRUCTIONS_MISSING } from "./agent-request-rules.ts";
import { settingsRefusalFiles } from "./settings-refusal.ts";
import { AGENT_MODEL_LANE_UNSUPPORTED, AgentModelLaneError, agentModelLaneIn, agentModelLaneMessage, type RegisteredModel } from "./agent/model-lanes.ts";
import type { CollaborationLifecycle } from "./agent/collaboration-session.ts";
import { COLLABORATION_DEFINITE_REFUSALS, CollaborationStoreError, collaborationNever } from "./agent/collaboration-types.ts";
import { type Language, say, serverLanguage, type Text, textIn } from "./server-text.ts";
import { requestedThinkingLevel, sessionFileThinkingLevel, sessionThinkingLevel } from "./thinking-scope.ts";
import { createSecretKey, randomBytes, randomUUID, type KeyObject } from "node:crypto";
import { ManagedCallError, verifyManagedCall, type ManagedCallBinding, type ManagedCallBindingResolver, type ManagedCallIdentity, type VerifiedManagedCall } from "./agent/managed-call.ts";
import type { ManagedSession } from "./attachments/managed-binding.ts";
import { AgentToolPermissionError, type AgentAccessView, type AgentToolGrantRow, type AgentToolRequestInput, type AgentToolRequestRecord } from "./agent/tool-permissions.ts";
import { agentToolOperationId, bindingContext, boundEngineCommand, engineBinding, engineCommands, grantedOperations, policyApplication, pushSessionPolicy, type EngineBinding } from "./agent/tool-delivery.ts";
import type { PolicyApplication } from "./agent/tool-permission-types.ts";
import { policyExclusion } from "./agent/tool-catalog.ts";
import { maintenanceAuth } from "./maintenance.ts";
import { messageReceiptId, originalInput, originalInputProtected, SUMMARY_DAMAGED } from "./engine/original-input.ts";
import { idleProviderRetry, PROVIDER_RETRY_RPC, ProviderRetryQueue, providerRetry, sameProviderRetry, type ProviderRetry } from "./engine/provider-retry.ts";
import { testCrashPoint } from "./test-crash.ts";
import { ownedStopReceipt } from "./work-watch.ts";
import { EVAL_CELL_NOTICE, stopSession as stopEngineSession } from "./engine/owned-execution.ts";
import { redact } from "./redact.ts";
import { USER_NOTES_PAGE, userNotesForMain, type UserNote } from "./work-user.ts";
import { GIT_GUARD_ANSWER_RPC, takeGuardAllow, takeHeldCard, type GuardAllow } from "./security/git-guard.ts";

/** Bug 718: the engine did not answer in time what the message line asked it. */
class EngineAnswerTimeout extends Error {}

class AgentSessionError extends Error {
	constructor() {
		super("agent_definition_invalid");
	}
}

export type Broadcast = (envelope: Envelope) => void;

export interface HistoryQuery {
	before?: number;
	after?: number;
	limit?: number;
}

/** `hasMore`: whether older events exist before this page (null for a resume page, which says nothing about that). */
export interface HistoryPage {
	mode: "latest" | "before" | "after";
	events: Envelope[];
	hasMore: boolean | null;
	reset?: true;
	/** Bug 880: the answer being written, as far as its deltas went out. A client puts it in place of what it has of this item. */
	live?: { itemId: string; text: string };
}

const HISTORY_PAGE = 100;
const HISTORY_MAX_PAGE = 500;
const HISTORY_MAX_RESUME = 1000;

export interface HubOptions {
	replies?: NativeReplyObserver;
	agents?: AgentFileStore;
	cwd: string;
	sessionDir: string;
	permissionPreset: string;
	sttLanguage: string;
	questionGraceMs?: number;
	/** Bound for each receipt/history phase; the complete decision is at most twice this bound. */
	workNotificationAckMs?: number;
	/** Bugs 718 and 720: the limits of the owner's message line (MESSAGE_ANSWER_LIMIT_MS and the constants after it). */
	messageLine?: { readonly answerMs?: number; readonly missingMs?: number; readonly prepareMs?: number; readonly summaryCheckMs?: number };
	transcript?: TranscriptLog;
	/** Where attached images live (`dir`, as this process sees it) and the same folder's path on the Mac, for the agent. */
	media?: { dir: string; hostDir?: string };
	now?: () => number;
	rotation?: {
		maxAgeMs?: number; idleMs?: number; forceMaxBytes?: number; forceUpdateCompactions?: number; freshSessionCompactionFailures?: number;
		/** Work 6f7ef2d9: the forced new session's wait for background work and its retry interval; timers are injectable for tests. */
		takeoverWaitMs?: number; takeoverPollMs?: number;
		setTimeout?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
		clearTimeout?: (timer: ReturnType<typeof setTimeout>) => void;
	};
	/** Bug 997: the wait before a work report that did not reach main is tried again; the timer is injectable for deterministic tests. */
	reportRetry?: {
		setTimeout?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
		clearTimeout?: (timer: ReturnType<typeof setTimeout>) => void;
	};
	/** Bug 1001: whether an update takes this session to the next engine, so an engine still holds it that is not the active one. */
	moving?: (sessionId: string) => boolean;
	/** Bug 1001: the wait before a look whether the next engine goes on with a moved turn; the timer is injectable for deterministic tests. */
	handover?: {
		setTimeout?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
		clearTimeout?: (timer: ReturnType<typeof setTimeout>) => void;
	};
	/** Bug 152: bounded native ownership reconciliation; timers are injectable for deterministic tests. */
	closeRecovery?: {
		intervalMs?: number;
		maxAttempts?: number;
		timeoutMs?: number;
		setTimeout?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
		clearTimeout?: (timer: ReturnType<typeof setTimeout>) => void;
	};
	/** Answers `/version` as a notice; the command never reaches omo. */
	versionReport?: () => Promise<string>;
	/** Answers `/usage` (model account usage) as a notice; the command never reaches omo. */
	usageReport?: () => Promise<string>;
	/** Improvement 165: the security check of user text; a finding keeps the text from omo and the store. */
	guard?: Pick<MessageGuard, "check" | "hold" | "existing">;
	/** Selected host documents; absent when this gateway has no attachment service wired. */
	documents?: AttachmentService;
	/** 294: agent session binding for /internal/agent-tools/*; `ready` runs after a bind so held grants are delivered. */
	agentTools?: { readonly bindings: AgentToolBindings; readonly ready?: (convId: string) => void };
	/**
	 * The user picked "allow and proceed" on a git security card: keep its values in the allow list for the repository check.
	 * Runs before the answer goes to the engine, so the retried git already reads them. Main's answer can be sent again (improvement
	 * 822), so keeping the same values twice must change nothing.
	 */
	gitGuardAllow?: (values: GuardAllow["values"], actionId: string) => void;
	/** Improvement 592 (src/agent/lock.ts): refuse new messages to agent conversations and their manual new session. */
	agentsLocked?: boolean;
	/** Work 0f5a41be: keeps main's prompt cache while a work of the conversation runs; absent, it is not kept. */
	cacheWarm?: {
		running(convId: string): boolean;
		/** Replaces the lifetime the engine told. */
		readonly lifetimeMs?: number;
		setTimeout?(callback: () => void, ms: number): ReturnType<typeof setTimeout>;
	};
	/** Improvement 700: whose path rules decide what a session file is; this computer's when absent. */
	platform?: string;
	/** Work 3733c3bb: the cleanup notice after an update, asked after each turn of main while an item waits. */
	cleanup?: Pick<UpdateCleanup, "waiting" | "turnEnded">;
}

/** Anthropic rejects images over 5 MB; bigger attachments reach the agent as a file path only. */
const PROMPT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const MAX_ATTACHMENTS = 4;

const COMPACTION_RECOVERY = {
	invalid_model: { action: "settings", message: { en: "Check the summary model setting or change compaction.model to auto, then try again.", ko: "요약 모델 설정을 확인하거나 compaction.model을 auto로 바꾼 뒤 다시 진행해 주세요." } },
	auth_missing: { action: "login", message: { en: "Sign in to the provider used for summaries in Settings > Model accounts, then try again.", ko: "설정 > 모델 계정에서 요약에 사용하는 제공자에 로그인한 뒤 다시 진행해 주세요." } },
	auth_expired: { action: "login", message: { en: "Sign in again to the provider used for summaries in Settings > Model accounts, then try again.", ko: "설정 > 모델 계정에서 요약에 사용하는 제공자에 다시 로그인한 뒤 다시 진행해 주세요." } },
	quota: { action: "quota", message: { en: "Try again after the provider's usage limit resets.", ko: "제공자의 사용 한도가 복구된 뒤 다시 진행해 주세요." } },
	org_denied: { action: "account", message: { en: "Check the provider account and its organization permissions, then try again.", ko: "해당 제공자의 계정과 조직 권한을 확인한 뒤 다시 진행해 주세요." } },
	model_unavailable: { action: "settings", message: { en: "Check that the summary model is available and its settings are correct, then try again.", ko: "요약 모델의 사용 가능 여부와 설정을 확인한 뒤 다시 진행해 주세요." } },
	refused: { action: "retry", message: { en: "The provider refused the summary. Fix the cause, then try again.", ko: "제공자가 요약을 거절했습니다. 원인을 해결한 뒤 다시 진행해 주세요." } },
	timeout: { action: "retry", message: { en: "The summary request timed out. Fix the cause, then try again.", ko: "요약 요청 시간이 초과됐습니다. 원인을 해결한 뒤 다시 진행해 주세요." } },
	incomplete: { action: "retry", message: { en: "The summary response was incomplete. Fix the cause, then try again.", ko: "요약 응답이 완전하지 않습니다. 원인을 해결한 뒤 다시 진행해 주세요." } },
	empty: { action: "retry", message: { en: "The summary response was empty. Fix the cause, then try again.", ko: "요약 응답이 비어 있습니다. 원인을 해결한 뒤 다시 진행해 주세요." } },
	context_budget: { action: "retry", message: { en: "The summary does not fit the chat model's input limit. Fix the cause, then try again.", ko: "요약 결과가 대화 모델의 입력 한도에 맞지 않습니다. 원인을 해결한 뒤 다시 진행해 주세요." } },
	stale: { action: "retry", message: { en: "The conversation changed during the summary. Try again from the latest conversation.", ko: "요약 중 대화가 바뀌었습니다. 최신 대화에서 다시 진행해 주세요." } },
	provider: { action: "retry", message: { en: "Fix the cause, then try again.", ko: "원인을 해결한 뒤 다시 진행해 주세요." } },
	account_blocked: { action: "account", message: { en: "The summary provider's account pool did not send the request. It is not confirmed whether the cause is the usage limit or authentication. Check the account status or choose another model, then try again.", ko: "요약 공급자의 계정 묶음이 요청을 보내지 않았습니다. 원인이 사용 한도인지 인증인지는 확정되지 않았습니다. 계정 상태를 확인하거나 다른 모델을 고른 뒤 다시 진행해 주세요." } },
} as const satisfies Record<CompactionFailureKind, { readonly action: string; readonly message: Text }>;

/** Improvement 230: why a `/compact` was refused and what to do; a refused `/compact` is never queued. */
const COMPACT_REFUSED = {
	engine: { en: "The conversation was not summarized because the engine is not connected. Send /compact again after the connection returns.", ko: "엔진에 연결되지 않아 대화를 요약하지 않았습니다. 연결이 돌아온 뒤 /compact를 다시 보내 주세요." },
	session: { en: "The conversation was not summarized because the session is being switched. Send /compact again after the switch finishes.", ko: "세션을 교체하고 있어 대화를 요약하지 않았습니다. 교체가 끝난 뒤 /compact를 다시 보내 주세요." },
	compacting: { en: "The conversation is already being summarized. If needed, send /compact again after the summary finishes.", ko: "이미 대화를 요약하고 있습니다. 요약이 끝난 뒤 필요하면 /compact를 다시 보내 주세요." },
	retrying: { en: "The conversation was not summarized because a model request is being retried. Send /compact again after the retry finishes.", ko: "모델 요청을 재시도하고 있어 대화를 요약하지 않았습니다. 재시도가 끝난 뒤 /compact를 다시 보내 주세요." },
	answering: { en: "The conversation was not summarized because an answer is in progress. Send /compact again after the answer finishes.", ko: "답변이 진행 중이라 대화를 요약하지 않았습니다. 답변이 끝난 뒤 /compact를 다시 보내 주세요." },
} as const satisfies Record<string, Text>;
/** A compaction failure notice: what failed, then the recovery text of COMPACTION_RECOVERY. */
const COMPACTION_FAILED: Text = { en: "Could not summarize the conversation. The earlier content was kept. {recovery}",
	ko: "대화 요약에 실패했습니다. 이전 내용은 유지했습니다. {recovery}" };
/** Improvement 230: the engine refused `/compact` and no terminal compaction event reported it. */
function compactNotReported(): string {
	return say(COMPACTION_FAILED, { recovery: say(COMPACTION_RECOVERY.provider.message) });
}

/** Bug 223: the longest provider error a compaction failure log line keeps, after its sensitive values are removed. */
export const COMPACTION_ERROR_MAX_CHARS = 512;

/**
 * Bug 223: the provider's own error text with every value the repository security check finds (tokens, keys,
 * credentials, home paths, e-mail, internal addresses, device ids) replaced by [redacted], on one line, at most
 * COMPACTION_ERROR_MAX_CHARS. The cause wording stays. Values are found before the text is cut.
 */
export function sanitizeProviderError(text: unknown, checker: Pick<SecurityChecker, "runtimeOccurrences">): string | null {
	if (typeof text !== "string") return null;
	const flat = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
	if (!flat) return null;
	const kept = redact(flat, checker);
	return kept.length > COMPACTION_ERROR_MAX_CHARS ? `${kept.slice(0, COMPACTION_ERROR_MAX_CHARS)}…` : kept;
}

/**
 * Bug 223: the fields of one gateway log line per failed blocking compaction. A provider/model the engine did not list
 * or a malformed number never reaches the log. The provider error is kept only through sanitizeProviderError;
 * errorMessage and other free text are never read.
 */
export function compactionFailureLog(failureKind: CompactionFailureKind, failure: unknown, knownModels: ReadonlySet<string>,
	sanitize: (text: unknown) => string | null = () => null): Record<string, unknown> {
	const fields = typeof failure === "object" && failure !== null ? failure as Record<string, unknown> : {};
	const provider = typeof fields.provider === "string" ? fields.provider : "";
	const model = typeof fields.model === "string" ? fields.model : "";
	const listed = knownModels.has(`${provider}/${model}`);
	const tokens = fields.inputTokens;
	const retryAt = fields.retryAt;
	return {
		failureKind,
		provider: listed ? provider : "unknown",
		model: listed ? model : "unknown",
		error: sanitize(fields.error) ?? "unknown",
		inputTokens: typeof tokens === "number" && Number.isSafeInteger(tokens) && tokens >= 0 ? tokens : "unknown",
		inputTokensSource: fields.inputTokensSource === "estimate" || fields.inputTokensSource === "provider" ? fields.inputTokensSource : "unknown",
		requestSent: typeof fields.requestSent === "boolean" ? fields.requestSent : "unknown",
		...(typeof retryAt === "number" && Number.isSafeInteger(retryAt) && retryAt > 0 && retryAt < 8.64e15
			? { retryAt: new Date(retryAt).toISOString() } : {}),
	};
}

export type RotationReason = "manual" | "manual_force" | "age" | "compaction_failed" | ForcedRotationReason;
/** Bug 72 proposal 4: limits that rotate a session even with works, updates, decisions or questions open. */
export type ForcedRotationReason = "size" | "compactions";

/**
 * Bug 72 proposal 4: the session file size and the update compactions (each after a session's first) that force a rotation;
 * then the session age and the quiet time of the age rotation. Work 6f7ef2d9 (user decision 2026-12-18) lowered them from
 * fifty MB, ten compactions, six hours and twenty minutes, so a main session stays small and a new one starts sooner.
 */
export const FORCE_ROTATE_MAX_BYTES = 20 * 1024 * 1024;
export const FORCE_ROTATE_UPDATE_COMPACTIONS = 5;
const ROTATE_MAX_AGE_MS = 3 * 60 * 60 * 1000;
const ROTATE_IDLE_MS = 10 * 60 * 1000;
/**
 * Work 6f7ef2d9: how long a forced new session waits for background work that ends with the old session (detached eval
 * cells, background terminals, in-process children, tool calls without a result) before it closes the session anyway. A
 * detached cell's own run budget is five minutes by default (engine-behavior.md E10), so a default cell has ended by then.
 */
export const TAKEOVER_WAIT_MS = 5 * 60 * 1000;
/** Work 6f7ef2d9: how often a scheduled forced new session checks again while something holds it. */
export const TAKEOVER_POLL_MS = 5_000;
const TAKEOVER_READINESS = "zgw.continuity_readiness_takeover";
const NATIVE_BUSY: ReadonlySet<string> = new Set(["native_run", "native_queue", "native_compaction"]);
/** The plain readiness reasons the New session card names directly (host/omo-bridge/continuity-control.ts durableReadiness). */
const PLAIN_REASON_KIND: Readonly<Record<string, ForceBlockerKind>> = { unfinished_goal: "goal", unfinished_todo: "todo", tool_result_unresolved: "tool_calls" };
/** The errors after which a scheduled forced new session tries again; any other error ends it as failed. */
const TAKEOVER_RETRY: ReadonlySet<string> = new Set(["turn_running", "session_native_busy", "takeover_waiting", "maintenance_held"]);
const TAKEOVER_CHILD_MESSAGE = "Your parent main session was replaced by a new session (the user forced a new session). Keep working on your current task. " +
	"Your results and completion notice now go to the new session. Do not redo steps you already finished.";
const TAKEOVER_INSTRUCTION = "The gateway moved this conversation to this new session because the user forced a new session while work was in progress. " +
	"Read the handoff. Before you redo anything, check how far each unfinished item got (git log and status, files, task_send replies) and never " +
	"repeat a step whose effect already exists. Re-create the goal and todo items you still need, then continue the work. `reattached` lists the " +
	"cross-session task_send result for each subtask that keeps running.";
/** Bug 72: one log line when a conversation's session rotation stays held this long. */
export const ROTATION_HELD_LOG_MS = 6 * 60 * 60 * 1000;
/** A failed rotation of a conversation is tried again only after this long; the same failure is logged once. */
export const ROTATION_RETRY_MS = 30 * 60 * 1000;
/** Bug 72: completed turns that must carry an unconsumed user input before an idle native releases it from the turn. */
export const UNCONSUMED_INPUT_RELEASE_TURNS = 2;
/**
 * Bug 224: the engine's exact refusals of a prompt before accepting it while compaction is unfinished (RequiredCompactionError).
 * The RPC reply carries only the message (no errorCode), so each engine wording is matched exactly:
 * OMO 5.1.79 (senpi 2026.11.2-3 and later, changelog A27) and the 5.1.51 rollback engine.
 */
export const REQUIRED_COMPACTION_REFUSALS: ReadonlySet<string> = new Set([
	"Context remains above the compaction threshold because compaction did not complete. Retry the prompt to run compaction again, or start a new session.",
	"Context remains above the compaction threshold because compaction did not complete",
]);
/**
 * Bug 718: how long the line waits for the engine's answer to a written message before it asks what became of the message. Of 959
 * measured answers the slowest took 522 ms; an account at its limit first asks for its usage over the network, so there is room.
 */
export const MESSAGE_ANSWER_LIMIT_MS = 10_000;
/** Bug 718: how long a message that the engine did not answer and does not show anywhere holds the messages behind it. */
export const MESSAGE_MISSING_LIMIT_MS = 30_000;
/**
 * Bug 718: how long the engine may take over everything asked before a message is written. Longer than the answer limit, because past it
 * the message is given up and the owner has to send it again.
 */
export const MESSAGE_PREPARE_LIMIT_MS = 30_000;
/** Bug 720: how often the engine is asked whether its summary still runs, for an end event that never came. */
export const SUMMARY_CHECK_MS = 1_000;
/** Bug 224 (user decision 2026-10-29): failed compactions in a row of one session that open a fresh session. */
export const FRESH_SESSION_COMPACTION_FAILURES = 2;
/** Usage leak 6: the most unreported updates one work notification carries; matches zgw_work_list's page. */
const WORK_WAKE_UPDATES = 20;
/** Work 0f5a41be: the details one work notification carries, in characters. Main then acts on the reports without asking for them first. */
const WORK_WAKE_DETAILS = 40_000;

/** Bug 72: one condition that now holds a conversation's session rotation. */
export interface RotationBlocker {
	readonly kind: "session_close_unknown" | "main_turn" | "work" | "work_update" | "dialog" | "question" | "decision";
	readonly id?: string;
	readonly workId?: string;
	readonly state?: string;
	readonly reason?: string;
}

export interface RotationStatus {
	readonly blocked: boolean;
	/** First sweep that found it held in this gateway run; null when not held or not yet swept. */
	readonly blockedSince: string | null;
	readonly blockers: readonly RotationBlocker[];
	readonly closeRecovery?: { readonly state: "recovering" | "exhausted"; readonly attempts: number; readonly maxAttempts: number };
	/** Work 6f7ef2d9: a scheduled forced new session. */
	readonly takeover?: { readonly requestedAt: string; readonly waitUntil: string | null; readonly waiting: readonly string[] };
}

/** Work 6f7ef2d9: what a forced new session carries over and stops (the bridge's zgw.continuity_readiness_takeover answer). */
interface TakeoverCarry {
	readonly goal: ForcePreview["carry"]["goal"];
	readonly todos: ForcePreview["carry"]["todos"];
	readonly children: readonly ForcePreviewItem[];
	readonly cut: ForcePreview["cut"];
	readonly unknown: readonly string[];
}

const EMPTY_CARRY: TakeoverCarry = { goal: null, todos: [], children: [], cut: { cells: [], terminals: [], monitors: [], tools: [], inProcess: [], other: [] }, unknown: [] };

interface TakeoverReadiness {
	readonly version: unknown;
	readonly status: unknown;
	readonly reason: unknown;
	readonly waiting: readonly string[];
	readonly carry: TakeoverCarry;
}

/** Work 6f7ef2d9: one scheduled forced new session of a conversation, kept in this gateway run only. */
interface ForcedTakeover {
	readonly requestedAt: number;
	waitStartedAt: number | null;
	waiting: readonly string[];
	/** Set by the rotation that closed the old session: what it carried and the memo it stored. */
	rotated: { readonly carry: TakeoverCarry; readonly memo: string } | null;
	timer: ReturnType<typeof setTimeout> | null;
	flight: Promise<void> | null;
}

function carryItems(value: unknown): ForcePreviewItem[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((entry: unknown) => {
		if (typeof entry !== "object" || entry === null) return [];
		const item = entry as { id?: unknown; label?: unknown; startedAt?: unknown };
		if (typeof item.id !== "string") return [];
		return [{ id: item.id, ...(typeof item.label === "string" ? { label: item.label } : {}), ...(typeof item.startedAt === "string" ? { startedAt: item.startedAt } : {}) }];
	});
}

/** Reads the bridge's takeover answer; a missing or malformed part is empty, never trusted further. */
function readTakeoverReadiness(value: unknown): TakeoverReadiness {
	const answer = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
	const data = (typeof answer.carry === "object" && answer.carry !== null ? answer.carry : {}) as Record<string, unknown>;
	const cut = (typeof data.cut === "object" && data.cut !== null ? data.cut : {}) as Record<string, unknown>;
	const goal = (typeof data.goal === "object" && data.goal !== null ? data.goal : {}) as { objective?: unknown; status?: unknown };
	const list = (value: unknown) => (Array.isArray(value) ? value : []) as Record<string, unknown>[];
	const strings = (value: unknown) => (Array.isArray(value) ? value : []).filter((entry): entry is string => typeof entry === "string");
	return {
		version: answer.version, status: answer.status, reason: answer.reason,
		waiting: strings(answer.waiting),
		carry: {
			goal: typeof goal.objective === "string" ? { objective: goal.objective, status: typeof goal.status === "string" ? goal.status : "unknown" } : null,
			todos: list(data.todos).flatMap((todo) => todo !== null && typeof todo === "object" && typeof todo.content === "string"
				? [{ phase: typeof todo.phase === "string" ? todo.phase : "", content: todo.content, status: typeof todo.status === "string" ? todo.status : "unknown" }] : []),
			children: carryItems(data.children),
			cut: {
				cells: carryItems(cut.cells), terminals: carryItems(cut.terminals), monitors: carryItems(cut.monitors),
				tools: list(cut.tools).flatMap((tool) => tool !== null && typeof tool === "object" && typeof tool.id === "string" && typeof tool.name === "string"
					? [{ id: tool.id, name: tool.name, args: typeof tool.args === "string" ? tool.args : "" }] : []),
				inProcess: carryItems(cut.inProcess), other: carryItems(cut.other),
			},
			unknown: strings(data.unknown),
		},
	};
}

/** omo writes a new session file with its first entry; until then the session has no size. */
function sessionFileSize(path: string): number {
	try {
		return statSync(path).size;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0;
		throw error;
	}
}

function decisionTitle(payload: unknown): string {
	const data = payload as { title?: unknown; questions?: { question?: unknown }[] } | null;
	if (typeof data?.title === "string" && data.title) return data.title;
	const question = Array.isArray(data?.questions) ? data.questions[0]?.question : undefined;
	return typeof question === "string" ? question : "(제목 없음)";
}

function describeBlockers(blockers: readonly RotationBlocker[]): string {
	return blockers.map((b) => [b.kind, b.id, b.workId, b.state, b.reason].filter(Boolean).join(":")).join(", ");
}
const HANDOFF_MAX_CHARS = 8000;
const HANDOFF_LINE_CHARS = 600;
const CONTEXT_OVERFLOW = /prompt is too long|context overflow/i;
/** The engine capability of the managed session boundary: creation-time pending-deny, binding-fenced install and activate (agent isolation todo 2). */
const AGENT_AUTHORITY_CAPABILITY = "agent_tool_authority_binding";
/** ensureSession/prompt refusals that mean "the session is not ready now", not a dispatch failure. */
/** Operator decision q1 (todo 18): an agent's owner Stop marker, its lift, and the reason a waiting requester is told. */
const OWNER_STOP = "agent.owner_stop";
const OWNER_STOP_LIFTED = "agent.owner_stop.lifted";
const OWNER_STOPPED_REASON = "target_owner_stopped";
const DISPATCH_NOT_READY = new Set(["omo_not_ready", "stale_open_session", "session_rotating", "omo_owner_not_ready", "agent_busy"]);
/** Every engine turn error for a Claude account that must sign in again starts so (anthropic-subscription sign-in-again.js:3,25). */
const ENGINE_SIGN_IN_ERROR = "authentication_failed: Claude sign-in ";
/**
 * Web onboarding todo 8: what the hub reads from the accounts service (src/accounts/service.ts) for the re-login notice. Its reads are
 * background reads; null means there was nothing to read on without opening the accounts session (follow-up 20), so the notice stays.
 */
export interface AccountsStatusSource {
	status(): Promise<AccountsStatus | null>;
}
const COMPACTION_REQUIRED_MESSAGE: Text = {
	en: "The engine did not receive this message because the conversation summary did not finish. The message stays in the history and will not be sent again automatically. Fix the cause of the summary failure or press 'New session'.",
	ko: "대화 요약이 끝나지 않아 엔진이 이 메시지를 받지 않았습니다. 메시지는 기록에 남아 있고 자동으로 다시 보내지 않습니다. 요약 실패 원인을 해결하거나 '새 세션'을 눌러 주세요.",
};

/** Improvement 253: fixed hub text people read in the chat (notices, errors, cancel reasons, labels), chosen by say() when made. */
export const HUB_TEXT = {
	newConversation: { en: "New conversation", ko: "새 대화" },
	instructionsMissing: { en: "This answer was stopped because your assistant's role, rules and memory could not be loaded. Send your message again.", ko: "역할, 규칙, 기억을 넣지 못해 이번 답을 멈췄습니다. 글을 다시 보내 주세요." },
	/** Work 0d5f1d7d: the engine sends no request with a stored summary whose copy of the user's words does not check out. */
	summaryDamaged: { en: "This conversation cannot go on because its saved summary is damaged. Your messages stay in the history. Press 'New session' to continue.",
		ko: "이 대화에 저장된 요약이 손상되어 이어 갈 수 없습니다. 지금까지의 글은 기록에 그대로 있습니다. '새 세션'을 눌러 이어서 이야기해 주세요." },
	/** Bug 749: the engine refused the open until the gateway stopped waiting for it (src/omo/generations.ts). `recover` sends the kept message. */
	notOpened: { en: "This conversation did not open in time, so your message has not been delivered. It stays here and is sent when the gateway connects to the engine again.",
		ko: "대화가 제때 열리지 않아 글을 전하지 못했습니다. 글은 여기에 남아 있고, 게이트웨이가 엔진에 다시 연결되면 보냅니다." },
	/** Web onboarding todo 8: replaces the engine's terminal command ("Run /login ...") in a sign-in turn error. */
	signInAgain: { en: "A model account needs a new sign-in. Sign in again in Settings > Model accounts.", ko: "모델 계정에 다시 로그인해야 합니다. 설정 > 모델 계정에서 다시 로그인해 주세요." },
	/** Work 0d5f1d7d: the engine refuses every tool call while a settings file does not load (src/settings-refusal.ts). */
	settingsRefused: { en: "Tools are blocked in this conversation: the settings file {file} could not be read. Until it is fixed, the assistant cannot read or change files or run commands. Correct the file or move it out of its folder. The conversation then usually picks up the change by itself; if tools are still blocked, press 'New session'.",
		ko: "설정 파일 {file}을 읽지 못해 이 대화의 도구가 모두 막혔습니다. 고칠 때까지 파일을 읽거나 바꾸거나 명령을 실행할 수 없습니다. 파일을 바로잡거나 다른 폴더로 옮겨 주세요. 그러면 대화가 보통 스스로 바뀐 파일을 다시 읽습니다. 그래도 도구가 막혀 있으면 '새 세션'을 눌러 주세요." },
	workSettingsRefused: { en: "The work \"{work}\" cannot use any tool, so it cannot report either: the settings file {file} could not be read. Correct the file or move it out of its folder. The work's session then usually picks up the change by itself and goes on at its next instruction.",
		ko: "설정 파일 {file}을 읽지 못해 '{work}' 작업이 도구를 하나도 쓸 수 없고, 보고도 할 수 없습니다. 파일을 바로잡거나 다른 폴더로 옮겨 주세요. 그러면 작업 세션이 보통 스스로 바뀐 파일을 다시 읽고 다음 지시부터 이어서 합니다." },
	engineDisconnected: { en: "The engine connection was lost.", ko: "엔진 연결이 끊겼습니다." },
	recoveryFailed: { en: "Could not recover the previous work: {error}", ko: "이전 작업 복구 실패: {error}" },
	closeChecking: { en: "Checking whether the session closed. The message will be delivered after the check.", ko: "세션 닫기 상태를 확인하고 있습니다. 메시지는 확인 후 전달합니다." },
	workNotifyFailed: { en: "Could not send the work result notification: {error}", ko: "작업 결과 알림 실패: {error}" },
	workReportsWaiting: { en: "The reports of your works still cannot reach main: {error}. They are kept, and the gateway goes on trying. If this stays, run `zigmini doctor` on the computer.",
		ko: "작업의 보고를 아직 main에 전하지 못하고 있습니다: {error}. 보고는 남아 있고, 게이트웨이가 계속 다시 시도합니다. 계속되면 컴퓨터에서 `zigmini doctor`로 점검하세요." },
	workReceiptUnknown: { en: "Could not confirm that the work result notification was received. The result record is kept.", ko: "작업 결과 알림의 수신을 확인하지 못했습니다. 결과 기록은 보존되어 있습니다." },
	workReconcileFailed: { en: "Could not check the work result notifications: {error}", ko: "작업 결과 알림 대조 실패: {error}" },
	inputQueued: { en: "The message is still in the engine queue. It will not be sent again automatically.", ko: "메시지가 엔진 대기열에 남아 있습니다. 자동 재전송하지 않습니다." },
	inputConsumptionUnknown: { en: "Could not confirm that the message was processed. The record is kept, and the message will not be sent again automatically.", ko: "메시지의 실행 소비를 확인하지 못했습니다. 기록을 보존하며 자동 재전송하지 않습니다." },
	queuedResumeFailed: { en: "Could not confirm that the queued input resumed: {error}", ko: "대기 입력 재개 확인 실패: {error}" },
	userInputReconcileFailed: { en: "Could not check the user input: {error}", ko: "사용자 입력 대조 실패: {error}" },
	sessionTransition: { en: "Switching session", ko: "세션 교체 중" },
	sessionRotated: { en: "Switched to a new engine session ({reason}). The chat history on the screen stays as it is, and the next message continues in the new session.{extra}",
		ko: "새 엔진 세션으로 교체했습니다 ({reason}). 화면의 대화 기록은 그대로이고, 다음 메시지부터 새 세션에서 이어집니다.{extra}" },
	rotatedAfterFailure: { en: " The previous session file was kept, and messages the engine did not receive will not be sent again automatically.", ko: " 이전 세션 파일은 그대로 남겨 두었고, 받지 못한 메시지는 자동으로 다시 보내지 않습니다." },
	closeResolved: { en: "Checked whether the session closed. Messages continue in the existing conversation.", ko: "세션 닫기 상태를 확인했습니다. 기존 대화에서 메시지 처리를 계속합니다." },
	thinkingLevelUnknown: { en: "The thinking level of the previous session was not found. The new session starts at the configured default level. Check the level with /efforts.",
		ko: "이전 세션의 추론 레벨을 찾지 못했습니다. 새 세션은 설정의 기본 레벨로 시작합니다. /efforts로 레벨을 확인하세요." },
	closeRecoveryExhausted: { en: "session_close_recovery_exhausted: {error}. The message is kept. Check the engine connection and the session list, then restart the gateway.",
		ko: "session_close_recovery_exhausted: {error}. 메시지는 보관 중입니다. 엔진 연결과 세션 목록을 확인한 뒤 게이트웨이를 다시 시작하세요." },
	rotationQuestionClosed: { en: "This question was closed by a session switch. If you answer it in the inbox, the answer goes to the new session.", ko: "세션 교체로 닫힌 질문입니다. 받은편지함에서 답하면 새 세션으로 전달됩니다." },
	continuityProtected: { en: "{message}. The same engine session is kept. Fix the cause, then send an instruction to continue. The earlier input will not be sent again automatically.",
		ko: "{message}. 같은 엔진 세션을 유지합니다. 원인을 해결한 뒤 계속할 지시를 보내 주세요. 이전 입력은 자동 재전송하지 않습니다." },
	userStopped: { en: "The user stopped the task.", ko: "사용자가 작업을 중단했습니다." },
	stopped: { en: "Stopped the task.", ko: "작업을 중단했습니다." },
	modelResponseError: { en: "Model response error", ko: "모델 응답 오류" },
	compactionStarted: { en: "Summarizing the conversation. Please wait until it finishes.", ko: "대화 내용을 요약하고 있습니다. 완료될 때까지 기다려 주세요." },
	compactionCancelled: { en: "Cancelled the conversation summary. The earlier content and the same session are kept. The earlier input will not be sent again automatically.",
		ko: "대화 요약을 취소했습니다. 이전 내용과 같은 세션을 유지합니다. 이전 입력은 자동으로 다시 보내지 않습니다." },
	compactionCompleted: { en: "Finished summarizing the conversation. Continuing in the same session.", ko: "대화 요약을 완료했습니다. 같은 세션에서 계속합니다." },
	turnEnded: { en: "The task finished.", ko: "작업이 끝났습니다." },
	permissionTitle: { en: "Permission request: {tool}", ko: "권한 요청: {tool}" },
	gitGuardAllowFailed: { en: "Could not keep the allowed values of the git security card in the allow list. The command proceeds this time only.",
		ko: "Git 보안검사 카드에서 허용한 값을 허용 목록에 넣지 못했습니다. 이번 명령만 진행합니다." },
	endedWhileOff: { en: "This question ended while the gateway was off.", ko: "게이트웨이가 꺼져 있던 동안 끝난 질문입니다." },
	reattached: { en: "The gateway reconnected and continues to receive the work in progress.{recovered}", ko: "게이트웨이가 다시 연결돼 진행 중인 작업을 이어서 받습니다.{recovered}" },
	sendReceiptUnknown: { en: "Could not confirm that the message was received after it was sent. To avoid running it twice, it will not be sent again automatically.",
		ko: "메시지 전송 이후 수신을 확인하지 못했습니다. 중복 실행을 피하기 위해 자동 재전송하지 않습니다." },
	messageUndelivered: { en: "The engine did not respond, so this message was not delivered and will not run. Send it again: \"{text}\"",
		ko: "엔진이 응답하지 않아 이 메시지를 전하지 못했습니다. 이 메시지는 실행되지 않으니 다시 보내 주세요: \"{text}\"" },
	recovered: { en: "Fetched the work results that finished while the gateway was off.{recovered}", ko: "게이트웨이가 꺼져 있던 동안 끝난 작업 결과를 가져왔습니다.{recovered}" },
	interrupted: { en: "The work was interrupted. It was continued automatically {tries} times but did not finish. Check it, then give the instruction again.",
		ko: "작업이 끊겨 자동으로 {tries}번 이어 보냈지만 끝나지 않았습니다. 확인 후 다시 지시해 주세요." },
	messageWaits: { en: "The update is moving this conversation to the new version. Your message is kept and is read right after the work that is running now. The update waits for a running tool for two minutes at most.",
		ko: "업데이트가 이 대화를 새 버전으로 옮기고 있습니다. 보낸 메시지는 보관했고, 지금 하는 일 바로 다음에 읽습니다. 업데이트는 돌고 있는 도구를 길어도 2분 기다립니다." },
	notContinued: { en: "The answer was cut off and could not be continued. Check what is already done, then give the instruction again.",
		ko: "답이 끊겼고 이어 가지 못했습니다. 어디까지 됐는지 확인한 뒤 다시 지시해 주세요." },
	autoContinue: { en: "Continuing the work a restart interrupted ({attempt}/{limit}).{recovered}", ko: "재시작으로 끊긴 작업을 이어서 진행합니다 ({attempt}/{limit}).{recovered}" },
	recoveredOne: { en: " Filled in 1 missed answer.", ko: " 놓친 답변 1개를 채웠습니다." },
	recoveredMany: { en: " Filled in {count} missed answers.", ko: " 놓친 답변 {count}개를 채웠습니다." },
	multiSelect: { en: " (multiple choices allowed)", ko: " (여러 개 선택 가능)" },
	questionUnreachable: { en: "The question window did not reach the web. Press Stop, then answer in the chat.", ko: "질문 창이 웹에 도착하지 않았습니다. 중단 버튼을 누른 뒤 채팅으로 답해 주세요." },
	collaborationRequestSent: { en: "Sent a collaboration request", ko: "협업 요청을 보냈습니다" },
	collaborationRequestReceived: { en: "Received a collaboration request", ko: "협업 요청을 받았습니다" },
	collaborationResultSent: { en: "Sent the collaboration result", ko: "협업 결과를 보냈습니다" },
	collaborationResultReceived: { en: "Received the collaboration result", ko: "협업 결과를 받았습니다" },
	collaborationEndedWithoutResult: { en: "The collaboration request ended without a result", ko: "협업 요청이 결과 없이 끝났습니다" },
	forceScheduled: { en: "Scheduled a forced new session. It starts when the running turn and any open confirmation or question end.",
		ko: "강제 새 세션을 예약했습니다. 진행 중인 차례와 열린 확인 창·질문이 끝나면 바꿉니다." },
	forceWaiting: { en: "Forced new session: waiting up to {minutes} min for background work to end ({items}). After that the old session closes and stops it.",
		ko: "강제 새 세션: 백그라운드 작업({items})이 끝나기를 최대 {minutes}분 기다립니다. 그 뒤 이전 세션을 닫고 그 작업을 멈춥니다." },
	forceFailed: { en: "The forced new session did not finish: {error}", ko: "강제 새 세션을 끝내지 못했습니다: {error}" },
	forceContinued: { en: "The new session got the handoff note and continues the work.", ko: "새 세션이 인계 메모를 받고 일을 이어서 합니다." },
	forceContinueFailed: { en: "Switched to the new session, but could not send it the handoff note: {error}. The note goes with your next message.",
		ko: "새 세션으로 바꿨지만 인계 메모를 보내지 못했습니다: {error}. 메모는 다음 메시지와 함께 갑니다." },
} as const satisfies Record<string, Text>;

/**
 * C-4 fallback for apps that do not know `message.collaboration`: one `notice {kind:"collaboration",requestId,direction,message}`
 * in the same conversation as each stored collaboration message (the web skips it next to its card). A result-less final
 * reply (`agent.collaboration.final_reply`) is the requester's reply too and names its final state and reason. Null for anything else.
 */
export function collaborationNotice(event: Pick<StoredEvent, "type" | "data">): { readonly kind: "collaboration"; readonly requestId: string; readonly direction: "request" | "reply"; readonly message: string } | null {
	const data = event.data;
	if (event.type === "agent.collaboration.final_reply" && typeof data === "object" && data !== null && "requestId" in data && typeof data.requestId === "string" &&
		"state" in data && typeof data.state === "string" && "reason" in data && typeof data.reason === "string") {
		return { kind: "collaboration", requestId: data.requestId, direction: "reply", message: `${say(HUB_TEXT.collaborationEndedWithoutResult)}: ${data.state} (${data.reason})` };
	}
	if (event.type !== "message.collaboration" || typeof data !== "object" || data === null || !("requestId" in data) || typeof data.requestId !== "string" ||
		!("direction" in data) || (data.direction !== "request" && data.direction !== "reply")) return null;
	const outgoing = "outgoing" in data && data.outgoing === true;
	const label = data.direction === "request" ? (outgoing ? HUB_TEXT.collaborationRequestSent : HUB_TEXT.collaborationRequestReceived)
		: (outgoing ? HUB_TEXT.collaborationResultSent : HUB_TEXT.collaborationResultReceived);
	const text = "text" in data && typeof data.text === "string" ? data.text.trim() : "";
	return { kind: "collaboration", requestId: data.requestId, direction: data.direction, message: text ? `${say(label)}: ${text}` : `${say(label)}.` };
}

/** Why a session was replaced. The user notice uses the UI language; the engine context keeps the Korean text. */
const ROTATION_REASON = {
	size: { en: "the session file reached {mb} MB", ko: "세션 파일이 {mb}MB에 닿음" },
	compactions: { en: "compaction ran {count} more times", ko: "압축이 {count}번 더 이어짐" },
	compaction_failed: { en: "the conversation summary failed {count} times in a row", ko: "대화 요약이 {count}번 연속 실패함" },
	manual: { en: "requested directly", ko: "직접 요청" },
	manual_force: { en: "forced by the user while work was in progress", ko: "사용자가 작업 중에 강제로 새 세션을 요청함" },
	age: { en: "the session passed {hours} hours and is idle", ko: "세션이 {hours}시간을 넘겨 쉬는 중" },
} as const satisfies Record<string, Text>;

/** The bridge's waiting kinds (zgw.continuity_readiness_takeover) as the user reads them in the wait notice. */
const TAKEOVER_WAIT_KIND: Record<string, Text> = {
	eval_cells: { en: "eval cells", ko: "eval 셀" },
	terminals: { en: "background terminals", ko: "백그라운드 터미널" },
	tool_calls: { en: "tool calls without a result", ko: "결과 없는 도구 호출" },
	in_process_children: { en: "subtasks inside the main session", ko: "main 안에서 도는 하위 작업" },
	// Bug 633: a category subtask that has not finished starting; the engine hands it over only after its start.
	child_launch: { en: "subtasks that are still starting", ko: "아직 시작 중인 하위 작업" },
	native_wake: { en: "other background work ({source})", ko: "다른 백그라운드 작업({source})" },
};

/**
 * The error frame data of a refused plain `conversation.rotate`. Work 6f7ef2d9 command 2: both held codes (a held turn, or the
 * engine-side checks) make the New session button ask the preview again and show the held card.
 */
export function rotateRefusal(error: unknown): { message: string; code?: string } {
	const reason = error instanceof Error ? error.message : String(error);
	if (reason === "turn_running") return { message: say(ROTATION_HELD_MESSAGE), code: "turn_running" };
	if (reason === AGENTS_LOCKED) return { message: AGENTS_LOCKED };
	if (reason === "session_native_busy" || reason.startsWith("session_ownership_unknown:")) return { message: String(error), code: ROTATION_HELD_CODE };
	return { message: String(error) };
}

function takeoverWaitLabel(kind: string, lang: Language): string {
	const [base, source = ""] = kind.split(/:(.*)/);
	const text = TAKEOVER_WAIT_KIND[base!];
	return text ? textIn(lang, text, { source }) : kind;
}

interface OpenResult {
	sessionId: string;
	streaming: boolean;
}

interface CloseRecovery {
	attempts: number;
	exhausted: boolean;
	timer?: ReturnType<typeof setTimeout>;
	flight?: Promise<void>;
	cancel?: () => void;
}

interface SessionRetirement {
	sessionId: string;
	sessionPath: string;
	from: string | null;
	reason: RotationReason;
	handoff: string;
	closeAcknowledged?: boolean;
	/** Bug 369: the retired session's level, read before close; absent in close records of older gateways. */
	thinkingLevel?: string;
}

export interface SlashCommand {
	name: string;
	description: string;
	source: string;
}

/** An agent session's skill report (zgw.agent_skills): the definition SHA and manifest digest it bound and each skill's state. */
export interface AgentSkillsReport {
	readonly state: "applied" | "not_ready" | "unknown";
	readonly appliedSha: string | null;
	readonly manifest: string | null;
	readonly items: readonly { readonly name: string; readonly state: string }[];
}

/**
 * T05/H-G02: the skills of a session's report that the agent's / menu lists and the session can run: states ready and missing_resource
 * of an applied report (missing_resource names declared files the skill runs without). The menu (allowedAgentCommands) and the runtime
 * answer (GET /api/agents/:id/runtime `skills.menu`, which the web editor shows) both use this one rule.
 */
export function menuSkillNames(report: AgentSkillsReport): string[] {
	return report.state === "applied" ? report.items.filter((entry) => entry.state === "ready" || entry.state === "missing_resource").map((entry) => entry.name) : [];
}

/** The agent extension's warning event (host/omo-bridge/agent-control.ts warn): `{ agentId, code, message, startup }`. */
export const AGENT_WARNING_EVENT = "zgw.agent_warning";
/**
 * F4-B3: the notice of a running agent session's warning, the same coded shape as the startup warnings the Hub emits at open, so the web
 * and the app can say a code (skill_missing_sdk:<name>) in plain words. A startup warning (that list) or a malformed event gives none.
 */
export function agentWarningNotice(data: unknown): { kind: "agent-warning"; level: "warning"; code: string; message: string } | null {
	if (typeof data !== "object" || data === null) return null;
	const { code, message, startup } = data as Record<string, unknown>;
	if (startup !== false || typeof code !== "string" || typeof message !== "string") return null;
	return { kind: "agent-warning", level: "warning", code, message };
}

/** An agent session's command list (D5): skill commands outside its `skills` allowlist are left out; other sources stay. */
export function allowedAgentCommands<T extends { readonly name: string; readonly source: string }>(commands: readonly T[], skills: ReadonlySet<string>): T[] {
	return commands.filter((command) => command.source !== "skill" || skills.has(command.name) || skills.has(command.name.replace(/^skill:/, "")));
}

interface WorkWake {
	input: StoredEvent;
	/** Releases a live receipt wait after reconciliation or connection loss. Absent after restart. */
	release?: () => void;
}

/** Bug 718: an accepted owner message in its conversation's line, with what its send needs (the checked image bytes included). */
interface LineMessage {
	readonly text: string;
	readonly options: {
		readonly images?: string[];
		readonly attachmentSnapshot?: { images: { type: "image"; data: string; mimeType: string }[]; note: string };
		readonly protectedPayload?: boolean;
		readonly documents?: readonly AttachmentMetadata[] | undefined;
		readonly originalText: string;
	};
	/** The latest send of this message, once the line reached it. */
	sending?: Promise<void>;
	/** Bug 1001: it waited for the next engine of a moved turn. That engine reads it after what it is writing, so the older answer comes first. */
	waited?: boolean;
}

/** Bug 1001: an update takes an open turn along. The old engine ends its run between two steps, and the next one goes on with the turn. */
interface Handover {
	/** Tool calls the old engine put in the background for the move. Main answers once it has read how they ended. */
	readonly cells: Set<string>;
	/** The owner pressed Stop: a run that goes on with this turn is stopped when it starts. */
	stopped: boolean;
	/** Main uses a tool on the next engine, so a message can be read between two steps of its work. */
	working: boolean;
	/** How often the session could not be opened again. */
	failures: number;
	timer: ReturnType<typeof setTimeout> | undefined;
}

/** Bug 718: a message the engine has not answered yet. `command`: it runs an engine command instead of reaching the model. */
interface WrittenMessage {
	readonly input: StoredEvent;
	readonly sessionId: string;
	readonly command: boolean;
}

/** What a send tells the line it stands in. */
interface LineSignals {
	written(message: WrittenMessage): void;
	/** The engine refused it unrun; it is unsent again (bug 720). */
	returned(): void;
	/** It was given up before it was written. */
	undelivered(): void;
}

/** Bug 720: a summary of this session during which the engine refuses messages. */
interface SessionSummary {
	readonly sessionId: string;
	timer: ReturnType<typeof setTimeout> | undefined;
}

/** Bug 997: the reports of this conversation's works did not reach it, `failures` times in a row. */
interface ReportRetry {
	failures: number;
	/** The reports the last try was for; a newer one is tried at once. */
	tried: ReadonlySet<string>;
	/** Main's session at that try, null when none could be opened. Another one is tried at once. */
	session: string | null;
	timer: ReturnType<typeof setTimeout> | null;
}

interface ConvRuntime {
	sessionId: string | null;
	summary: SessionSummary | null;
	/** Bug 718: `performance.now()` when the last summary ended; the wait for an engine answer counts from there. */
	summaryEndedAt: number;
	/**
	 * Bug 718: the notice (of a work or of an update) whose turn the engine is starting. A message that reaches engine 5.1.79 in that moment
	 * is not queued: it waits until the whole turn ended, and a later message, queued into the running turn, is read before it.
	 */
	wakeStarting: object | null;
	/** Bug 718: the prompts written to this session that the engine has not answered. */
	unanswered: Set<StoredEvent>;
	/** Bug 718: a queued input was not resumed because an older one is unanswered. */
	resumeHeld: boolean;
	/** Bug 718: ends the line's wait on a session that is gone; null while the line waits for nothing. */
	lineWait: (() => void) | null;
	/** Bug 718: messages that waited in the line when the owner pressed Stop; like one being prepared, each is sent and its turn stopped. */
	stopMessages: Set<number>;
	/** Todo 16 (F15): the file whose open this gateway refused for its identity; a rotation retires it without opening it again. */
	identityRefused?: string;
	/** Creation controls for this native session, never inferred from a later definition or model equality. */
	modelOrigin: ModelOrigin;
	opening: Promise<OpenResult> | null;
	running: boolean;
	run: number;
	rotating: boolean;
	/** How many replacements of its session began. */
	rotations: number;
	admitting: number;
	promptAdmissions: Set<() => void>;
	/** Agent isolation todo 18 (verifier F2): prompt admissions an owner Stop arrived during; each is stopped once its prompt was accepted. */
	stopAdmissions: Set<() => void>;
	clientInputIdentity: boolean;
	/** Bug 357: the session's state reported originalInputProtectionVersion 1, so prompts may carry `originalInput`. */
	originalInputProtection: boolean;
	atomicQueuedResume: boolean;
	/** Bug 719: the engine takes `interruptResponse`: the owner's message ends the answer being written and is read at once. */
	responseInterrupt: boolean;
	/** `open_session` state.sessionId: the session file's own identity, which survives reconnects. */
	durableId: string | null;
	/** BC1/BC2: the Hub's binding of this agent session's current open; its engine policy commands carry it (null until bound). */
	toolBinding?: EngineBinding | null;
	/** Current attachment-read binding of this native session. */
	documentIncarnation?: string;
	/** The host advertises document input and this session's gateway extension registered the resolver. */
	documentResolver?: boolean;
	waking: Promise<void> | null;
	wake: WorkWake | null;
	/** Work 0f5a41be: a cache keep-alive is on its way to the engine; its turn did not start yet. */
	warming: boolean;
	/** Work 0f5a41be: the turn that runs is a keep-alive: nothing of it is shown. */
	hidden: boolean;
	/** Work 0f5a41be: the bridge holds main's goal since the last keep-alive. */
	warmHold: boolean;
	notified: Set<string>;
	reportRetry: ReportRetry | null;
	rotationDone: Promise<void> | null;
	finishRotation: (() => void) | null;
	/** Bugs 988 and 1001: an update takes the open turn to the next engine. Null again once that turn ended, or its run was cut. */
	handedOver: Handover | null;
	/** Bug 988: a run without a turn here went on when the engine was lost. */
	cutRun: "own" | "hidden" | null;
	/** Bug 988: the engine was asked to go on with a cut answer and has not answered yet. */
	continuing: Promise<void> | null;
	/** Called when the run ends; for the new session that stopped it. */
	runEnded: (() => void) | null;
	itemId: string | null;
	itemText: string;
	/** Set only by the engine's structured start event; never inferred from arrival timing. */
	statsTurnId: string | null;
	statsMessageIndex: number;
}

interface ContentPart {
	type?: string;
	text?: string;
	thinking?: string;
}

interface SessionEntry {
	type?: string;
	id?: string;
	parentId?: string | null;
	timestamp?: string;
	customType?: string;
	data?: unknown;
	details?: { notification_id?: string };
	message?: { role?: string; content?: ContentPart[] | string; stopReason?: string; errorMessage?: string; clientInputId?: string };
}

interface EntriesResult {
	entries: SessionEntry[];
	leafId: string | null;
}

interface QuestionItem {
	id: string;
	header?: string;
	question: string;
	options: { label: string; description?: string }[];
	multiSelect?: boolean;
}

/** omo's `extension_ui_request{method:"question"}` frame (ask_user_question), also listed in open_session `state.pendingQuestions`. */
export interface ScopedQuestionFrame {
	id: string;
	toolCallId?: string;
	waitForAnswer?: boolean;
	questions: QuestionItem[];
	askedAtMs?: number;
	deadlineAtMs?: number;
}

interface QuestionCard {
	actionId: string;
	scope: string;
	conv: string;
	targetSessionPath: string;
	sourceRequestId: string;
	legacyActionId: string;
	method: "question";
	permission: false;
	title: string;
	detail: string;
	options: string[];
	questions: QuestionItem[];
	createdAt: number;
	deadlineAt: number | null;
}

/** The card of a decision the gateway keeps open without an engine's wait on it. */
type ReleasedCard = Omit<QuestionCard, "method"> & { decisionId: string; method: "question" | "select" };

function releasedCard(d: Decision): ReleasedCard {
	const payload = d.payload as { title?: unknown; detail?: unknown; options?: unknown; questions?: unknown };
	return {
		actionId: d.legacyActionId ?? scopedActionId(d.scope, d.sourceRequestId), scope: d.scope, conv: d.ownerConv,
		targetSessionPath: d.sourceSessionPath!, sourceRequestId: d.sourceRequestId, legacyActionId: d.sourceRequestId,
		method: d.method === "select" ? "select" : "question", permission: false, title: typeof payload.title === "string" ? payload.title : "",
		detail: typeof payload.detail === "string" ? payload.detail : "", options: Array.isArray(payload.options) ? payload.options as string[] : [],
		questions: Array.isArray(payload.questions) ? payload.questions as QuestionItem[] : [],
		createdAt: Date.parse(d.createdAt), deadlineAt: null, decisionId: d.id,
	};
}

export interface ScopedUiOwner {
	readonly conv: string;
	readonly scope: string;
	readonly sessionId: string;
	readonly sessionPath: string;
}

const QUESTION_OUTCOME_BY: Record<string, "user" | "timeout" | "cancelled"> = { answered: "user", "comment-submitted": "user", timed_out: "timeout", cancelled: "cancelled" };

const DIALOG_METHODS = new Set<DialogMethod>(["select", "confirm", "input", "editor"]);
const ASK_TOOL = /(^|__)ask_user_question$/;
const QUESTION_GRACE_MS = 4000;
/** The tool result main gets for a question the gateway kept open without pausing main (user rule 2026-10-19). */
export const MAIN_QUESTION_RELEASED =
	"ZGW_QUESTION_OPEN This note is from the gateway, not the user's answer. Main never pauses on a question: the gateway keeps this " +
	"question open in the user's inbox and returned at once. The user has not answered yet. The answer arrives later as a " +
	"ZGW_DECISION_COMMAND user message with the question and the response. Until then, do not take the action that depends on " +
	"this answer and do not ask it again; handle every other message as usual.";
/** Bug 236: the tool result a work gets for its required question when a newer instruction was queued behind it. */
export const WORK_QUESTION_RELEASED =
	"ZGW_QUESTION_OPEN This note is from the gateway, not the user's answer. A newer instruction arrived while this work waited " +
	"on this question, so the gateway ended the wait and kept the question open in the user's inbox. The user has not answered " +
	"yet. The answer arrives later as a ZGW_WORK_COMMAND with the question and the response. Until then, do not take the action " +
	"that depends on this answer and do not ask it again; handle the newer instruction and every other message as usual.";
const PERMISSION_PREFIX = "Permission required:";
/** Bug 997: a report that did not reach main is tried again after this long, then after twice as long each time, up to the maximum. */
const REPORT_RETRY_MS = 1000;
const REPORT_RETRY_MAX_MS = 60_000;
/** The failure in a row, about half a minute after the first, at which the owner is told what to do. */
const REPORT_RETRY_TELL = 6;
const AUTO_CONTINUE_LIMIT = 2;
/** Bug 988: the owner pressed Stop on the open turn. The engine may be gone at that moment, and then nothing else knows of it. */
const TURN_STOP = "main.turn.stop";
/** The hold senpi puts on a session whose run ended with the engine's process (INTERRUPTED_RUN_HOLD_KEY). */
const INTERRUPTED_RUN = "interrupted-run";
/** How long a new session waits for the end of the run it stopped. */
const CONTINUATION_STOP_MS = 10_000;
/**
 * Bug 1001: how long the gateway waits for the next engine's run of a moved turn. That engine starts it as it opens the session, so the wait
 * only ends a move that went wrong. A session that cannot be opened is tried this many times.
 */
const HANDOVER_LOOK_MS = 10_000;
const HANDOVER_OPENS = 3;
/** The states of an eval cell that has not ended. */
const LIVE_CELL: ReadonlySet<string> = new Set(["queued", "running", "detached"]);
/** The notice that a message waits for the next engine of a moved turn. */
const MESSAGE_WAITS = "message-waits-for-update";
const CONTINUE_PROMPT =
	"[게이트웨이 알림] 게이트웨이나 엔진이 재시작되면서 이전 작업이 중간에 끊겼습니다. 세션 기록에서 마지막으로 한 일을 확인하고, 이미 끝난 단계는 반복하지 말고 끊긴 지점부터 이어서 마무리해 주세요.";

/** A model as omo reports it (get_available_models / get_state); only the fields the gateway uses. */
interface OmoModel {
	provider: string;
	id: string;
	name?: string;
	api?: string;
}

export interface ModelChoice {
	provider: string;
	id: string;
	name: string;
	readonly agentUnavailable?: "agent_model_lane_unsupported";
}

export interface ModelInfo {
	current: ModelChoice | null;
	thinkingLevel: string | null;
	/** Main only. An older engine can still offer models without offering levels. */
	readonly thinkingLevels?: readonly string[];
	options: ModelChoice[];
	/** A chosen model senpi holds until the next send compacts the context enough for it; null when nothing waits. */
	pending: ModelChoice | null;
	readonly conv?: string;
	readonly source?: ModelOrigin["source"];
	readonly dedicated?: ModelChoice | null;
	/** Command21 q2: this conversation's own header choice, used instead of the global model for it alone. */
	readonly choice?: ModelChoice | null;
	readonly sessionActive?: boolean;
}

type ModelOrigin =
	| { readonly source: "global" | "conversation" | "unknown"; readonly dedicated: null }
	| { readonly source: "dedicated"; readonly dedicated: ModelChoice };

/** Parse the existing definition/applied model pair, not the session's current model value. */
function modelOrigin(model: unknown): ModelOrigin {
	if (model === null) return { source: "global", dedicated: null };
	if (typeof model !== "object" ||
		!("provider" in model) || typeof model.provider !== "string" || !model.provider.trim() ||
		!("modelId" in model) || typeof model.modelId !== "string" || !model.modelId.trim()) {
		return { source: "unknown", dedicated: null };
	}
	return { source: "dedicated", dedicated: { provider: model.provider, id: model.modelId, name: model.modelId } };
}

/** Command21 q3: without a usable applied record, a definition without a model means the session inherits global. */
function recordedOrigin(applied: unknown, definitionModel: unknown): ModelOrigin {
	const recorded = typeof applied === "object" && applied !== null && !("mixed" in applied) && "model" in applied
		? modelOrigin(applied.model) : null;
	if (recorded && recorded.source !== "unknown") return recorded;
	return definitionModel === null ? { source: "global", dedicated: null } : { source: "unknown", dedicated: null };
}

function parseModelSetting(raw: string | null): { provider: string; modelId: string } | null {
	if (!raw) return null;
	try {
		const v = JSON.parse(raw) as { provider?: unknown; modelId?: unknown };
		return typeof v.provider === "string" && typeof v.modelId === "string" ? { provider: v.provider, modelId: v.modelId } : null;
	} catch {
		return null;
	}
}

/** The model chosen from web/app, used by main and globally inheriting sessions. */
const MODEL_SETTING = "omo.model";
const LABELED_LEVELS = new Set(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);

async function availableThinkingLevels(omo: OmoRpc, sessionId: string): Promise<string[]> {
	const answer = await omo.command<{ levels?: unknown }>("get_available_thinking_levels", { sessionId }).catch(() => null);
	const levels: readonly unknown[] = Array.isArray(answer?.levels) ? answer.levels : [];
	return levels.filter((level): level is string => typeof level === "string" && LABELED_LEVELS.has(level));
}
/** Command21 q2: per-conversation header choices, keyed by conversation id. */
const CONVERSATION_MODEL_SETTING = "omo.model.conversation:";
/** F1: "follow global" picked while the session was closed; the next open applies the global model once, then drops it. */
const FOLLOW_GLOBAL_SETTING = "omo.model.followGlobal:";
/** D1-1: the engine's model registry (provider, id, api) as last read, kept so a gateway restart with no open session still judges by api. */
const MODEL_REGISTRY_SETTING = "omo.modelRegistry";

/**
 * D1-1: the kept registry as stored. An unreadable or wrongly shaped value counts as none kept, so ids decide as on a fresh install (the
 * engine still refuses the lane at its send) until the next live read rewrites it.
 */
function keptModelRegistry(text: string | null): readonly RegisteredModel[] {
	let value: unknown;
	try { value = JSON.parse(text ?? "[]"); } catch { return []; }
	return Array.isArray(value) && value.every(isRegisteredModel) ? value : [];
}

function isRegisteredModel(entry: unknown): entry is RegisteredModel {
	if (typeof entry !== "object" || entry === null) return false;
	const { provider, id, api } = entry as Record<string, unknown>;
	return typeof provider === "string" && typeof id === "string" && (api === undefined || typeof api === "string");
}
const DATED_MODEL_ID = /-\d{8}$/;

function modelChoice(m: OmoModel): ModelChoice {
	const unavailable = agentModelLaneIn(m, []);
	return { provider: m.provider, id: m.id, name: m.name || m.id, ...(unavailable ? { agentUnavailable: unavailable } : {}) };
}

/** omo's list without dated snapshots (claude-haiku-4-5-20251001) whose undated alias is also offered. */
export function modelOptions(models: OmoModel[]): ModelChoice[] {
	const ids = new Set(models.map((m) => `${m.provider}/${m.id}`));
	return models.filter((m) => !(DATED_MODEL_ID.test(m.id) && ids.has(`${m.provider}/${m.id.replace(DATED_MODEL_ID, "")}`))).map(modelChoice);
}

export class Hub {
	private collaboration: CollaborationLifecycle | undefined;
	private readonly collaborationFlights = new Map<string, Promise<void>>();
	private readonly settling = new Map<string, number>();
	private readonly collaborationGeneration = crypto.randomUUID();
	private readonly collaborationIncarnations = new Map<string, string>();
	private readonly runtime = new Map<string, ConvRuntime>();
	/**
	 * Work 0f5a41be: how many works will wake a conversation by themselves, and whether its open session still has to hear it.
	 * Bug 1024: also, by its scope, how many required questions of a work wait for the user.
	 */
	private readonly mainWaits = new Map<string, { works: number; pending: boolean; sending: boolean; failure: string | null; failures: number; retrying: boolean; readonly heard: (() => void)[] }>();
	private warmTimer: ReturnType<typeof setTimeout> | undefined;
	private reconnectProviderRetry = false;
	private mainProviderRetryStopped = false;
	private readonly providerRetries = new ProviderRetryQueue((_conv, at) => {
		if (at === null || at <= this.now()) return;
		const retryAt = new Date(at).toISOString();
		this.emit("main", "notice", { kind: "provider-retry", level: "info", retryAt,
			message: say({ en: "Provider limit. Retry at {time}", ko: "공급자 한도. {time}에 다시 시도" }, { time: retryAt }) });
	});
	private readonly deletingAgents = new Set<string>();
	private readonly sessionToConv = new Map<string, string>();
	/** Open ask_user_question cards by scope-qualified gateway action ID. omo owns their lifetime. */
	private readonly questions = new Map<string, QuestionCard>();
	private readonly rotationHeld = new Map<string, { since: number; logged: boolean }>();
	private readonly rotationFailures = new Map<string, { message: string; at: number }>();
	private readonly takeovers = new Map<string, ForcedTakeover>();
	private readonly closeRecoveries = new Map<string, CloseRecovery>();
	private readonly legacyQuestionHistoryAliases = new Map<string, string>();
	private readonly uiOwners = new Map<string, ScopedUiOwner>();
	private readonly uiSessionScopes = new Map<string, string>();
	/** ask_user_question calls whose card has not reached this connection yet, by tool call id. */
	private readonly askWatches = new Map<string, { conv: string; timer: ReturnType<typeof setTimeout> }>();
	/** Work 0d5f1d7d: per chat (a conversation, or `work:<id>`), the broken settings files it was told about. */
	private readonly settingsRefused = new Map<string, Set<string>>();
	/** Main questions whose native wait the gateway ended; their resolution event is not a user answer. */
	private readonly releasedQuestions = new Set<string>();
	/** Bug 368: main questions already returned once with the list of open work questions (conv + question text). */
	private readonly acknowledgedMainQuestions = new Set<string>();
	private omoStatus: OmoStatus = "disconnected";
	private omo: OmoRpc | null = null;
	private accounts: AccountsStatusSource | null = null;
	/** The last published accounts.attention; reads run one at a time so a slow read never overwrites a newer one. */
	private attention: AccountsAttentionData = { providers: [] };
	private attentionReads: Promise<void> = Promise.resolve();
	private counter = 0;
	private generation = 0;
	/** Bug 718: each conversation's line while it runs, and the messages in it by seq. */
	private readonly lines = new Map<string, Promise<void>>();
	private readonly lineMessages = new Map<number, LineMessage>();
	/** Counts native events received; a ledger read started at or after a caller's count saw what that caller saw. */
	private eventCount = 0;
	private readonly ledgerReads = new Map<string, { promise: Promise<void>; startedAt: number }>();
	private readonly ledgerNextReads = new Map<string, Promise<void>>();
	private ledgerRebuilds: Promise<void> = Promise.resolve();
	private admissions = 0;
	/** Bug 342: recoveries of the works that run now. They hold maintenance and no conversation. */
	private recoveries = 0;
	private decisions: DecisionService | null = null;
	private maintenanceId: string | null = null;
	private activityRevision = 0;
	private readonly activityProjection = new Map<string, ConversationActivity>();
	private readonly publishedActivityRevision = new Map<string, number>();
	private activityRecovering = true;
	private activityRecoveryGeneration = 0;
	private activityRecoveryFailedGeneration: number | null = null;

	constructor(
		private readonly store: Store,
		private readonly dialogs: DialogGate,
		private readonly stt: SttProvider,
		private readonly options: HubOptions,
		private readonly broadcast: Broadcast,
	) {
		if (!store.getConversation("main")) store.createConversation("main", "main");
		this.maintenanceId = store.getSetting("maintenance.owner") || null;
		// Todo 23 (F11): a transaction that queued a result-less final reply (revoke-all, Stop, a refusal) wakes its requester here, whichever
		// route or service made it final.
		store.onCollaborationEvents = () => store.finalRepliesQueued() ? this.wakeCollaborationReplies() : this.publishCollaborationEvents();
	}

	/**
	 * G19: a reply whose consumption the Store just proved (consumeMainInput) puts its result files in the receiving agent's knowledge as
	 * Collaboration copies, once, under that reply's own grant. Runs first in publishCollaborationEvents, which the Store's post-transaction
	 * flush reaches on both of its branches. A refused file is recorded by the artifact service; any other error is logged here, since this
	 * runs after the consuming transaction and must not stop the other collaboration events.
	 */
	private materializeCollaborationCopies(): void {
		const activations = this.store.takeAgentMaterializations();
		const lifecycle = this.collaboration;
		if (!lifecycle) return;
		for (const activationId of activations) {
			try { lifecycle.materialize(activationId); }
			catch (error) { console.error(`collaboration copy (${activationId}) failed: ${errorMessage(error)}`); }
		}
	}

	attachOmo(omo: OmoRpc): void {
		this.omo = omo;
	}

	/** Web onboarding todo 8: the accounts status (src/accounts/service.ts) the re-login notice is read from. */
	attachAccounts(accounts: AccountsStatusSource): void {
		this.accounts = accounts;
		if (this.omoStatus === "ready") this.refreshAttention();
	}

	/**
	 * Follow-up 20: a status read explicitly (a client's GET /api/accounts/status, the read after an account change this gateway made)
	 * updates the notice too; background reads no longer open the accounts session, so the notice follows these reads. It runs after
	 * the reads already started, so it is the last word.
	 */
	showAccountsStatus(status: AccountsStatus): void {
		this.attentionReads = this.attentionReads.then(() => this.publishAttention(status)).catch((error) => console.error(`accounts attention publish failed: ${errorMessage(error)}`));
	}

	/** The current re-login notice, after every status read already started has finished. */
	async accountsAttention(): Promise<AccountsAttentionData> {
		await this.attentionReads;
		return this.attention;
	}

	/**
	 * Improvement 423 candidates 2 and 3: re-read the accounts status and publish accounts.attention only when the providers that
	 * must sign in again changed, so repeats (every failed turn, every engine ready) keep one notice instead of adding one. A failed
	 * read keeps the last notice. Nothing waits on this, so no turn, automatic or not, is held by it.
	 */
	private refreshAttention(): void {
		this.attentionReads = this.attentionReads.then(async () => {
			const accounts = this.accounts;
			if (accounts === null) return;
			const status = await accounts.status();
			if (status !== null) this.publishAttention(status);
		}).catch((error) => console.error(`accounts attention read failed: ${errorMessage(error)}`));
	}

	private publishAttention(status: AccountsStatus): void {
		const providers = status.providers.filter((provider) => provider.state === "needs_attention")
			.map(({ id, name }) => ({ id, name, state: "needs_attention" as const }));
		if (isDeepStrictEqual(providers, this.attention.providers)) return;
		this.attention = { providers };
		this.emit("*", ACCOUNTS_ATTENTION, this.attention);
	}

	attachCollaboration(lifecycle: CollaborationLifecycle): void { this.collaboration = lifecycle; }

	checkCollaborationText(text: string): void {
		// Artifact/peer review is not an owner message closure. T7 owns that purpose-specific ingress.
		if (this.options.guard?.check([text])) throw new CollaborationStoreError("collaboration_security_review_required");
	}

	/** The finding kinds and counts of the texts a collaboration read would release; empty when the check passes or no guard is set. */
	collaborationFindings(texts: readonly string[]): SecurityFinding[] {
		return countFindings(this.options.guard?.check(texts) ?? []);
	}

	/** A security hold's decision changed outside the DecisionService (created, reviewed, settled, resumed): publish its decision.updated. */
	refreshDecisions(): void {
		this.decisions?.refresh();
	}

	/** Owner allow and the reader's settle both call this; whichever comes second queues the one reviewed read. */
	resumeArtifactReview(holdId: string): void {
		try {
			const hold = this.store.artifactSecurityHold(holdId), lifecycle = this.collaboration;
			if (!lifecycle || !hold || hold.state !== "allowed" || hold.answerSubmissionId === null || !hold.continuation.settledReceipt ||
				hold.continuation.resumeSubmissionId !== null) return;
			this.store.resumeArtifactRead({ holdId, expectedRevision: hold.revision, resumeSubmissionId: hold.answerSubmissionId, readOperationId: hold.readOperationId,
				scopeDigest: hold.scopeDigest, ownerPrincipalRef: hold.ownerPrincipalRef }, this.store.artifactReaderBinding(hold.readOperationId), lifecycle.artifactRead(hold));
			void this.dispatchCollaboration(hold.readScope.granteeConv);
		} finally {
			// The settle before this call and the resume itself both moved the hold's decision revision.
			this.decisions?.refresh();
		}
	}

	/** Internal 294 consumer. This is not an owner answer endpoint or an ordinary permission router. */
	acceptCollaborationPermission(outcome: import("./agent/collaboration-types.ts").CollaborationPermissionOutcome) {
		if (!this.collaboration) throw new CollaborationStoreError("authority_adapter_required", 503);
		const activation = this.collaboration.permission(outcome);
		if (!activation) {
			// Q1: a deny or cancel of a parked request ended that request; its requester is told, and nothing resumes.
			this.wakeCollaborationReplies();
			return null;
		}
		void this.dispatchCollaboration(activation.targetConv);
		return { activationId: activation.id, inputId: activation.inputId, state: activation.state };
	}

	/** A lease of an already-open native session; HTTP callers cannot open or select another conversation. */
	collaborationSession(convId: string) {
		const conv = this.store.listConversations(false).find(row => row.id === convId), rt = this.runtime.get(convId);
		const incarnation = this.collaborationIncarnations.get(convId);
		if (!conv || !conv.threadId || !rt?.sessionId || !rt.durableId || !incarnation ||
			this.omoStatus !== "ready" || rt.rotating || this.maintenanceId || this.deletingAgents.has(convId)) return null;
		const sessionId = rt.sessionId, durableId = rt.durableId, generation = this.generation;
		const ownerInputRevision = this.store.lastSeq(convId, "message.user");
		const current = () => this.omoStatus === "ready" && generation === this.generation && !rt.rotating &&
			!this.maintenanceId && rt.sessionId === sessionId && rt.durableId === durableId &&
			this.collaborationIncarnations.get(convId) === incarnation &&
			this.sessionToConv.get(sessionId) === convId && this.store.getConversation(convId)?.threadId === conv.threadId &&
			this.store.listConversations(false).some(row => row.id === convId && row.createdAt === conv.createdAt && row.agentId === conv.agentId) &&
			!this.deletingAgents.has(convId) && this.store.lastSeq(convId, "message.user") === ownerInputRevision;
		return { sessionId, durableId, sessionPath: conv.threadId, agentId: conv.agentId ?? null, incarnation,
			generation: `${this.collaborationGeneration}:${generation}`, ownerInputRevision,
			convEpoch: Date.parse(conv.createdAt), current,
			rpc: (type: string, params: Record<string, unknown> = {}): Promise<unknown> =>
				this.requireOmo().command(type, { ...params, sessionId }) };
	}

	/**
	 * A peer's tool call can reach HTTP before this Hub handles the input's user message_end frame. The caller has already
	 * authenticated the native consumption; record it from the same ledger evidence so the Store never refuses the call.
	 */
	async recordCollaborationConsumption(convId: string, inputId: string): Promise<void> {
		const sessionId = this.rt(convId).sessionId, generation = this.generation;
		const input = this.store.mainTurn(convId)?.inputs.find(row => (row.data as MainInput).input_id === inputId);
		if (!sessionId || !input || this.store.mainInputConsumed(input)) return;
		const data: MainInput = JSON.parse(JSON.stringify(input.data));
		if (data.origin !== "agent_collaboration" && data.origin !== "agent_tool_permission" &&
			(data.origin !== "collaboration_stage" || data.input_ref.activation_id === null)) return;
		const ledger = await this.currentLedger(convId, sessionId, generation);
		const entry = ledger && this.ledgerInputEntry(ledger, data);
		if (!ledger || !entry || generation !== this.generation) return;
		const consumed = this.store.consumeMainInput(input, { entry, durableId: ledger.durableId });
		if (consumed) this.publishStored(consumed);
	}

	/** Publish only the committed queued records; T6 owns subsequent dispatch and consumption. */
	collaborationQueued(requestId: string, cursors: ReadonlyMap<string, number>): void {
		for (const [conv, cursor] of cursors) for (const event of this.store.eventsOf(conv, ["message.collaboration", "agent.collaboration.status"], cursor)) {
			const data = event.data;
			if (typeof data === "object" && data !== null && "requestId" in data && data.requestId === requestId) {
				this.publishStored(event);
				this.noticeCollaboration(event);
			}
		}
		// The same admission may have moved the parent request (waiting_peer); its status goes out with the rest.
		this.publishCollaborationEvents();
		const request = this.store.getAgentRequest(requestId);
		if (request) void this.dispatchCollaboration(request.targetConv);
	}

	/**
	 * F3 D1: every stored collaboration event the Store queued since the last call reaches the open pages now, on the same
	 * frames their history replay uses (the requester's status changes and a result's two reply messages), so a page never
	 * has to reload to see a card finish, stop or wait for the owner. The receiving conversation stores no status of its
	 * own (its listing carries the state), so its open page gets the requester's status as a live frame that is not stored.
	 * Called at the Hub's own points and by the Store one microtask after any other transaction that queued events.
	 */
	publishCollaborationEvents(): void {
		this.materializeCollaborationCopies();
		for (const event of this.store.takeCollaborationEvents()) {
			this.publishStored(event);
			if (event.type !== "agent.collaboration.status") continue;
			const data = event.data;
			const request = typeof data === "object" && data !== null && "requestId" in data && typeof data.requestId === "string" ? this.store.getAgentRequest(data.requestId) : null;
			if (request && request.targetConv !== event.conv) this.emit(request.targetConv, "agent.collaboration.status", data, false);
		}
	}

	/** Asks the conversation's current extension to drain and seal the outputs listed by its frozen result execute. */
	async collaborationSnapshot(convId: string, call: { readonly requestId: string; readonly requestRevision: number; readonly operationKey: string;
		readonly bindingDigest: string; readonly paths: readonly string[] }): Promise<
		{ readonly ok: true; readonly files: readonly { readonly sealedName: string; readonly sha256: string; readonly bytes: number; readonly mediaType: string; readonly name: string }[] } |
		{ readonly ok: false; readonly error: string }> {
		const sessionId = this.rt(convId).sessionId;
		if (!sessionId || this.omoStatus !== "ready") throw new CollaborationStoreError("collaboration_session_unavailable", 503);
		return this.requireOmo().command("extension_request", { sessionId, name: "zgw.agent_snapshot", data: { ...call, paths: [...call.paths] } });
	}

	/**
	 * Cooperative interrupt for executions whose request is cancel_requested, sent only while that exact activation is still
	 * the conversation's current binding and run. An owner turn or a later activation is never aborted. `stoppedConv` is a conversation
	 * whose whole session the caller stops itself (an owner's Stop of an agent), so its run gets no second stop.
	 */
	async interruptCancelledCollaboration(stoppedConv?: string): Promise<void> {
		for (const { conv, activationId } of this.store.cancelRequestedExecutions()) {
			if (conv === stoppedConv) continue;
			const rt = this.rt(conv), sessionId = rt.sessionId;
			if (!sessionId || (!rt.running && this.store.mainTurn(conv) === null) || this.omoStatus !== "ready" || this.store.agentBinding(conv)?.activationId !== activationId) continue;
			await this.stopSession(conv, sessionId, "run");
		}
	}

	/** A settled execution commits its explicit result once (waking the requester) or records result_missing. */
	private finalizeCollaboration(activationId: string): void {
		const lifecycle = this.collaboration;
		if (!lifecycle) return;
		const finished = this.store.finalizeAgentActivation(activationId, request => lifecycle.gate(request));
		if (finished.result) {
			testCrashPoint("collaboration.result.committed");
			// The committed status and reply messages reach the open pages before their fallback notices.
			this.publishCollaborationEvents();
			// The result's two reply messages were just committed as the last collaboration message of each side.
			const request = this.store.getAgentRequest(finished.result.requestId);
			for (const conv of request ? [request.requesterConv, request.targetConv] : []) {
				const reply = this.store.getEvent(this.store.lastSeq(conv, "message.collaboration"));
				const data = reply?.data;
				if (reply && typeof data === "object" && data !== null && "resultId" in data && data.resultId === finished.result.id) this.noticeCollaboration(reply);
			}
		}
		for (const decisionId of this.store.collaborationPermissionDecisions(activationId)) this.continueCollaborationPermission(decisionId);
		for (const transferId of this.store.collaborationStageTransfers(activationId)) this.continueCollaborationStage(transferId);
		this.wakeCollaborationReplies();
	}

	/** Sent once, when the collaboration message itself is first published, so a replay never repeats it. */
	private noticeCollaboration(event: StoredEvent): void {
		const notice = collaborationNotice(event);
		if (notice) this.emit(event.conv, "notice", notice);
	}

	/** A reply queued by a result or by a final state without one wakes its requester; dispatch keeps owner turns first. */
	wakeCollaborationReplies(): void {
		// The pages get a cancel or a result-less end at once, whatever the engine's state (a closed Store queues nothing).
		this.publishCollaborationEvents();
		// Todo 23 (F10): a request that became final closed its 294 cards; the inbox pages see them closed.
		this.decisions?.refresh();
		// A disconnected Hub dispatches nothing; its Store may already be closed under a late continuation.
		if (this.omoStatus !== "ready") return;
		for (const reply of this.store.takeFinalReplies()) this.noticeCollaboration(reply);
		for (const conv of this.store.queuedAgentReplyConvs()) void this.dispatchCollaboration(conv);
	}

	/** Only Hub opens the existing conversation. A queued peer never steers an active owner. */
	dispatchCollaboration(convId: string): Promise<void> {
		const active = this.collaborationFlights.get(convId);
		if (active) return active;
		const lifecycle = this.collaboration, rt = this.rt(convId);
		const available = () => this.omoStatus === "ready" && !this.maintenanceId && !rt.rotating &&
			!this.closeUncertain(convId) && !rt.running && rt.admitting === 0 && !rt.waking && !rt.wake &&
			!this.settling.get(convId) && !this.store.mainTurn(convId) && this.store.pendingMainUsers(convId).length === 0;
		// Liveness first: a prompt finishing after its engine disconnected (and its Store closed) must not read the Store.
		if (!lifecycle || !available()) return Promise.resolve();
		const first = this.store.nextAgentInput(convId);
		const firstRead = this.store.nextArtifactReadInput(convId);
		const firstStage = this.store.nextStageInput(convId);
		if (!first && !firstRead && !firstStage) return Promise.resolve();
		// Operator decision q1: while the owner's Stop stands every peer and artifact-read input stays queued; the owner's next message lifts it.
		if (this.ownerStopStands(convId)) {
			this.noticeOwnerStopped(convId);
			return Promise.resolve();
		}
		const generation = this.generation, run = rt.run;
		const flight = (async () => {
			const conv = this.store.getConversation(convId);
			if (!conv) return;
			let readable = firstRead;
			if (readable) {
				try { lifecycle.artifactRead(readable.hold); }
				catch (error) {
					if (!(error instanceof CollaborationStoreError) || error.status !== 503) throw error;
					this.emit(convId, "agent.collaboration.blocked", { code: error.code, holdId: readable.hold.id });
					readable = null;
				}
			}
			if (!first && !readable && !firstStage) return;
			const { sessionId } = await this.ensureSession(conv);
			const state = await this.requireOmo().command<{ isStreaming?: boolean; pendingMessageCount?: number; isCompacting?: boolean;
				isBashRunning?: boolean }>("get_state", { sessionId });
			const runtime = await this.requireOmo().command<{ ownedInFlight?: number }>("extension_request",
				{ sessionId, name: "zgw.agent_collaboration_runtime" });
			if (generation !== this.generation || rt.run !== run || rt.sessionId !== sessionId || !available() ||
				state.isStreaming !== false || state.pendingMessageCount !== 0 || state.isCompacting || state.isBashRunning ||
				runtime.ownedInFlight !== 0) return;
			const next = this.store.nextAgentInput(convId);
			const read = readable && this.store.nextArtifactReadInput(convId);
			const staged = this.store.nextStageInput(convId);
			// Todo 23 (Q2): an owner turn's stage continuation keeps its FIFO place among the conversation's authored inputs.
			if (staged && (!next || staged.seq < next.activation.inputSeq) && (!read || staged.seq < read.seq)) {
				const body = `ZGW_COLLABORATION_INPUT ${JSON.stringify({ origin: "collaboration_stage", transferId: staged.stage.transferId,
					trust: "delegated", payload: this.store.collaborationStagePayload(staged.stage.transferId) })}`;
				await this.prompt(convId, body, { stage: staged.stage });
				return;
			}
			if (read && (!next || read.seq < next.activation.inputSeq)) {
				const body = `ZGW_COLLABORATION_INPUT ${JSON.stringify({ origin: "collaboration_artifact_read",
					holdId: read.hold.id, readOperationId: read.hold.readOperationId, continuationId: read.hold.continuation.id,
					reviewedScopeDigest: read.hold.scopeDigest, read: read.hold.readArguments, trust: "delegated" })}`;
				await this.prompt(convId, body, { artifactRead: read.hold });
				return;
			}
			if (!next) return;
			const event = this.store.getEvent(next.activation.inputSeq);
			const intent: import("./agent/collaboration-types.ts").CollaborationIntent = JSON.parse(JSON.stringify(event?.data));
			let payload: unknown, stageContinuationId: string | undefined;
			switch (intent.origin) {
				case "agent_collaboration": payload = this.store.getEvent(intent.messageSeq)?.data; break;
				case "agent_tool_permission": payload = intent.outcome; break;
				case "collaboration_stage": payload = this.store.collaborationStagePayload(intent.transferId); stageContinuationId = intent.continuationId; break;
				case "collaboration_artifact_read": throw new CollaborationStoreError("input_source_mismatch");
				default: return collaborationNever(intent);
			}
			// A single JSON value keeps slash/control/envelope-looking peer bytes literal.
			const body = `ZGW_COLLABORATION_INPUT ${JSON.stringify({ origin: intent.origin, requestId: next.request.id,
				rootId: next.request.rootId, activationId: next.activation.id, trust: "delegated", payload })}`;
			await this.prompt(convId, body, { collaboration: next, ...(stageContinuationId ? { stageContinuationId } : {}) });
		})().catch(error => {
			// Every caller drops this promise (`void`), so nothing may escape it. A flight whose engine generation ended, or
			// whose session was not ready, is stale rather than failed: its input was never claimed and stays queued for the
			// next ready/settle dispatch.
			if (generation !== this.generation || this.omoStatus !== "ready" || error instanceof MaintenanceError ||
				(error instanceof Error && DISPATCH_NOT_READY.has(error.message))) {
				console.info(`collaboration dispatch (${convId}) not ready: ${errorMessage(error)}`);
				return;
			}
			// Any other failure is logged and reported on the conversation. An input that never crossed the prompt stays
			// queued (the next dispatch retries it); prompt() itself already recorded the delivery state of one that did.
			console.error(`collaboration dispatch failed (${convId}): ${errorMessage(error)}`);
			this.emit(convId, "agent.collaboration.blocked", { code: error instanceof CollaborationStoreError ? error.code : "dispatch_failed" });
		}).finally(() => {
			if (this.collaborationFlights.get(convId) !== flight) return;
			this.collaborationFlights.delete(convId);
			// A settle before the prompt ACK must not lose the wake for the next FIFO item.
			if (available() && (this.store.nextAgentInput(convId)?.activation.id !== first?.activation.id ||
				this.store.nextArtifactReadInput(convId)?.hold.id !== firstRead?.hold.id ||
				this.store.nextStageInput(convId)?.stage.transferId !== firstStage?.stage.transferId)) void this.dispatchCollaboration(convId);
		}).catch(error => console.error(`collaboration dispatch wake failed (${convId}): ${errorMessage(error)}`));
		this.collaborationFlights.set(convId, flight);
		return flight;
	}

	/** Explicit mode activation snapshots every existing main source before admitting new occurrences. */
	async notificationBaseline(): Promise<void> {
		for (const conv of this.store.listConversations()) {
			if (!conv.threadId) continue;
			const sessionPath = conv.threadId;
			const generation = this.generation;
			const revision = this.options.replies?.revision();
			const current = () => generation === this.generation &&
				this.store.getConversation(conv.id)?.threadId === conv.threadId;
			await notificationHistory(conv.threadId, (entry) => {
				if (!current()) throw new Error("reply_baseline_discarded");
				if (revision !== undefined) this.options.replies?.observe({ sessionPath, conv: conv.id, title: conv.title }, [entry], revision);
			});
			if (!current()) throw new Error("reply_baseline_discarded");
		}
	}

	attachDecisions(decisions: DecisionService): void {
		this.decisions = decisions;
		decisions.useToolAnswered(decisionId => this.continueCollaborationPermission(decisionId));
		decisions.onChangedIn(scope => this.setWorkWaits(scope));
	}

	/**
	 * Q-07: the owner's stored answer to a 294 card asked inside a collaboration execution continues that request once.
	 * Called after the answer commits and after the asking execution settles; the dispatcher dedupes the exact outcome, so
	 * whichever comes second is the one that continues. A refusal is reported on the request's conversation.
	 */
	continueCollaborationPermission(decisionId: string): void {
		const outcome = this.store.collaborationPermissionOutcome(decisionId);
		if (!outcome || !this.collaboration) return;
		const blocked = this.store.getAgentActivation(outcome.blockedActivationId);
		if (!blocked?.quiesced) return;
		try {
			this.acceptCollaborationPermission(outcome);
			// The answer also released the requests below the held one (as a question answer does).
			for (const conv of this.store.agentDecisionDependents(decisionId)) void this.dispatchCollaboration(conv);
		} catch (error) {
			if (!(error instanceof CollaborationStoreError)) throw error;
			this.emit(blocked.targetConv, "agent.collaboration.blocked", { code: error.code, decisionId });
			// Q1: a definite refusal (revoke, rotation, epoch or outcome change) ends that request only; the requester is told once.
			if (COLLABORATION_DEFINITE_REFUSALS.has(error.code)) {
				this.store.refuseHeldAgentRequest(outcome.collaborationRequestId, error.code);
				this.wakeCollaborationReplies();
			}
		}
	}

	/**
	 * Todo 23 (Q2): the owner's answer to a stage (and the settle of the turn that asked) continue its source exactly once through the
	 * 292 dispatcher; the Store allocates the continuation by CAS when the outcome is final. A refusal is reported on the source.
	 */
	continueCollaborationStage(transferId: string): void {
		const lifecycle = this.collaboration;
		if (!lifecycle) return;
		try {
			const continued = lifecycle.stage(transferId);
			if (!continued) return;
			void this.dispatchCollaboration(continued.conv);
		} catch (error) {
			if (!(error instanceof CollaborationStoreError)) throw error;
			const stage = this.store.agentStage(transferId);
			if (!stage) return;
			this.emit(stage.sourceBinding.convId, "agent.collaboration.blocked", { code: error.code, transferId });
			if (stage.originRequestId && COLLABORATION_DEFINITE_REFUSALS.has(error.code)) {
				this.store.refuseHeldAgentRequest(stage.originRequestId, error.code);
				this.wakeCollaborationReplies();
			}
		}
	}

	decisionLiveBinding(decision: Decision): DecisionSubmission["liveBinding"] {
		if (decision.sourceSessionPath === null || !this.currentScopedUiOwner(decision.scope, decision.sourceSessionPath)) return undefined;
		if (decision.permission && typeof decision.payload === "object" && decision.payload !== null &&
			"nativePermission" in decision.payload && !this.store.hasNativePermissionAsked(
				decision.scope, decision.sourceSessionPath, decision.payload.nativePermission,
			)) return undefined;
		const pending = this.resolvePendingAction(scopedActionId(decision.scope, decision.sourceRequestId));
		const request = pending?.question ?? pending?.dialog;
		if (!request || request.targetSessionPath !== decision.sourceSessionPath ||
			request.sourceRequestId !== decision.sourceRequestId) return undefined;
		return { sourceSessionPath: decision.sourceSessionPath, sourceRequestId: decision.sourceRequestId };
	}

	sendDecisionLive(decision: Decision): boolean {
		if (!this.decisionLiveBinding(decision) || !decision.answer || typeof decision.answer !== "object") return false;
		const answer = decision.answer as Record<string, unknown>;
		const data: ActionAnswerData = { actionId: scopedActionId(decision.scope, decision.sourceRequestId) };
		if (answer.cancelled === true) data.cancel = true;
		else if (typeof answer.value === "string") data.value = answer.value;
		else if (typeof answer.confirmed === "boolean") data.confirmed = answer.confirmed;
		else if (answer.answers && typeof answer.answers === "object") {
			data.answers = answer.answers as NonNullable<ActionAnswerData["answers"]>;
			if (typeof answer.comment === "string") data.comment = answer.comment;
		}
		return this.answerPendingAction(data);
	}

	/** Store already atomically accepted this input. Do not append another user message. */
	async dispatchDecisionMain(input: StoredEvent): Promise<void> {
		const data = input.data as { text: string };
		this.publishStored(input);
		await this.passLine(input.conv, this.enterLine(input.seq, { text: data.text, options: { originalText: data.text } }));
	}

	/**
	 * Read-only positive evidence from the current main's ledger. Stored evidence is applied once per entry; the
	 * native permission binding check repeats at every boundary because a card or live binding may appear later.
	 */
	async reconcileDecisionMain(convId: string): Promise<void> {
		const conv = this.store.getConversation(convId);
		if (!conv || this.omoStatus !== "ready") return;
		const generation = this.generation;
		const started = conv.threadId;
		const { sessionId } = await this.ensureSession(conv);
		const ledger = await this.currentLedger(convId, sessionId, generation, 30_000);
		// Evidence read for the settled session never judges the decisions of a session the conversation rotated to meanwhile.
		if (!ledger || (started && ledger.sessionPath !== started) ||
			ledger.sessionPath !== this.store.getConversation(convId)?.threadId) return;
		const path = ledger.sessionPath;
		const owner = { conv: convId, scope: this.conversationScope(convId), sessionPath: path };
		const userMessages = this.store.ledgerUserTexts(path);
		this.store.reconcileMainDecisionHistory(convId, path, userMessages);
		for (const entry of this.store.unappliedLedgerCustom(path, LEDGER_CUSTOM_TYPES)) {
			if (entry.customType === "zgw.work_report") {
				try {
					const before = this.store.recentEvents(convId, 1).at(-1)?.seq ?? 0;
					this.store.applyLedgerEntry(path, entry.entryId, () => this.store.recordMainDecisionReport(convId, path, entry.data, userMessages));
					for (const event of this.store.eventsOf(convId, ["action.request", "action.resolved"], before)) this.publishStored(event);
				} catch (error) {
					if (!(error instanceof DecisionStoreError) || error.awaitsHistory) {
						console.error("main question report reconciliation:", error);
						continue;
					}
					// Bug 743: a refusal by rule never changes, so the report is finished. The note is a message.user, which would lift an
					// agent's Stop, so a stopped agent is not told; its card stays open for the owner.
					const notice = this.store.refuseMainDecisionReport(convId, entry, error, !this.ownerStopStands(convId));
					console.error(`main question report refused: ${error.code} ${String((entry.data as { report_id?: unknown } | null)?.report_id)}`);
					if (notice) void this.dispatchDecisionMain(notice).catch((failure) => console.error("main question report notice:", failure));
				}
				continue;
			}
			if (entry.customType === "zgw.git_guard_cleared") {
				// Closing is idempotent and publishes, so it runs before the entry is marked, outside a ledger transaction.
				try {
					this.guardCardsCleared(owner, entry.data);
					this.store.markLedgerApplied(path, entry.entryId);
				} catch (error) {
					console.error("main git guard cleared cards:", error);
				}
				continue;
			}
			const kind = entry.customType === "zgw.native_permission_asked" ? "asked" : "replied";
			const decisions = this.decisions;
			if (!decisions) continue;
			try {
				this.store.applyLedgerEntry(path, entry.entryId, () => decisions.recordNativePermissionEvidence(owner, kind, entry.data));
			} catch (error) {
				console.error("main native permission evidence:", error);
			}
		}
		if (this.decisions) this.decisions.reconcileNativePermissions(owner);
	}

	/** The main ledger after a fresh incremental read against `sessionId`; null when that read was discarded or timed out. */
	mainLedger(convId: string, sessionId: string): Promise<LedgerState | null> {
		return this.currentLedger(convId, sessionId, this.generation, 30_000);
	}

	/** An explicit positive ownership test; unknown and retired worker handles are not main sessions. */
	ownsSession(sessionId: string | undefined): boolean {
		return this.omoStatus === "ready" && sessionId !== undefined && this.sessionToConv.has(sessionId);
	}

	hasSession(conv: string): boolean {
		return this.runtime.get(conv)?.sessionId != null;
	}

	/** Execution indicator, not authority to replace the native runtime. */
	busy(): boolean {
		for (const rt of this.runtime.values()) if (rt.admitting > 0 || rt.running || rt.rotating || rt.opening || rt.waking || rt.wake) return true;
		for (const conv of this.store.listConversations()) {
			if (this.store.openWorks(conv.id).some((work) => work.status === "running")) return true;
		}
		return false;
	}

	activity(conv: string): ConversationActivity {
		const runtime = this.rt(conv);
		const works = this.store.openWorks(conv);
		const moves = runtime.handedOver !== null;
		const main = (runtime.running && !runtime.hidden) || moves;
		const runningWorks = works.filter((work) => work.status === "running").length;
		const state = this.omoStatus !== "ready" || this.maintenanceId !== null || this.activityRecovering ||
			(this.hasUnfinishedTurn(conv) && runtime.sessionId === null && !moves)
			? "unknown"
			: main || runningWorks > 0
				? "busy"
				: works.some((work) => work.status === "unknown")
					? "unknown"
					: "idle";
		const current = this.activityProjection.get(conv);
		if (current && current.main === main && current.works === runningWorks && current.state === state) return current;
		if (this.activityRevision >= Number.MAX_SAFE_INTEGER) throw new Error("activity_revision_exhausted");
		const activity: ConversationActivity = { main, works: runningWorks, state, rev: ++this.activityRevision };
		this.activityProjection.set(conv, activity);
		return activity;
	}

	publishActivity(conv: string): void {
		const activity = this.activity(conv);
		if (this.publishedActivityRevision.get(conv) === activity.rev) return;
		this.publishedActivityRevision.set(conv, activity.rev);
		this.emit(conv, "activity.updated", activity, false);
	}

	beginActivityRecovery(): number {
		this.activityRecovering = true;
		const generation = ++this.activityRecoveryGeneration;
		this.activityRecoveryFailedGeneration = null;
		this.publishAllActivities();
		return generation;
	}

	finishActivityRecovery(generation: number): boolean {
		if (generation !== this.activityRecoveryGeneration || this.activityRecoveryFailedGeneration === generation ||
			this.omoStatus !== "ready") return false;
		this.activityRecovering = false;
		this.publishAllActivities();
		return true;
	}

	private publishAllActivities(): void {
		for (const conv of this.store.listConversations()) this.publishActivity(conv.id);
	}

	maintenanceOwner(): string | null {
		return this.maintenanceId;
	}

	private maintenanceBlocker(): string | null {
		if (this.omoStatus !== "ready") return "maintenance_omo_not_ready";
		if (this.admissions > 0 || this.recoveries > 0) return "maintenance_admission_pending";
		// Inbox decisions persist in SQLite across a native restart; live native UI requests do not.
		if (this.dialogs.list().length || this.questions.size || this.askWatches.size) return "maintenance_decisions_pending";
		for (const conv of this.store.listConversations()) {
			const rt = this.rt(conv.id);
			if (rt.rotating || this.rotationBlocked(conv.id, false) || this.closeUncertain(conv.id)) return "maintenance_gateway_work";
			if (this.store.unsettledWorks(conv.id).some((work) => this.store.unsettledWorkCommands(work.id).length > 0)) return "maintenance_command_unknown";
		}
		return null;
	}

	holdMaintenance(id: string): string | null {
		if (this.maintenanceId) return "maintenance_already_held";
		const blocked = this.maintenanceBlocker();
		if (blocked) return blocked;
		this.maintenanceId = id;
		this.store.setSetting("maintenance.owner", id);
		this.beginActivityRecovery();
		return null;
	}

	releaseMaintenance(id: string): void {
		if (this.maintenanceId !== id) throw new MaintenanceError("maintenance_owner_mismatch");
		this.store.setSetting("maintenance.owner", "");
		this.maintenanceId = null;
		this.publishAllActivities();
	}

	async checkMaintenance(signal: AbortSignal): Promise<string | null> {
		const blocked = this.maintenanceBlocker();
		if (blocked) return blocked;
		const generation = this.generation;
		const owners = new Map<string, string>();
		for (const [conv, rt] of this.runtime) {
			const path = this.store.getConversation(conv)?.threadId;
			if (rt.sessionId && path) owners.set(rt.sessionId, path);
		}
		const reason = await nativeMaintenanceBlocker(
			(type, params) => this.requireOmo().command(type, params),
			owners,
			signal,
		);
		if (generation !== this.generation || this.omoStatus !== "ready") {
			return "maintenance_generation_changed";
		}
		return reason ?? this.maintenanceBlocker();
	}

	async admitNative<T>(operation: () => Promise<T>): Promise<T> {
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
		this.admissions += 1;
		try {
			return await operation();
		} finally {
			this.admissions -= 1;
		}
	}

	/**
	 * Main questions kept open without their native wait, main's git security cards (improvement 822) and work questions released for
	 * a newer instruction (bug 236) still wait for the user: their cards (and so the device question notifications) come from the
	 * stored decisions, which outlive a gateway restart.
	 */
	private releasedMainCards(): ReleasedCard[] {
		return this.store.openDecisions().filter((d) => (d.method === "question" || heldGuard(d) !== null) && d.status === "pending" && d.sourceSessionPath !== null &&
			((d.workId === null && d.bindingState === "closed" && d.reason === "main_released") || releasedWorkQuestion(d))).map(releasedCard);
	}

	snapshot(): Record<string, unknown> {
		const conversations = this.store.listConversations(false);
		return {
			conversations,
			activity: Object.fromEntries(conversations.map((conv) => [conv.id, this.activity(conv.id)])),
			approvals: [...this.dialogs.list(), ...this.questions.values(), ...this.releasedMainCards()],
			sessionTransitions: [...this.runtime]
				.filter(([, runtime]) => runtime.rotating)
				.map(([conv]) => conv),
			omo: this.omoStatus,
			stt: this.stt.name,
			accountsAttention: this.attention,
		};
	}

	/**
	 * One page of a conversation's stored events, oldest first. `after` resumes from the last event a client has
	 * (falling back to the latest page with `reset` when too much was missed), `before` pages further back.
	 */
	history(conv: string, query: HistoryQuery = {}): HistoryPage {
		const limit = Math.min(Math.max(Math.trunc(query.limit ?? HISTORY_PAGE), 1), HISTORY_MAX_PAGE);
		const toEnvelope = (stored: StoredEvent): Envelope => {
			const e = this.withAttachmentState(stored);
			const action = e.data;
			if (e.type !== "action.request" || typeof action !== "object" || action === null || Array.isArray(action) ||
				!("actionId" in action) || typeof action.actionId !== "string" || "decisionId" in action) {
				return { v: PROTOCOL_VERSION, id: `h${e.seq}`, ts: e.ts, conv: e.conv, type: e.type, data: e.data, seq: e.seq };
			}
			const scope = "scope" in action && typeof action.scope === "string" ? action.scope : this.conversationScope(e.conv);
			const decision = this.store.getDecisionByAlias(scope, action.actionId);
			const data = decision?.ownerConv === e.conv ? { ...action, decisionId: decision.id } : e.data;
			return { v: PROTOCOL_VERSION, id: `h${e.seq}`, ts: e.ts, conv: e.conv, type: e.type, data, seq: e.seq };
		};
		// Bug 880: an answer is stored when it is whole, and its deltas reach only the screens that are connected then.
		const writing = this.runtime.get(conv);
		const live = writing?.itemId && writing.itemText ? { live: { itemId: writing.itemId, text: writing.itemText } } : {};
		if (query.after !== undefined) {
			const missed = this.store.eventsAfter(conv, query.after, HISTORY_MAX_RESUME + 1);
			if (missed.length <= HISTORY_MAX_RESUME) return { mode: "after", events: missed.map(toEnvelope), hasMore: null, ...live };
		}
		const rows = query.before !== undefined ? this.store.eventsBefore(conv, query.before, limit + 1) : this.store.recentEvents(conv, limit + 1);
		const hasMore = rows.length > limit;
		const events = (hasMore ? rows.slice(1) : rows).map(toEnvelope);
		if (query.before !== undefined) return { mode: "before", events, hasMore };
		return { mode: "latest", events, hasMore, ...(query.after !== undefined ? { reset: true } : {}), ...live };
	}

	/** Whether the last model answer named a held switch; the next settled main turn re-reads it. */
	private modelPending = false;
	private readonly knownModels = new Set<string>();
	/** Bug 383: work session compaction logs use the same engine model list as main's log. */
	get knownModelSet(): ReadonlySet<string> { return this.knownModels; }
	private providerErrorChecker: SecurityChecker | null = null;
	/** Improvement 230: conversations whose `/compact` RPC has not answered yet. */
	private readonly manualCompactions = new Set<string>();
	/** I1: bumped by every saved model choice, so an open that raced one can apply the latest choice once. */
	private modelRevision = 0;

	/** The models omo can use right now (its logged-in providers) and the one a conversation's session is on. */
	async models(convId = "main"): Promise<ModelInfo> {
		const conv = this.store.getConversation(convId);
		if (!conv || !this.store.listConversations(false).some(visible => visible.id === convId)) throw new Error("unknown_conversation");
		if (convId !== "main") {
			const rt = this.rt(convId);
			const sessionId = rt.sessionId;
			let origin: ModelOrigin, designation: ModelOrigin;
			if (sessionId) {
				origin = rt.modelOrigin;
				// N2: while open, an unreadable definition falls back to the live origin instead of failing the read.
				designation = this.currentDesignation(convId) ??
					(origin.source === "dedicated" ? origin : { source: "global", dedicated: null });
			} else {
				const definitionModel = this.definitionModel(conv);
				origin = this.store.getSetting(`${FOLLOW_GLOBAL_SETTING}${convId}`) !== null ? { source: "global", dedicated: null }
					: this.persistedOrigin(conv, definitionModel);
				designation = modelOrigin(definitionModel);
			}
			const choice = this.conversationModel(convId);
			// q1: the current definition locks the header; otherwise any session that does not follow global is conversation-scoped.
			const source = designation.source === "dedicated" ? "dedicated"
				: choice || origin.source !== "global" ? "conversation" : "global";
			const generation = this.generation;
			const rotated = this.store.lastSeq(convId, "session.rotated");
			const main = await this.models();
			const state = sessionId ? await this.requireOmo().command<{
				model?: OmoModel | null; thinkingLevel?: string;
				pendingModelSwitch?: { provider: string; id: string } | null;
			}>("get_state", { sessionId }) : null;
			if (generation !== this.generation || rt.sessionId !== sessionId ||
				rotated !== this.store.lastSeq(convId, "session.rotated")) throw new Error("stale_model_state");
			const held = state?.pendingModelSwitch;
			return {
				current: state?.model ? modelChoice(state.model) : null,
				thinkingLevel: state?.thinkingLevel ?? null,
				options: main.options,
				pending: held ? main.options.find(o => o.provider === held.provider && o.id === held.id) ??
					{ provider: held.provider, id: held.id, name: held.id } : null,
				conv: convId, source,
				dedicated: designation.dedicated ? main.options.find(o => o.provider === designation.dedicated?.provider && o.id === designation.dedicated.id) ??
					designation.dedicated : null,
				choice: choice ? main.options.find(o => o.provider === choice.provider && o.id === choice.modelId) ??
					{ provider: choice.provider, id: choice.modelId, name: choice.modelId } : null,
				sessionActive: sessionId !== null,
			};
		}
		const omo = this.requireOmo();
		const { sessionId } = await this.ensureSession(conv);
		const [available, state, thinkingLevels] = await Promise.all([
			omo.command<{ models?: OmoModel[] }>("get_available_models", { sessionId }),
			omo.command<{ model?: OmoModel | null; thinkingLevel?: string; pendingModelSwitch?: { provider: string; id: string } | null }>("get_state", { sessionId }),
			availableThinkingLevels(omo, sessionId),
		]);
		this.recordModelRegistry(available.models ?? []);
		const options = modelOptions(available.models ?? []);
		for (const option of options) this.knownModels.add(`${option.provider}/${option.id}`);
		const held = state.pendingModelSwitch;
		const pending = held
			? options.find((o) => o.provider === held.provider && o.id === held.id) ?? { provider: held.provider, id: held.id, name: held.id }
			: null;
		// Any main read tracks it, so a hold found after a gateway restart is still announced once it applies.
		if (convId === "main") this.modelPending = pending !== null;
		return {
			current: state.model ? modelChoice(state.model) : null,
			thinkingLevel: state.thinkingLevel ?? null,
			thinkingLevels,
			options,
			pending,
		};
	}

	// Admission excludes rotation, not another picker. Keep the model fixed between checking
	// its levels and applying a choice, without waiting for or cancelling the current answer.
	private mainModelWrite = Promise.resolve();
	private async changeMainModel(change: () => Promise<void>): Promise<ModelInfo> {
		const release = this.reserveAdmission();
		if (!release) throw new Error("session_rotating");
		const previous = this.mainModelWrite;
		const next = Promise.withResolvers<void>();
		this.mainModelWrite = next.promise;
		try {
			await previous;
			await change();
			const info = await this.models("main");
			this.emit("*", "model.changed", info, false);
			return info;
		} finally {
			next.resolve();
			release();
		}
	}

	setThinkingLevel(level: string): Promise<ModelInfo> {
		return this.changeMainModel(async () => {
			const conv = this.store.getConversation("main");
			if (!conv) throw new Error("unknown_conversation");
			const { sessionId } = await this.ensureSession(conv);
			const omo = this.requireOmo();
			if (!(await availableThinkingLevels(omo, sessionId)).includes(level)) throw new Error("unknown_thinking_level");
			await omo.command("set_thinking_level", { sessionId, level });
		});
	}

	/** Switches main and proven-global sessions, remembering the choice for new inherited sessions. */
	setModel(provider: string, modelId: string): Promise<ModelInfo> {
		return this.changeMainModel(async () => {
			const offered = await this.models("main");
			if (!offered.options.some((o) => o.provider === provider && o.id === modelId)) throw new Error(`unknown_model:${provider}/${modelId}`);
			// A global model may remain usable for main/work while it is refused for registered agents (their sessions keep their model).
			const refusedForAgents = await this.agentModelLane({ provider, modelId }) !== null;
			this.store.setSetting(MODEL_SETTING, JSON.stringify({ provider, modelId }));
			this.modelRevision += 1;
			const omo = this.requireOmo();
			for (const [conv, rt] of this.runtime) {
				if (conv !== "main" && rt.modelOrigin.source !== "global") continue;
				if (conv !== "main" && refusedForAgents && this.store.getConversation(conv)?.agentId) continue;
				// N4: a designation added while the session is open takes it out of global changes from now on.
				const designated = conv === "main" ? null : this.currentDesignation(conv);
				if (designated?.source === "dedicated") {
					rt.modelOrigin = designated;
					continue;
				}
				if (rt.sessionId) await omo.command("extension_request", { sessionId: rt.sessionId, name: "zgw.set_model", data: { provider, modelId } });
			}
		});
	}

	/** Command21 q1/q2: an undesignated agent conversation's header change reaches only that conversation's session. */
	async setConversationModel(convId: string, provider: string, modelId: string): Promise<ModelInfo> {
		this.requireUndesignatedAgent(convId);
		if (await this.agentModelLane({ provider, modelId }) !== null) throw new AgentModelLaneError();
		const release = this.reserveAdmission();
		if (!release) throw new Error("session_rotating");
		try {
			const offered = await this.models("main");
			if (!offered.options.some((o) => o.provider === provider && o.id === modelId)) throw new Error(`unknown_model:${provider}/${modelId}`);
			this.store.setSetting(`${CONVERSATION_MODEL_SETTING}${convId}`, JSON.stringify({ provider, modelId }));
			this.modelRevision += 1;
			const rt = this.rt(convId);
			if (rt.sessionId) {
				await this.requireOmo().command("extension_request", { sessionId: rt.sessionId, name: "zgw.set_model", data: { provider, modelId } });
				rt.modelOrigin = { source: "conversation", dedicated: null };
			}
			return await this.models(convId);
		} finally {
			release();
		}
	}

	/** Command27 (N5, option 가): "follow global" drops the conversation's own choice; an open session moves to the global model now. */
	async clearConversationModel(convId: string): Promise<ModelInfo> {
		this.requireUndesignatedAgent(convId);
		const release = this.reserveAdmission();
		if (!release) throw new Error("session_rotating");
		try {
			const global = await this.globalModel();
			if (await this.agentModelLane(global) !== null) throw new AgentModelLaneError();
			this.store.deleteSetting(`${CONVERSATION_MODEL_SETTING}${convId}`);
			this.modelRevision += 1;
			const rt = this.rt(convId);
			if (rt.sessionId) {
				rt.modelOrigin = { source: "global", dedicated: null };
				if (global) await this.requireOmo().command("extension_request", { sessionId: rt.sessionId, name: "zgw.set_model", data: global });
			} else {
				// F1: a closed session's file keeps its old model, so the next open applies global once (survives a restart).
				this.store.setSetting(`${FOLLOW_GLOBAL_SETTING}${convId}`, "1");
			}
			return await this.models(convId);
		} finally {
			release();
		}
	}

	/** Command21 q1/q2: only a visible, currently undesignated agent conversation has its own model choice. */
	private requireUndesignatedAgent(convId: string): void {
		const conv = this.store.getConversation(convId);
		if (!conv || !this.store.listConversations(false).some(visible => visible.id === convId)) throw new Error("unknown_conversation");
		if (!conv.agentId) throw new Error("model_change_scope_unsupported");
		if (modelOrigin(this.definitionModel(conv)).source === "dedicated") throw new Error("model_designated");
	}

	/** The merged definition's model (null without one); an unreadable or partial model is an agent session error. */
	private definitionModel(conv: ConversationInfo): unknown {
		if (!conv.agentId) return null;
		let model: unknown;
		try {
			const files = this.options.agents ?? new AgentFileStore();
			model = mergeAgentDefinition(files.read(conv.agentId), files.readDefaults()).fields.model ?? null;
		} catch {
			throw new AgentSessionError();
		}
		if (modelOrigin(model).source === "unknown") throw new AgentSessionError();
		return model;
	}

	/** N2/N4: the current definition's designation, or null while the definition cannot be read. */
	private currentDesignation(convId: string): ModelOrigin | null {
		const conv = this.store.getConversation(convId);
		if (!conv) return null;
		try {
			return modelOrigin(this.definitionModel(conv));
		} catch (error) {
			if (error instanceof AgentSessionError) return null;
			throw error;
		}
	}

	/** The conversation's stored session file, or null when it has none (a new conversation, or a legacy thread id). */
	private sessionFile(conv: Pick<ConversationInfo, "threadId">): string | null {
		return storedSessionFile(conv.threadId, this.options.platform);
	}

	/** I2: an unopened conversation's origin from its persisted session's last applied record, or the next new file's definition. */
	private persistedOrigin(conv: ConversationInfo, definitionModel: unknown): ModelOrigin {
		const sessionPath = this.sessionFile(conv) ?? defaultSessionFile(this.options.sessionDir, conv.id, this.options.platform);
		if (!existsSync(sessionPath)) return modelOrigin(definitionModel);
		const applied = this.store.latestEvent(conv.id, "agent.applied", this.store.lastSeq(conv.id, "session.rotated"))?.data;
		return recordedOrigin(applied, definitionModel);
	}

	private conversationModel(convId: string): { provider: string; modelId: string } | null {
		return parseModelSetting(this.store.getSetting(`${CONVERSATION_MODEL_SETTING}${convId}`));
	}

	/** A held switch applies (or is refused) during the next turn; tell every client once that turn settles. */
	private async refreshPendingModel(): Promise<void> {
		try {
			this.emit("*", "model.changed", await this.models("main"), false);
		} catch (error) {
			console.error("pending model refresh:", error);
		}
	}

	/** The engine's model registry as last read: each model's provider, id and api (its connection kind). */
	private modelRegistry: readonly RegisteredModel[] | undefined;

	/**
	 * D1-1: the lane decision (agentModelLaneIn) for a registered agent's model, against the engine's registry, so a user provider on a
	 * refused connection kind is judged by its api, not only its id. No model, nothing to read.
	 */
	async agentModelLane(model: unknown): Promise<typeof AGENT_MODEL_LANE_UNSUPPORTED | null> {
		if (model === null || model === undefined) return null;
		await this.readModelRegistry();
		return agentModelLaneIn(model, this.registry());
	}

	private registry(): readonly RegisteredModel[] {
		if (this.modelRegistry === undefined) this.modelRegistry = keptModelRegistry(this.store.getSetting(MODEL_REGISTRY_SETTING));
		return this.modelRegistry;
	}

	private recordModelRegistry(models: readonly OmoModel[]): void {
		const registry = models.map(({ provider, id, api }) => ({ provider, id, ...(api === undefined ? {} : { api }) }));
		const text = JSON.stringify(registry);
		if (text !== this.store.getSetting(MODEL_REGISTRY_SETTING)) this.store.setSetting(MODEL_REGISTRY_SETTING, text);
		this.modelRegistry = registry;
	}

	/**
	 * Reads the registry again through a session that is already open (main first): the engine answers it per session, and an agent's open
	 * never opens main. With none open, or a failed read, the last read stays in use; the engine still refuses the lane at its switch and send.
	 */
	private async readModelRegistry(): Promise<void> {
		const sessionId = this.runtime.get("main")?.sessionId ?? [...this.runtime.values()].find((rt) => rt.sessionId)?.sessionId;
		if (!sessionId || this.omoStatus !== "ready") return;
		try {
			this.recordModelRegistry((await this.requireOmo().command<{ models?: OmoModel[] }>("get_available_models", { sessionId })).models ?? []);
		} catch (error) {
			console.error(`model registry read failed, using the last read: ${errorMessage(error)}`);
		}
	}

	private savedModel(): { provider: string; modelId: string } | null {
		return parseModelSetting(this.store.getSetting(MODEL_SETTING));
	}

	/** The global model: the saved choice, or without one whatever main runs now. */
	private async globalModel(): Promise<{ provider: string; modelId: string } | null> {
		const saved = this.savedModel();
		if (saved) return saved;
		const current = (await this.models("main")).current;
		return current ? { provider: current.provider, modelId: current.id } : null;
	}

	createConversation(title: string, agentId?: string): ConversationInfo {
		const conv = this.store.createConversation(this.nextId("c"), title.trim() || say(HUB_TEXT.newConversation), agentId);
		this.emit("*", "conversation.created", conv);
		this.publishActivity(conv.id);
		return conv;
	}

	agentUpdated(data: unknown): void {
		this.emit("*", "agent.updated", data);
	}

	/** Keep file movement and visibility changes inside the same deletion admission. */
	async deleteAgentConversation(convId: string, trash: () => string): Promise<string> {
		const conv = this.store.getConversation(convId);
		if (!conv?.agentId) throw new Error("agent_conversation_missing");
		const rt = this.rt(convId);
		if (this.maintenanceId || this.deletingAgents.has(convId) || rt.rotating || this.closeUncertain(convId) ||
			this.hasUnfinishedTurn(convId) || this.rotationBlocked(convId) ||
			this.openQuestionCards(convId, this.conversationScope(convId)).size > 0) throw new Error("agent_busy");
		this.deletingAgents.add(convId);
		try {
			if (conv.threadId || rt.sessionId) {
				const { sessionId } = await this.ensureSession(conv, true);
				await this.requireOmo().command("close_session", { sessionId });
				this.sessionToConv.delete(sessionId);
				const owner = this.ownerForConversation(convId, sessionId);
				if (owner) this.releaseScopedUiOwner(owner);
				rt.sessionId = null;
				rt.modelOrigin = { source: "unknown", dedicated: null };
			}
			const entry = trash();
			const hide = () => {
				this.store.setConversationHidden(convId, true);
				// Command27 (N5): a deleted conversation keeps no model choice of its own.
				this.store.deleteSetting(`${CONVERSATION_MODEL_SETTING}${convId}`);
			};
			if (this.options.documents) this.options.documents.retireRecipient(convId, conv.agentId, hide);
			else hide();
			return entry;
		} finally {
			this.deletingAgents.delete(convId);
		}
	}

	onOmoStatus(status: OmoStatus, detail?: string): Promise<number> {
		const activityRecovery = this.beginActivityRecovery();
		this.omoStatus = status;
		// A connection change is an observation too: a ledger read issued before it is never shared after it.
		this.eventCount += 1;
		for (const rt of this.runtime.values()) this.endReportRetry(rt);
		if (status !== "ready") {
			this.reconnectProviderRetry ||= this.providerRetries.at("main") !== null;
			this.providerRetries.disconnect();
			this.collaboration?.retire();
			this.collaborationIncarnations.clear();
			this.generation += 1;
			for (const recovery of this.closeRecoveries.values()) {
				if (recovery.timer !== undefined) this.clearCloseTimer(recovery.timer);
				recovery.cancel?.();
			}
			this.closeRecoveries.clear();
			this.sessionToConv.clear();
			// The works are judged again after the reconnect, and that number goes to the sessions attached then.
			this.mainWaits.clear();
			for (const owner of this.uiOwners.values()) this.decisions?.release(owner);
			this.uiOwners.clear();
			this.uiSessionScopes.clear();
			for (const [conv, rt] of this.runtime) {
				rt.sessionId = null;
				this.endAnswerWaits(conv);
				rt.modelOrigin = { source: "unknown", dedicated: null };
				rt.statsTurnId = null;
				rt.statsMessageIndex = 0;
				rt.opening = null;
				if (rt.running && this.store.mainTurn(conv) === null) rt.cutRun = rt.hidden ? "hidden" : "own";
				// The run of a moved turn is cut like any other. A turn whose run was not seen yet still waits for the next engine.
				if (rt.running) this.endHandover(rt);
				rt.running = false;
				rt.waking = null;
				rt.wake?.release?.();
				rt.wake = null;
				rt.notified.clear();
				const scope = this.conversationScope(conv);
				this.dialogs.cancelScope(scope, say(HUB_TEXT.engineDisconnected));
				for (const [id, card] of this.questions) {
					if (card.scope !== scope) continue;
					this.questions.delete(id);
					this.legacyQuestionHistoryAliases.delete(id);
				}
			}
		}
		// A fresh connection (gateway start or reconnect) owns no earlier native run: deliveries left mid-boundary are uncertain.
		if (status === "ready") this.store.markUncertainAgentDeliveries();
		if (status === "ready") this.refreshAttention();
		this.publishAllActivities();
		this.emit("*", "omo.status", { status, detail: detail ?? null }, false);
		return status === "ready" && !this.maintenanceId
			? this.recover().then(() => activityRecovery)
			: Promise.resolve(activityRecovery);
	}

	/**
	 * omo 연결이 (다시) 준비되면 끝나지 않은 턴이 남은 대화를 세션에 다시 붙입니다.
	 * 게이트웨이가 꺼져 있던 동안 나온 답은 세션 기록에서 채우고, 그 사이 끝난 턴은 마무리 표시를 하고,
	 * omo 쪽에서도 끊긴 턴은 알린 뒤 자동으로 이어 갑니다(끝난 답 없이 최대 AUTO_CONTINUE_LIMIT 번, continueCutTurn).
	 */
	async recover(): Promise<void> {
		if (this.maintenanceId) return;
		const generation = this.generation;
		const activityRecovery = this.activityRecoveryGeneration;
		const conversations = this.store.listConversations().sort((a, b) => Number(b.id === "main") - Number(a.id === "main"));
		for (const conv of conversations) for (let again = true; again;) {
			again = false;
			const rt = this.rt(conv.id);
			if (rt.rotationDone) await rt.rotationDone;
			if (this.omoStatus !== "ready" || generation !== this.generation) return;
			const rotations = rt.rotations;
			try {
				if (this.closeUncertain(conv.id)) {
					await this.reconcileClose(conv.id);
					if (this.closeUncertain(conv.id) || generation !== this.generation) continue;
				}
				const current = this.store.getConversation(conv.id) ?? conv;
				if (this.store.pendingMainUsers(conv.id).length > 0) {
					const { streaming } = await this.ensureSession(current);
					if (this.waitsForNextEngine(conv.id)) await this.recoverConversation(current);
					else if (!streaming) this.keepCutText(conv.id);
					await this.drainLine(conv.id);
				} else if (this.hasUnfinishedTurn(conv.id)) await this.recoverConversation(current);
				else if (this.rt(conv.id).cutRun !== null) await this.recoverOwnRun(current);
				else if (this.openQuestionCards(conv.id, this.conversationScope(conv.id)).size > 0) await this.ensureSession(current);
				else if (this.store.unreportedWorkUpdates(conv.id).length > 0 || this.workSummary(conv.id).length > 0) await this.ensureSession(current);
				if (conv.id === "main" && this.reconnectProviderRetry && current.threadId) {
					const { sessionId } = await this.ensureSession(current);
					const state = await this.requireOmo().command<unknown>("get_state", { sessionId });
					if (generation !== this.generation || this.rt("main").sessionId !== sessionId) return;
					this.reconnectProviderRetry = false;
					this.observeMainProviderRetry(sessionId, idleProviderRetry(state));
				}
				if (this.options.replies?.settings().mode === "all-replies" && current.threadId) {
					if (this.rt(conv.id).sessionId) await this.syncLedger(conv.id);
					else {
						const sessionPath = current.threadId;
						const revision = this.options.replies.revision();
						await notificationHistory(sessionPath, (entry) => {
							if (generation !== this.generation || this.omoStatus !== "ready" ||
								this.store.getConversation(conv.id)?.threadId !== sessionPath) throw new Error("reply_history_discarded");
							this.options.replies?.observe({ sessionPath, conv: conv.id, title: current.title }, [entry], revision);
						});
					}
				}
				// Opening main comes first. A notification ACK or worker reconciliation cannot hold readiness.
				void this.notifyWorkUpdates(conv.id);
				void this.dispatchCollaboration(conv.id);
			} catch (error) {
				// Bug 342: a new session the owner asked for came in between, which is no failure. Whether it stands or was refused, look again.
				again = rt.rotations !== rotations;
				if (again) continue;
				// Bug 345: a draining generation that is not connected still owns this session. The router reports it released
				// (or back) and recover() runs again then (src/main.ts releaseRecovery), so this is not a recovery failure.
				if (error instanceof GenerationUnavailableError) {
					console.log(`recovery: conversation ${conv.id} waits for runtime slot ${error.slot} to release its session`);
					continue;
				}
				if (generation === this.generation && activityRecovery === this.activityRecoveryGeneration) {
					this.activityRecoveryFailedGeneration = activityRecovery;
					this.publishAllActivities();
				}
				if (generation !== this.generation) return; // Only the engine's connection was lost. The next one recovers again.
				if (!(error instanceof AgentSessionError)) this.emit(conv.id, "error", { message: say(HUB_TEXT.recoveryFailed, { error: errorMessage(error) }) });
				this.moveFailed(conv.id);
			}
		}
	}

	/**
	 * `images` are names of files already uploaded to the media folder; unknown names are dropped. `rawMode` is `input.text` `mode`.
	 * `onReceipt` (bug 717) runs once it is settled what became of the text, before the engine is asked for anything; a text that is
	 * neither stored nor taken throws instead. The same `submissionId` again answers with the message stored the first time.
	 */
	async sendText(convId: string, text: string, src: Source, trust: Trust, images: string[] = [], referenceIds?: unknown, checked = false, submissionId?: string, principal: string | null = null, rawMode?: unknown,
		onReceipt?: (receipt: TextReceipt) => void): Promise<void> {
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
		const mode = this.sendModeOf(convId, text, rawMode);
		this.refuseLockedAgent(convId);
		this.requireVisibleAgent(convId);
		if (submissionId !== undefined && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(submissionId)) throw new SecurityRuntimeError("held_conflict");
		const known = submissionId === undefined ? null : this.store.submittedMessage(convId, submissionId);
		if (known !== null) return onReceipt?.({ state: "stored", messageSeq: known });
		const context = { ...(submissionId ? { key: JSON.stringify(["message", convId, submissionId]), submissionId } : {}),
			snapshot: structuredClone({ text, src, trust, images, referenceIds, ...(mode ? { mode } : {}) }) };
		if (this.options.guard?.existing(context)) return onReceipt?.({ state: "held" });
		const conv = this.store.getConversation(convId);
		if (!conv) throw new Error(`unknown_conversation:${convId}`);
		const body = text.trim();
		const source = structuredClone(src);
		const references = structuredClone(resolveMessageReferences(this.store, convId, referenceIds));
		if (references.some((reference) => reference.attachments?.length)) {
			return this.sendDocuments({ convId, text, src: source, trust, images, referenceIds, attachments: [], submissionId, principal, mode, ...(onReceipt ? { onReceipt } : {}) });
		}
		if (this.options.versionReport && images.length === 0 && references.length === 0 && isVersionCommand(body)) {
			onReceipt?.({ state: "done" });
			this.emit(convId, "notice", { kind: "version", level: "info", message: await this.options.versionReport() });
			return;
		}
		if (this.options.usageReport && images.length === 0 && references.length === 0 && isUsageCommand(body)) {
			onReceipt?.({ state: "done" });
			this.emit(convId, "notice", { kind: "usage", level: "info", message: await this.options.usageReport() });
			return;
		}
		const compact = images.length === 0 && references.length === 0 ? compactInstructions(body) : null;
		const dir = this.options.media?.dir;
		const attached = dir ? [...new Set(images)].filter((n) => mediaFile(dir, n)).slice(0, MAX_ATTACHMENTS) : [];
		const prompt = referencedInput(body, attached, references, [], mode);
		if (prompt.images.length > MAX_ATTACHMENTS) throw new MessageReferenceError("too_many_reference_images");
		if (references.some((reference) => reference.images?.some((name) => !dir || !mediaFile(dir, name)))) {
			throw new MessageReferenceError("message_reference_images_unavailable");
		}
		if (!body && attached.length === 0 && references.length === 0) return onReceipt?.({ state: "done" });
		const attachmentSnapshot = this.attachments(prompt.images);
		const send = async (receipt?: (ref: SecurityReceipt) => void) => {
			this.requireVisibleAgent(convId);
			if (receipt && prompt.images.some((name) => !dir || !mediaFile(dir, name))) throw new SecurityRuntimeError("dispatch_failed");
			// A message stored now would cancel the session replacement in progress (it admits no new user message).
			if (compact !== null && this.rt(convId).rotating) return this.refuseCompact(convId, COMPACT_REFUSED.session, receipt !== undefined);
			const input = this.store.acceptMainUser(convId, {
				text: body, src: source, trust, ...(attached.length ? { images: attached } : {}),
				...(references.length ? { references } : {}), ...(mode ? { mode } : {}),
			}, receipt, compact !== null, submissionId);
			// Only the live frame names the submission, as for documents: the stored message keeps its shape.
			this.publishStored(submissionId === undefined ? input : { ...input, data: { ...(input.data as Record<string, unknown>), submissionId } });
			onReceipt?.({ state: "stored", messageSeq: input.seq });
			this.decisions?.refresh();
			if (compact !== null) return this.manualCompact(convId, input.seq, compact, receipt !== undefined);
			const message = this.enterLine(input.seq, { text: prompt.text,
				options: { images: prompt.images, attachmentSnapshot, protectedPayload: receipt !== undefined, originalText: body } });
			const rotationDone = this.rt(convId).rotationDone;
			if (rotationDone) await rotationDone;
			if (this.closeUncertain(convId)) {
				if (this.closeRecoveries.get(convId)?.exhausted) {
					if (receipt) throw new SecurityRuntimeError("dispatch_unknown");
					throw new Error("session_close_recovery_exhausted");
				}
				this.scheduleCloseRecovery(convId);
				this.emit(convId, "notice", { kind: "session-close-recovery", level: "info",
					message: say(HUB_TEXT.closeChecking) });
				return;
			}
			await this.passLine(convId, message);
		};
		// The approved closure owns the inspected references, body and image bytes. Never re-resolve reference ids.
		const found = checked ? null : this.options.guard?.check([prompt.text]);
		if (found) {
			this.options.guard!.hold(convId, "message", found, send, body, context);
			onReceipt?.({ state: "held" });
			return;
		}
		await send();
	}

	/**
	 * Documents enter through one Store transaction after the exact manifest is inspected. This path has no command
	 * shortcuts, and a held send keeps its fixed plan: release fails if the prepared content changed meanwhile.
	 */
	async sendDocuments(input: { convId: string; text: string; src: Source; trust: Trust; images: string[]; referenceIds: unknown; attachments: string[]; submissionId: string | undefined; principal: string | null; reply?: (frame: unknown) => void; mode?: unknown; onReceipt?: (receipt: TextReceipt) => void }): Promise<void> {
		const { convId, text, src, trust, images, referenceIds, attachments, submissionId, principal } = input;
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
		const mode = this.sendModeOf(convId, text, input.mode);
		this.refuseLockedAgent(convId);
		this.requireVisibleAgent(convId);
		const documents = this.options.documents;
		if (!documents) throw new AttachmentStoreError("attachment_provider_invalid", 503);
		if (principal === null) throw new AttachmentStoreError("attachment_owner_inactive", 403);
		if (submissionId === undefined) throw new AttachmentStoreError("invalid_attachment_input", 400);
		const context = { key: JSON.stringify(["message", convId, submissionId]), submissionId,
			snapshot: structuredClone({ text, src, trust, images, referenceIds, attachments, ...(mode ? { mode } : {}) }) };
		// An approved hold is already an accepted submission: the plan below returns its receipt or refuses a changed payload.
		const held = this.options.guard?.existing(context);
		if (held && held.status !== "sent") return input.onReceipt?.({ state: "held" });
		const references = structuredClone(resolveMessageReferences(this.store, convId, referenceIds));
		const dir = this.options.media?.dir;
		const attached = dir ? [...new Set(images)].filter((n) => mediaFile(dir, n)) : [];
		const plan = await documents.plan({ convId, principal, text, images: attached, references, src: structuredClone(src), trust, submissionId, attachments, ...(mode ? { mode } : {}) });
		const imageSnapshot = this.attachments(attached);
		const send = async (receipt?: (ref: SecurityReceipt) => void) => {
			this.requireVisibleAgent(convId);
			const accepted = documents.commit(plan, receipt);
			const stored = this.store.getEvent(accepted.messageSeq);
			// Only the live frame names the submission: the stored message and its request digest keep their shape.
			const echoed = stored && { ...stored, data: { ...(this.withAttachmentState(stored).data as Record<string, unknown>), submissionId } };
			input.onReceipt?.({ state: "stored", messageSeq: accepted.messageSeq });
			if (!accepted.fresh) {
				if (echoed) input.reply?.({ v: PROTOCOL_VERSION, id: this.nextId("e"), ts: echoed.ts, conv: echoed.conv, type: echoed.type, data: echoed.data, seq: echoed.seq });
				return;
			}
			if (echoed) this.publishStored(echoed);
			this.decisions?.refresh();
			const prompt = referencedInput(plan.body, attached, references, accepted.attachments, mode);
			const message = this.enterLine(accepted.messageSeq, { text: prompt.text, options: { images: prompt.images,
				attachmentSnapshot: imageSnapshot, protectedPayload: receipt !== undefined, documents: accepted.attachments, originalText: plan.body } });
			const rotationDone = this.rt(convId).rotationDone;
			if (rotationDone) await rotationDone;
			if (this.closeUncertain(convId)) {
				this.scheduleCloseRecovery(convId);
				return;
			}
			await this.passLine(convId, message);
		};
		if (plan.findings) {
			this.options.guard?.hold(convId, "message", [...plan.findings], send, plan.body, context);
			input.onReceipt?.({ state: "held" });
			return;
		}
		await send();
	}

	/**
	 * The live session's provider, API and input types pick the representation; a client never supplies them. A native
	 * route also needs a host that registered this gateway's resolver, otherwise support is unproven and pages are used.
	 */
	async documentRoute(convId: string): Promise<"native-document" | "pages" | "ocr"> {
		const conv = this.store.getConversation(convId);
		if (!conv) throw new Error(`unknown_conversation:${convId}`);
		const { sessionId } = await this.ensureSession(conv);
		const state = await this.requireOmo().command<{ model?: { input?: unknown; provider?: unknown; api?: unknown } | null }>("get_state", { sessionId });
		const input = state.model?.input;
		if (!Array.isArray(input)) throw new Error("model_capability_unknown");
		if (!input.includes("image")) return "ocr";
		const publicRoute = (state.model?.provider === "openai" && state.model?.api === "openai-responses") ||
			(state.model?.provider === "anthropic" && state.model?.api === "anthropic-messages");
		return publicRoute && this.rt(convId).documentResolver === true ? "native-document" : "pages";
	}

	emitNotice(convId: string, kind: string): void {
		this.emit(convId, "notice", { kind, level: "warning", message: kind });
	}

	/** Rotates the read secret on every native open; a failed bind leaves only a refused tool. */
	private async bindDocuments(conv: ConversationInfo, sessionId: string, sessionPath: string, rt: ConvRuntime, generation: number): Promise<void> {
		const documents = this.options.documents;
		if (!documents || !rt.durableId) return;
		const issued = documents.bindings.bind({
			role: conv.agentId ? "agent" : "main", agentId: conv.agentId ?? null, convId: conv.id, convEpoch: 1, lifecycleEpoch: documents.lifecycleEpoch(conv.id),
			sessionPath, durableSessionId: rt.durableId,
		}, () => generation === this.generation && rt.sessionId === sessionId);
		rt.documentIncarnation = issued.identity.sessionIncarnation;
		const last = this.store.getEvent(this.store.lastSeq(conv.id, "main.input"));
		const data = last?.data as { input_id?: unknown; session_path?: unknown } | undefined;
		const inputId = typeof data?.input_id === "string" && data.session_path === sessionPath ? data.input_id : null;
		if (last && inputId) documents.bindings.setInput(conv.id, issued.identity.sessionIncarnation, inputId, last.seq);
		try {
			const bound = await this.requireOmo().command<{ documentResolver?: unknown } | null>("extension_request", { sessionId, name: "zgw.attachment_bind", data: { secret: issued.secret, identity: issued.identity, inputId } });
			const protocol = this.requireOmo().protocolInfo as { capabilities?: unknown } | null;
			rt.documentResolver = bound?.documentResolver === true && Array.isArray(protocol?.capabilities) && protocol.capabilities.includes("document_content_v1");
		} catch (error) {
			documents.bindings.retire(conv.id);
			rt.documentResolver = false;
			console.error(`attachment read bind failed (${conv.id}): ${errorMessage(error)}`);
		}
	}

	/** The extension signs with this id, so it must learn it before the native turn can call the tool. */
	private async announceDocumentInput(sessionId: string, incarnation: string, inputId: string): Promise<void> {
		try { await this.requireOmo().command("extension_request", { sessionId, name: "zgw.attachment_input", data: { sessionIncarnation: incarnation, inputId } }); }
		catch (error) { console.error(`attachment read input failed: ${errorMessage(error)}`); }
	}

	/** Reserve gateway report admission before its HTTP body is parsed. The source
	 * is not known yet, so this short request conservatively holds every conversation.
	 * It never waits for a worker run or interrupts native work.
	 */
	async admitWorkRequest(operation: () => Promise<Response>): Promise<Response> {
		if (this.maintenanceId) return Response.json({ error: "maintenance_held" }, { status: 503 });
		const release = this.reserveAdmission();
		if (!release) return Response.json({ error: "session_rotating" }, { status: 409 });
		try { return await operation(); }
		finally { release(); }
	}

	/**
	 * Bug 666: the recovery of the works after a reconnect. While a session is being replaced admitWorkRequest refuses it, and nothing would
	 * run it again before the next reconnect, so every work would stay unwatched. It waits for the end of the replacement instead.
	 * Bug 342: once it runs, it holds no new session back. A work belongs to a conversation and not to that conversation's session, its
	 * reports wait for the next one, and recover() looks at a conversation again after its session was replaced.
	 */
	async admitWorkRecovery(operation: () => Promise<Response>): Promise<Response> {
		for (;;) {
			const replacing = [...this.runtime.values()].flatMap((rt) => rt.rotationDone ?? []);
			if (replacing.length === 0) break;
			await Promise.all(replacing);
		}
		if (this.maintenanceId) return Response.json({ error: "maintenance_held" }, { status: 503 });
		this.recoveries++;
		try { return await operation(); }
		finally { this.recoveries--; }
	}

	private reserveAdmission(): (() => void) | null {
		if (this.maintenanceId) return null;
		if ([...this.runtime.values()].some((rt) => rt.rotating)) return null;
		this.admissions++;
		return () => { this.admissions--; };
	}

	/**
	 * Work 5417268e: what the user did in the works' own conversations and main has not read, for the input that goes out now. A note that an
	 * input of this session already carries waits for that one. An input main never read ends with its turn, so its notes go with the next.
	 */
	private userNotesFor(convId: string): UserNote[] {
		const path = this.store.getConversation(convId)?.threadId;
		const inputs = (this.store.mainTurn(convId)?.inputs ?? []).map((input) => input.data as MainInput);
		const carried = new Set(inputs.filter((input) => input.session_path === path).flatMap((input) => input.user_notes ?? []));
		return this.store.unreadUserNotes(convId).filter(({ id }) => !carried.has(id)).slice(0, USER_NOTES_PAGE);
	}

	/** Work 5417268e: the stored pictures of a message to a work, as the engine takes them. */
	pictures(names: readonly string[]): { type: "image"; data: string; mimeType: string }[] {
		return this.attachments([...names]).images;
	}

	private workSummary(conv: string) {
		return this.store.openWorks(conv)
			.map((work) => ({
				id: work.id, title: work.title, cwd: work.cwd, status: work.status,
				status_reason: work.statusReason, latest_command_seq: work.latestCommandSeq, updated_at: work.updatedAt,
			}));
	}

	/**
	 * Hub is the sole main-input writer. One wake spans admission, ACK, and the active agent run.
	 * Later updates remain in Store and are read by zgw_work_list; they are not queued as more wakes.
	 */
	notifyWorkUpdates(convId: string): Promise<void> {
		if (this.maintenanceId) return Promise.resolve();
		const rt = this.rt(convId);
		const source = this.store.mainTurn(convId)?.source;
		if (source && source.origin !== "user" && source.origin !== "work_update") return Promise.resolve();
		if (this.omoStatus !== "ready") return Promise.resolve();
		if (rt.rotating || this.closeUncertain(convId)) return Promise.resolve();
		// Work 6f7ef2d9: a wake now would start another main turn and hold the scheduled forced new session; the new session gets it.
		if (this.takeovers.has(convId)) return Promise.resolve();
		// Bug 718: an owner message is being sent. The engine must not start the turns of both at once (`wakeStarting`); the line asks again.
		if (this.lines.has(convId)) return Promise.resolve();
		if (rt.waking) return rt.waking;
		if (rt.wake) return Promise.resolve();
		// Work 3733c3bb: the turn of the cleanup notice is starting; its end asks again.
		if (rt.wakeStarting) return Promise.resolve();
		// Bug 1001: the line asks again once the next engine runs, and the end of the turn does.
		if (this.waitsForNextEngine(convId)) return Promise.resolve();
		const waiting = this.store.unreportedWorkUpdates(convId).filter((update) => !rt.notified.has(update.id)).map((update) => update.id);
		if (waiting.length === 0) return Promise.resolve();
		const retry = rt.reportRetry;
		if (retry !== null && retry.timer !== null && retry.session === rt.sessionId && waiting.every((id) => retry.tried.has(id))) return Promise.resolve();
		const generation = this.generation;
		const flight = this.injectWorkUpdates(convId, generation).then(() => this.endReportRetry(rt), (error) => {
			if (this.omoStatus !== "ready" || generation !== this.generation) return;
			this.retryReports(convId, waiting, errorMessage(error));
		}).finally(() => {
			if (rt.waking !== flight) return;
			rt.waking = null;
			// agent_settled may precede the RPC ACK. Do not strand updates arriving in that interval; after a failure only a newer one goes now.
			void this.notifyWorkUpdates(convId);
		});
		rt.waking = flight;
		return flight;
	}

	/**
	 * Bug 997: main's session cannot be opened, so its reports are tried again after a wait that grows. The chat gets the first failure and,
	 * once, what to do when it stays; every failure is in the gateway's log.
	 */
	private retryReports(convId: string, tried: readonly string[], error: string): void {
		const rt = this.rt(convId);
		const failures = (rt.reportRetry?.failures ?? 0) + 1;
		this.endReportRetry(rt);
		const ms = Math.min(REPORT_RETRY_MS * 2 ** (failures - 1), REPORT_RETRY_MAX_MS);
		console.error(`work reports not given to ${convId} (failure ${failures}, next try in ${ms} ms): ${error}`);
		if (failures === 1) this.emit(convId, "error", { message: say(HUB_TEXT.workNotifyFailed, { error }) });
		if (failures === REPORT_RETRY_TELL) this.emit(convId, "notice", { kind: "work-reports-waiting", level: "error", message: say(HUB_TEXT.workReportsWaiting, { error }) });
		const retry: ReportRetry = { failures, tried: new Set(tried), session: rt.sessionId, timer: null };
		rt.reportRetry = retry;
		const again = () => {
			retry.timer = null;
			void this.notifyWorkUpdates(convId);
		};
		const schedule = this.options.reportRetry?.setTimeout;
		retry.timer = schedule ? schedule(again, ms) : setTimeout(again, ms);
	}

	private endReportRetry(rt: ConvRuntime): void {
		if (rt.reportRetry?.timer != null) (this.options.reportRetry?.clearTimeout ?? clearTimeout)(rt.reportRetry.timer);
		rt.reportRetry = null;
	}

	/** Work 0f5a41be: the number of works for which the gateway will wake this conversation by itself (WorkWatcher). Its session's goal rests meanwhile. */
	setMainWaits(convId: string, works: number): void {
		const waits = this.mainWaits.get(convId);
		// A registered agent starts no works, and its session has no such part.
		if (!waits && this.store.getConversation(convId)?.agentId) return;
		if (!waits) this.mainWaits.set(convId, { works, pending: true, sending: false, failure: null, failures: 0, retrying: false, heard: [] });
		else if (waits.works !== works) {
			waits.works = works;
			waits.pending = true;
		}
		void this.sendMainWaits(convId);
	}

	/**
	 * Bug 1024: the number of required questions of an attached work that wait for the user. An instruction ends the engine's wait of such a
	 * question and leaves its card open, so the card says whether the work still waits, and the work's goal rests meanwhile.
	 */
	private setWorkWaits(scope: string): void {
		if (this.decisions && this.mainWaits.has(scope)) this.setMainWaits(scope, this.decisions.waitingQuestions(scope));
	}

	/** Work 0f5a41be: the session opened, was attached again or asks after a reload (one conversation), or the goal switch changed (all): the bridge reads both again. */
	resendMainWaits(convId?: string): void {
		for (const [id, waits] of this.mainWaits) {
			if (convId !== undefined && id !== convId) continue;
			waits.pending = true;
			void this.sendMainWaits(id);
		}
	}

	/** Sends the latest number once. A failure stays pending, is tried again and never reaches a turn. */
	private async sendMainWaits(convId: string): Promise<void> {
		const waits = this.mainWaits.get(convId);
		if (!waits || waits.sending) return;
		waits.sending = true;
		try {
			while (waits.pending && this.mainWaits.get(convId) === waits) {
				const rt = this.runtime.get(convId);
				// The report that ended the last wait goes first, so main gets one turn from it and not one from the goal too.
				if (waits.works === 0 && rt?.waking) {
					await rt.waking;
					continue;
				}
				const sessionId = rt?.sessionId ?? this.uiOwners.get(convId)?.sessionId;
				if (!sessionId) return;
				waits.pending = false;
				await answered(this.requireOmo().command("extension_request", { sessionId, name: MAIN_WAITS_RPC, data: { works: waits.works } }), MAIN_WAITS_RPC, MAIN_WAITS_ANSWER_MS);
				waits.failure = null;
				waits.failures = 0;
			}
		} catch (error) {
			waits.pending = true;
			if (this.mainWaits.get(convId) === waits && !(error instanceof OmoCommandError && error.code === MAIN_WAITS_UNKNOWN)) {
				// Tried again, so the same failure is logged once.
				const failure = errorMessage(error);
				if (waits.failure !== failure) console.error(`main waits send failed (${convId}): ${failure}`);
				waits.failure = failure;
				this.retryMainWaits(convId, waits);
			}
		} finally {
			waits.sending = false;
			for (const done of waits.heard.splice(0)) done();
		}
	}

	/** Bug 1024: the last change can be the one that failed, and nothing else may come to send it. */
	private retryMainWaits(convId: string, waits: { failures: number; retrying: boolean }): void {
		if (waits.retrying) return;
		waits.retrying = true;
		setTimeout(() => {
			waits.retrying = false;
			if (this.mainWaits.get(convId) === waits) void this.sendMainWaits(convId);
		}, Math.min(MAIN_WAITS_RETRY_MAX_MS, MAIN_WAITS_RETRY_MS * 2 ** waits.failures++)).unref();
	}

	/**
	 * Work 0f5a41be: resolves when the sends under way have ended, after `limitMs` at the latest. Main has just handed a work something, and
	 * its turn can end as soon as the tool answers: the goal would go on before the session hears of the work.
	 */
	async mainWaitsHeard(limitMs = MAIN_WAITS_HEARD_MS): Promise<void> {
		const sends = [...this.mainWaits.values()].filter(({ sending }) => sending).map(({ heard }) => new Promise<void>((resolve) => { heard.push(resolve); }));
		if (sends.length === 0) return;
		const limit = Promise.withResolvers<void>();
		const timer = setTimeout(limit.resolve, limitMs);
		await Promise.race([Promise.all(sends), limit.promise]);
		clearTimeout(timer);
	}

	private async injectWorkUpdates(convId: string, generation: number): Promise<void> {
		this.collaboration?.retire(convId);
		const conv = this.store.getConversation(convId);
		if (!conv) return;
		const { sessionId } = await this.ensureSession(conv);
		if (this.omoStatus !== "ready" || generation !== this.generation || this.lines.has(convId)) return;
		const rt = this.rt(convId);
		// Usage leak 6: one wake carries the oldest WORK_WAKE_UPDATES, the page zgw_work_list filter unreported returns.
		// The rest stay out of rt.notified, so notifyWorkUpdates wakes main again after this turn.
		const updates = this.store.unreportedWorkUpdates(convId).filter((update) => !rt.notified.has(update.id)).slice(0, WORK_WAKE_UPDATES);
		if (updates.length === 0) return;
		const sessionPath = this.store.getConversation(convId)?.threadId;
		if (!sessionPath) return;
		const handoff = this.store.getSessionMeta(convId).handoff;
		const source: MainInputSource = {
			origin: "work_update",
			input_ref: { update_ids: updates.map((update) => update.id), notification_id: crypto.randomUUID() },
		};
		const notes = this.userNotesFor(convId);
		const input = this.emit(convId, "main.input", { ...source, session_path: sessionPath, handoff, ...(notes.length > 0 ? { user_notes: notes.map(({ id }) => id) } : {}) });
		if (!input) return;
		const released = Promise.withResolvers<void>();
		const wake: WorkWake = { input, release: released.resolve };
		rt.wake = wake;
		for (const update of updates) rt.notified.add(update.id);
		let room = WORK_WAKE_DETAILS;
		const works = this.workSummary(convId);
		// Bug 879: a report that ends a work ends it only when no newer command came. Main took the kind of the report for the state of the work.
		const notClosed = ({ kind, workId }: WorkUpdate) => {
			const open = kind === "completed" || kind === "failed" || kind === "cancelled" ? works.find(({ id }) => id === workId) : undefined;
			return open ? { not_closed: { status: open.status, latest_command_seq: open.latest_command_seq } } : {};
		};
		const carried = updates.map((update) => {
			const size = JSON.stringify(update.details ?? null).length;
			const fits = size <= room;
			if (fits) room -= size;
			return { id: update.id, work_id: update.workId, title: this.store.getWork(update.workId)?.title, kind: update.kind, command_seq: update.commandSeq,
				received_at: update.receivedAt, summary: update.summary, ...(fits ? { details: update.details } : { details_left_out: true }),
				...(instructionDone(update) ? { instruction_done: true } : {}), ...notClosed(update) };
		});
		const receipt = this.requireOmo().command("send_custom_message", {
			sessionId, customType: "zgw.work_update", display: false, triggerTurn: true, deliverAs: "followUp",
			details: source.input_ref,
			content: JSON.stringify({
				...source.input_ref, handoff, works,
				updates: carried, ...(notes.length > 0 ? { user_notes: userNotesForMain(notes) } : {}),
				instruction: "These are the whole reports, so do not read them again. Publish the result of all of them with one zgw_work_publish call. Do not repeat the published text." +
					(carried.some((update) => "details_left_out" in update) ? " An update with details_left_out was too long for this message: read it with zgw_work_list filter unreported." : "") +
					// Bug 767: such a work stays open until main goes on with it or closes it.
					(updates.some(instructionDone) ? " An update with instruction_done finished its instruction only: that work is still open and waits. " +
						"Send its next instruction with zgw_work_send, or close it with zgw_work_close when its goal is met." : "") +
					(carried.some((update) => "not_closed" in update) ? " An update with not_closed did not end its work: a newer command came after the one it answers. " +
						"That work goes on, so do not say that it is finished." : ""),
			}),
		}).then(() => {
			if (generation === this.generation && this.omoStatus === "ready") this.store.ackMainInput(input);
			return "ack" as const;
		});
		if (!rt.running) rt.wakeStarting = input;
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			const outcome = await Promise.race([
				receipt,
				released.promise.then(() => "released" as const),
				new Promise<"timeout">((resolve) => {
					timer = setTimeout(() => resolve("timeout"), this.options.workNotificationAckMs ?? 30_000);
				}),
			]);
			if (outcome === "timeout" && generation === this.generation && this.omoStatus === "ready" && rt.wake === wake) {
				const acknowledged = await this.reconcileWorkInput(input, sessionId, generation);
				if (!acknowledged && generation === this.generation && this.omoStatus === "ready" && rt.wake === wake) {
					this.emit(convId, "notice", {
						kind: "work-input-receipt-unknown", level: "warning",
						input_seq: input.seq, message: say(HUB_TEXT.workReceiptUnknown),
					});
				}
			}
		} finally {
			clearTimeout(timer);
			this.endWakeStart(convId, input);
		}
	}

	/** Work 0f5a41be: wakes each main whose prompt cache is about to end while a work runs, and arms one timer for the next one. */
	refreshCacheWarm(): void {
		clearTimeout(this.warmTimer);
		this.warmTimer = undefined;
		if (!this.options.cacheWarm) return;
		const now = this.now();
		let next = Infinity;
		for (const conv of this.store.listConversations()) {
			if (conv.agentId) continue;
			const plan = this.cachePlan(conv.id);
			if (plan && plan.dueAt <= now) void this.warmCache(conv);
			else if (plan) next = Math.min(next, plan.dueAt);
			if (this.rt(conv.id).warmHold && !this.options.cacheWarm.running(conv.id)) void this.releaseWarmHold(conv.id);
		}
		if (next === Infinity) return;
		const schedule = this.options.cacheWarm.setTimeout;
		const wake = () => this.refreshCacheWarm();
		const timer = schedule ? schedule(wake, next - now) : setTimeout(wake, next - now);
		timer.unref?.();
		this.warmTimer = timer;
	}

	private cachePlan(convId: string): ReturnType<typeof cacheWarmPlan> {
		const cache = this.store.getPromptCache(convId);
		const plan = cacheWarmPlan(cache, this.now(), this.options.cacheWarm?.lifetimeMs ?? cache?.lifetimeMs);
		return plan && this.options.cacheWarm?.running(convId) ? plan : null;
	}

	/** Main runs, is about to run, or must not run now. */
	private cacheWarmBlocked(convId: string): boolean {
		const rt = this.rt(convId);
		return this.omoStatus !== "ready" || this.maintenanceId !== null || rt.rotating || this.takeovers.has(convId) || this.closeUncertain(convId) ||
			this.lines.has(convId) || rt.running || rt.admitting > 0 || rt.waking !== null || rt.wake !== null || rt.wakeStarting !== null || rt.summary !== null ||
			this.settling.has(convId) || this.hasUnfinishedTurn(convId) || this.providerRetries.at(convId) !== null ||
			// A report that waits for main is the wake.
			this.store.unreportedWorkUpdates(convId).some((update) => !rt.notified.has(update.id));
	}

	/** One hidden turn, so main reads its whole conversation once more before the provider forgets it. A failure is not tried again before main's next answer. */
	private async warmCache(conv: ConversationInfo): Promise<void> {
		const rt = this.rt(conv.id);
		if (rt.warming || rt.opening || this.cacheWarmBlocked(conv.id)) return;
		const generation = this.generation;
		let started = false;
		rt.warming = true;
		try {
			// The engine unloads an idle session, so this can take a while: everything is looked at again.
			const { sessionId } = await this.ensureSession(conv);
			const cache = this.store.getPromptCache(conv.id);
			const plan = this.cachePlan(conv.id);
			if (!cache || !plan || plan.dueAt > this.now() || generation !== this.generation || this.cacheWarmBlocked(conv.id)) return;
			this.store.setPromptCache(conv.id, { ...cache, tried: true, hidden: true });
			const answer = await this.requireOmo().command<{ outcome?: unknown }>("extension_request", { sessionId, name: CACHE_WARM_RPC, data: { endsAt: plan.endsAt } });
			started = answer.outcome === "started";
			if (started) rt.warmHold = true;
		} catch (error) {
			console.error(`cache keep-alive failed (${conv.id}): ${errorMessage(error)}`);
		} finally {
			if (!started) {
				rt.warming = false;
				if (!rt.hidden) this.storeHidden(conv.id, false);
			}
		}
	}

	private async releaseWarmHold(convId: string): Promise<void> {
		const rt = this.rt(convId);
		if (!rt.sessionId || rt.running || rt.warming) return;
		rt.warmHold = false;
		try {
			await this.requireOmo().command("extension_request", { sessionId: rt.sessionId, name: CACHE_WARM_RPC, data: { release: true } });
		} catch (error) {
			rt.warmHold = true;
			console.error(`cache keep-alive release failed (${convId}): ${errorMessage(error)}`);
		}
	}

	private storeHidden(convId: string, hidden: boolean): void {
		const cache = this.store.getPromptCache(convId);
		if (cache && cache.hidden !== hidden) this.store.setPromptCache(convId, { ...cache, hidden });
	}

	private hideTurn(convId: string, hidden: boolean): void {
		this.rt(convId).hidden = hidden;
		// The provider's refusal of a keep-alive is not tried again.
		if (convId === "main") this.mainProviderRetryStopped = hidden;
		this.storeHidden(convId, hidden);
	}

	private workInputAcknowledged(input: StoredEvent): boolean {
		return this.store.eventsFor(input.conv, "main.input.ack", input.seq).length > 0;
	}

	private async reconcileWorkInput(input: StoredEvent, sessionId: string, generation: number, consumptionOnly = false): Promise<boolean> {
		if (consumptionOnly ? this.store.mainInputConsumed(input) : this.workInputAcknowledged(input)) return true;
		const data = input.data as MainInput;
		if (data.origin !== "work_update") return false;
		// A read that loses the timeout may still store evidence; only a later boundary may act on it.
		const ledger = await this.currentLedger(input.conv, sessionId, generation, this.options.workNotificationAckMs ?? 30_000);
		if (!ledger || this.rt(input.conv).sessionId !== sessionId) return false;
		if (this.store.ledgerWorkUpdate(ledger.sessionPath, data.input_ref.notification_id)) this.store.consumeMainInput(input);
		return consumptionOnly ? this.store.mainInputConsumed(input) : this.workInputAcknowledged(input);
	}

	private startMainTurn(conv: string): void {
		const source = this.store.mainConsumedSource(conv);
		if (!source) return;
		if (this.store.lastSeq(conv, "turn.started") > this.store.lastSeq(conv, "turn.completed")) return;
		this.emit(conv, "turn.started", source);
	}

	/** A settle belongs to a native run, not necessarily to the notification queued behind that run. */
	private async settleMainTurn(conv: string, sessionId: string): Promise<void> {
		const rt = this.rt(conv);
		const generation = this.generation;
		const run = rt.run;
		const wake = rt.wake;
		const authored = this.store.mainTurn(conv)?.inputs.filter(input => {
			const data: MainInput = JSON.parse(JSON.stringify(input.data));
			return data.origin !== "user" && data.origin !== "work_update";
		}) ?? [];
		if (authored.length) {
			const [ledger, state, runtime] = await Promise.all([
				this.currentLedger(conv, sessionId, generation),
				this.requireOmo().command<{ isStreaming?: boolean; pendingMessageCount?: number }>("get_state", { sessionId }),
				this.requireOmo().command<{ ownedInFlight?: number }>("extension_request", { sessionId, name: "zgw.agent_collaboration_runtime" }),
			]);
			if (!ledger || generation !== this.generation || rt.sessionId !== sessionId || rt.run !== run ||
				state.isStreaming !== false || state.pendingMessageCount !== 0 || runtime.ownedInFlight !== 0) return;
			for (const input of authored) {
				const data: MainInput = JSON.parse(JSON.stringify(input.data));
				const entry = this.ledgerInputEntry(ledger, data);
				const after = entry && this.ledgerAfter(ledger, entry);
				// The cooperative cancel interrupt ends its run with an aborted final message; that run is over, so it settles too.
				// A stopped reply to a root requester executes no request, so nothing else could ever settle it.
				const execution = data.origin === "agent_collaboration" || data.origin === "agent_tool_permission" || data.origin === "collaboration_stage" ? data.input_ref.activation_id : null;
				const cancelInterrupted = !!after && turnAborted(after) && execution !== null &&
					(this.store.cancelRequestedExecutions().some(row => row.activationId === execution) || this.store.agentReplyWithoutExecution(execution));
				if (!entry || !after || !(turnFinished(after) || cancelInterrupted)) return;
				const consumed = this.store.consumeMainInput(input, { entry, durableId: ledger.durableId });
				if (consumed) this.publishStored(consumed);
				switch (data.origin) {
					case "agent_collaboration": case "agent_tool_permission": case "collaboration_stage": {
						// An owner turn's stage continuation has no execution of its own to settle.
						const activation = data.input_ref.activation_id === null ? null : this.store.getAgentActivation(data.input_ref.activation_id);
						if (activation?.binding && activation.state === "consumed" && !activation.quiesced) {
							const evidence = { settlementId: `${ledger.durableId}:${ledger.leafId}`, ownedInFlight: runtime.ownedInFlight ?? -1, reconciled: true };
							this.store.settleAgentActivation({ activationId: activation.id, expectedRevision: activation.revision, ...evidence }, activation.binding);
							// A read held in this activation becomes resumable only at its exact settle.
							for (const hold of this.store.unsettledArtifactHolds(activation.id)) {
								this.store.settleArtifactRead(hold.id, evidence, activation.binding);
								this.resumeArtifactReview(hold.id);
							}
							this.finalizeCollaboration(activation.id);
						}
						break;
					}
					case "collaboration_artifact_read": {
						const binding = this.store.agentBinding(conv);
						if (binding && binding.inputId === data.input_id) this.store.settleArtifactRead(data.input_ref.holdId,
							{ settlementId: `${ledger.durableId}:${ledger.leafId}`, ownedInFlight: runtime.ownedInFlight, reconciled: true }, binding);
						break;
					}
					case "user": case "work_update": break;
					default: return collaborationNever(data);
				}
			}
		}
		try {
			if (this.store.mainConsumedSource(conv)?.origin !== "user" &&
				wake && !this.store.mainInputConsumed(wake.input)) {
				await this.reconcileWorkInput(wake.input, sessionId, generation, true);
			}
		} catch (error) {
			if (generation === this.generation && this.omoStatus === "ready") {
				this.emit(conv, "error", { message: say(HUB_TEXT.workReconcileFailed, { error: errorMessage(error) }) });
			}
		}
		// Without a move nothing is awaited here: the turn ends in the same step as its run.
		const goesOn = rt.handedOver !== null && await this.turnGoesOn(conv, sessionId, generation, rt.handedOver);
		if (generation !== this.generation || this.omoStatus !== "ready" || rt.sessionId !== sessionId || rt.run !== run) return;
		if (goesOn) return this.watchHandover(conv);
		const current = this.store.mainTurn(conv);
		let pendingWake = wake && !this.store.mainInputConsumed(wake.input) ? wake : null;
		const pendingInputs = current?.inputs.filter((input) => !this.store.mainInputConsumed(input)) ?? [];
		const source = this.store.mainConsumedSource(conv);
		// ACKs and bootstrap/prior settles do not prove that a queued user input ran.
		if (current && source) {
			this.startMainTurn(conv);
			this.completeTurn(conv, "completed", pendingInputs.map((input) => input.seq));
		}
		if (source?.origin === "user" && pendingWake) {
			// The user completion is already published. Reconcile a missed custom
			// event afterward, without losing the notification's receipt fallback.
			try {
				await this.reconcileWorkInput(pendingWake.input, sessionId, generation, true);
			} catch (error) {
				if (generation === this.generation && this.omoStatus === "ready") {
					this.emit(conv, "error", { message: say(HUB_TEXT.workReconcileFailed, { error: errorMessage(error) }) });
				}
			}
			if (generation !== this.generation || this.omoStatus !== "ready" || rt.sessionId !== sessionId || rt.run !== run) return;
			if (this.store.mainInputConsumed(pendingWake.input)) {
				// Late proof belongs to the run just settled, not a second voice turn.
				this.emit(conv, "main.input.handled", { input_seq: pendingWake.input.seq, reason: "consumed_in_settled_run" });
				pendingWake = null;
			}
		}
		if (wake && !pendingWake && rt.wake === wake) {
			rt.wake = null;
			wake.release?.();
		}
		if (pendingInputs.some((input) => (input.data as MainInput).origin === "user")) {
			void this.reconcileMainUsers(conv, sessionId, generation);
		}
		void this.notifyWorkUpdates(conv);
	}

	/** Observe only at lifecycle boundaries; never wake, clear, or resend an uncertain input. */
	private async reconcileMainUsers(conv: string, sessionId: string, generation: number): Promise<void> {
		const rt = this.rt(conv);
		const run = rt.run;
		const turn = this.store.mainTurn(conv);
		const inputs = turn?.inputs.filter((input) => (input.data as MainInput).origin === "user"
			&& !this.store.mainInputConsumed(input)) ?? [];
		if (inputs.length === 0) return;
		const sending = new Set([...rt.unanswered].map((input) => input.seq));
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			const result = await Promise.race([
				Promise.all([
					this.currentLedger(conv, sessionId, generation),
					this.requireOmo().command<{
						isStreaming?: boolean; queueEpoch?: string; pendingMessageCount?: number;
						ordered?: { text: string; mode: string; clientInputId?: string }[];
					}>("get_state", { sessionId }),
				]),
				new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), this.options.workNotificationAckMs ?? 30_000); }),
			]);
			if (generation !== this.generation || this.omoStatus !== "ready" || rt.sessionId !== sessionId || rt.run !== run) return;
			const ledger = result?.[0] ?? null;
			const state = result?.[1] ?? null;
			let anchor: LedgerEntry | null = null;
			for (const input of inputs) {
				if (this.store.mainInputConsumed(input)) continue;
				const data = input.data as MainInput;
				const entry = data.input_id && ledger ? this.ledgerInputEntry(ledger, data) : null;
				if (entry) {
					if (!anchor || entry.ord > anchor.ord) anchor = entry;
					const consumed = this.store.consumeMainInput(input);
					if (consumed) this.publishStored(consumed);
				} else {
					const queued = state && data.input_id && state.ordered?.some((item) =>
						item.mode === "steer" && (data.native_identity ? item.clientInputId === data.input_id : item.text === data.wire_message));
					const kind = queued ? "user-input-queued" : this.workInputAcknowledged(input)
						? "user-input-consumption-unknown" : "user-input-receipt-unknown";
					const previous = this.store.eventsFor(conv, "notice", input.seq).at(-1);
					// Bug 718: what was still on its way when the turn before it ended is absent for that reason. The line tells when its answer is late.
					const onItsWay = !queued && sending.has(input.seq);
					if (!onItsWay && (previous?.data as { kind?: string } | undefined)?.kind !== kind) this.emit(conv, "notice", {
						kind, input_seq: input.seq, level: "warning",
						message: say(queued ? HUB_TEXT.inputQueued : HUB_TEXT.inputConsumptionUnknown),
					});
					const resumable = queued && data.native_identity && rt.atomicQueuedResume && state?.isStreaming === false;
					// Bug 718: an engine that is starting a turn also says it does not run. While it has not answered an older input, that is the
					// turn it starts, and this input, resumed now, would run before it. That turn takes the queue along.
					if (resumable && [...rt.unanswered].some((older) => older.seq < input.seq && !this.store.mainInputConsumed(older))) {
						rt.resumeHeld = true;
					} else if (resumable && typeof state.queueEpoch === "string") {
						// Atomic native compare-and-resume, not another prompt and not
						// a claim of consumption. Duplicate calls are native no-ops.
						this.emit(conv, "main.input.resume", { input_seq: input.seq });
						void this.requireOmo().command("resume_queued_input", {
							sessionId, clientInputId: data.input_id, queueEpoch: state.queueEpoch,
						}).catch((error) => {
							if (generation === this.generation && this.omoStatus === "ready" && rt.sessionId === sessionId) {
								this.emit(conv, "error", { message: say(HUB_TEXT.queuedResumeFailed, { error: errorMessage(error) }) });
							}
						});
					}
					// Bug 750: nothing is released while the engine owes its answer. It can hold a message in front of its queue for several turns,
					// and one released before it is queued is never resumed. The wait ends with the answer, the session or the connection.
					// Bug 72: native settled at least two turns past this input without it and is idle with an empty queue, so it
					// never runs. Release it from the turn (the input and its notice stay) instead of carrying it into every
					// later turn, where it kept the conversation's turn unfinished and held session rotation for good.
					if (!queued && !onItsWay && state?.isStreaming === false && state.pendingMessageCount === 0 && !rt.running &&
						this.store.carriedTurns(conv, input.seq, UNCONSUMED_INPUT_RELEASE_TURNS) >= UNCONSUMED_INPUT_RELEASE_TURNS) {
						this.emit(conv, "main.input.handled", { input_seq: input.seq, reason: "unconsumed_released" });
					}
				}
			}
			if (ledger && anchor && !rt.running) {
				const afterInput = this.ledgerAfter(ledger, anchor);
				if (afterInput && turnFinished(afterInput)) {
					this.emitMissedAnswers(conv, assistantTexts(afterInput));
					this.startMainTurn(conv);
					const pending = this.store.mainTurn(conv)?.inputs.filter((input) => !this.store.mainInputConsumed(input)) ?? [];
					this.completeTurn(conv, "completed", pending.map((input) => input.seq));
				}
			}
		} catch (error) {
			if (generation === this.generation && this.omoStatus === "ready" && rt.sessionId === sessionId) {
				this.emit(conv, "error", { message: say(HUB_TEXT.userInputReconcileFailed, { error: errorMessage(error) }) });
			}
		} finally {
			clearTimeout(timer);
		}
	}

	/** Bug 718: with this answer the engine gave the input its place, so a resume held for it is decided again. A running turn's end does it too. */
	private inputAnswered(convId: string, input: StoredEvent): void {
		const rt = this.rt(convId);
		if (!rt.unanswered.delete(input) || !rt.resumeHeld) return;
		rt.resumeHeld = false;
		if (rt.sessionId !== null && !rt.running) void this.reconcileMainUsers(convId, rt.sessionId, this.generation);
	}

	/** Bug 718: nothing written to a session that is gone is answered any more. */
	private endAnswerWaits(convId: string): void {
		const rt = this.rt(convId);
		rt.lineWait?.();
		rt.unanswered.clear();
		rt.resumeHeld = false;
	}

	/** Bug 718: the turn of this notice runs or will not start, so the engine queues or starts a message at once again. */
	private endWakeStart(convId: string, notice: object | null): void {
		const rt = this.rt(convId);
		if (notice === null || rt.wakeStarting !== notice) return; // A notice is released before its session is replaced, and ends here too.
		rt.wakeStarting = null;
		this.restartLine(convId);
	}

	/** The attached files as model image blocks, plus a line naming where they are on the Mac. */
	private attachments(names: string[]): { images: { type: "image"; data: string; mimeType: string }[]; note: string } {
		const media = this.options.media;
		if (!media || names.length === 0) return { images: [], note: "" };
		const images: { type: "image"; data: string; mimeType: string }[] = [];
		for (const name of names) {
			const file = mediaFile(media.dir, name);
			if (!file || statSync(file.path).size > PROMPT_IMAGE_MAX_BYTES) continue;
			images.push({ type: "image", data: readFileSync(file.path).toString("base64"), mimeType: file.type });
		}
		const where = media.hostDir ?? media.dir;
		return { images, note: `[첨부 이미지 ${names.length}장: ${names.map((n) => `${where}/${n}`).join(", ")}]` };
	}

	/**
	 * Opens an agent conversation's next session now, after a rotation that asked for it, so a saved definition is applied
	 * without a user message (ensureSession records agent.applied). Main never opens here: its rotation behaviour is unchanged.
	 */
	async openAgentSession(convId: string): Promise<boolean> {
		const conv = this.store.getConversation(convId);
		if (!conv || conv.agentId === null) return false;
		await this.ensureSession(conv);
		return true;
	}

	/**
	 * Moves the conversation to a fresh omo session file. The chat history stays; the old session file stays on disk,
	 * and the next prompt carries a short note with the recent exchange (the handoff) so the new session has context.
	 */
	async rotateSession(convId: string, reason: RotationReason): Promise<ConversationInfo> {
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
		// The size, age and compaction rotations of an agent session that is still finishing its work stay as they were.
		if (reason === "manual") this.refuseLockedAgent(convId);
		this.requireVisibleAgent(convId);
		// Only then: every other rotation goes from these checks to its latch without a wait in between.
		if (reason === "manual" && this.autoContinuing(convId)) {
			await this.endContinuation(convId);
			if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
		}
		const conv = this.store.getConversation(convId);
		if (!conv) throw new Error(`unknown_conversation:${convId}`);
		const rt = this.rt(convId);
		const forced = reason === "size" || reason === "compactions";
		const takeover = reason === "manual_force";
		const residue = this.residualTurn(convId, reason);
		if (rt.rotating || (this.rotationHeldFor(convId, forced) && residue === null)) throw new Error("turn_running");
		if (this.omoStatus !== "ready" || this.closeUncertain(convId)) throw new Error("session_ownership_unknown");
		const generation = this.generation;
		const from = conv.threadId;
		const admittedUser = this.store.lastSeq(convId, "message.user");
		const handoffThrough = this.store.recentEvents(convId, 1).at(-1)?.seq ?? 0;
		const latch = Promise.withResolvers<void>();
		rt.rotating = true;
		rt.rotations++;
		rt.rotationDone = latch.promise;
		rt.finishRotation = latch.resolve;
		this.emit(convId, "session.transition", { active: true, label: say(HUB_TEXT.sessionTransition) }, false);
		try {
			// Todo 16 (F15): a managed agent's file the gateway has no identity record for (a file from before the check) is never opened;
			// the rotation starts a new file for the conversation instead, which gets its own identity at its first open.
			if (this.unrecordedAgentFile(conv) || (from !== null && rt.identityRefused === from)) return this.retireRefusedAgentFile(convId, reason, from);
			let opened: OpenResult;
			try {
				opened = await this.ensureSession(conv, true);
			} catch (error) {
				// A refused file was closed again by its open and is not opened twice: start the new file the same way.
				if (error instanceof Error && (error.message === AGENT_SESSION_IDENTITY_MISMATCH || error.message === AGENT_SESSION_IDENTITY_UNRECORDED)) {
					return this.retireRefusedAgentFile(convId, reason, from);
				}
				throw error;
			}
			const { sessionId } = opened;
			const readiness = await this.requireOmo().command<{
				version?: number;
				status?: string;
				reason?: string;
				sessionId?: string;
				sessionPath?: string;
				waiting?: unknown;
				carry?: unknown;
			}>("extension_request", { sessionId, name: forced ? "zgw.continuity_readiness_forced" : takeover ? TAKEOVER_READINESS : "zgw.continuity_readiness" });
			if (takeover && readiness.status === "unknown" && NATIVE_BUSY.has(String(readiness.reason))) throw new Error("session_native_busy");
			const state = await this.requireOmo().command<{
				sessionId?: string;
				sessionFile?: string;
				isStreaming?: boolean;
				isCompacting?: boolean;
				isBashRunning?: boolean;
				pendingMessageCount?: number;
				retryAttempt?: number;
				pendingQuestions?: unknown[];
				thinkingLevel?: unknown;
				thinkingSelection?: unknown;
				thinkingLevelSource?: unknown;
			}>("get_state", { sessionId });
			const source = this.store.getConversation(convId)?.threadId;
			if (
				readiness.version !== 1 ||
				readiness.status !== "ready" ||
				typeof readiness.sessionId !== "string" ||
				typeof readiness.sessionPath !== "string" ||
				readiness.sessionId !== state.sessionId ||
				readiness.sessionPath !== state.sessionFile ||
				readiness.sessionPath !== source
			) {
				throw new Error(`session_ownership_unknown:${readiness.reason ?? "readiness_unavailable"}`);
			}
			if (
				state.isStreaming !== false ||
				state.isCompacting !== false ||
				state.isBashRunning !== false ||
				state.pendingMessageCount !== 0 ||
				state.retryAttempt !== 0 ||
				!Array.isArray(state.pendingQuestions) ||
				(!forced && state.pendingQuestions.length !== 0)
			) {
				throw new Error("session_native_busy");
			}
			// Bug 369: the level the next session of this conversation starts at. Read before close; without it, keep the old
			// session rather than start the next one at another level. Bug 432: never a fallback rung's level.
			const thinkingLevel = sessionThinkingLevel(state, readiness.sessionPath);
			if (!thinkingLevel) throw new Error("session_thinking_level_unknown");
			if (
				generation !== this.generation || this.omoStatus !== "ready" ||
				rt.sessionId !== sessionId ||
				from !== source ||
				this.store.lastSeq(convId, "message.user") !== admittedUser ||
				(this.rotationHeldFor(convId, forced) && (residue === null || this.residualTurn(convId, reason) !== residue))
			) {
				throw new Error("turn_running");
			}
			const entry = takeover ? this.takeovers.get(convId) : undefined;
			const answer = takeover ? readTakeoverReadiness(readiness) : null;
			if (entry && answer && this.takeoverWaiting(convId, entry, answer.waiting)) throw new Error("takeover_waiting");
			// Any rotation hands main's open waits of the closed session to the next one (inbox resume); bug 72.
			this.retireScopedQuestions(convId, sessionId);
			const retirement: SessionRetirement = {
				sessionId, sessionPath: source, from, reason, thinkingLevel,
				handoff: this.buildHandoff(convId, reason, source, handoffThrough, answer?.carry ?? null),
			};
			if (entry && answer) entry.rotated = { carry: answer.carry, memo: retirement.handoff };
			let closeAcknowledged = false;
			try {
				await this.requireOmo().command("close_session", { sessionId });
				closeAcknowledged = true;
				const listed = await this.requireOmo().command("list_sessions", { include_all: true, include_workers: true });
				if (
					generation !== this.generation || this.omoStatus !== "ready" ||
					this.targetSessionPresent(listed, sessionId, source)
				) {
					throw new Error("session_retirement_unconfirmed");
				}
			} catch (error) {
				this.emit(convId, "session.close.unknown", {
					...retirement,
					closeAcknowledged,
					message: errorMessage(error),
				});
				this.scheduleCloseRecovery(convId);
				throw error;
			}
			this.finishRetirement(convId, retirement);
			return this.store.getConversation(convId) ?? conv;
		} finally {
			rt.rotating = false;
			this.emit(convId, "session.transition", { active: false, label: null }, false);
			rt.finishRotation?.();
			rt.finishRotation = null;
			rt.rotationDone = null;
			if (this.omoStatus === "ready" && !this.closeUncertain(convId)) {
				if (this.store.pendingMainUsers(convId).length > 0) void this.recover();
				void this.notifyWorkUpdates(convId);
			}
		}
	}

	/**
	 * Bug 224: a manual rotation may retire a session whose main turn left only residue: inputs nothing runs any more and
	 * a work wake whose send already ended. A session that is only being opened holds nothing either (bug 342): the rotation waits for
	 * that open. Returns that residue's identity, or null when anything else holds. rotateSession
	 * still proves the engine idle (no streaming, compaction, retry, queue or question) before it closes the session.
	 */
	private residualTurn(conv: string, reason: RotationReason): string | null {
		if (reason !== "manual" && reason !== "manual_force") return null;
		const rt = this.rt(conv);
		const holds = this.rotationHoldsFor(conv, false);
		if (holds.length === 0 || this.store.pendingMainUsers(conv).length > 0) return null;
		const residual = holds.every((hold) => hold.kind === "main_turn" &&
			(hold.state === "unfinished_turn" || hold.state === "opening" || (hold.state === "waking" && rt.waking === null)));
		if (!residual) return null;
		const turn = this.store.mainTurn(conv);
		return JSON.stringify({ turn: turn?.seq ?? null, inputs: turn?.inputs.map((input) => input.seq) ?? [], wake: rt.wake?.input.seq ?? null });
	}

	/**
	 * Bug 224 (user decision 2026-10-29): FRESH_SESSION_COMPACTION_FAILURES failed compactions in a row open a fresh session
	 * without asking the old one for anything. The old session is detached first, so its late events never reach this
	 * conversation; stopping and closing it are best effort. Its file stays; the handoff names it and carries only the
	 * recent exchange. Works, decisions and never-sent user input carry over as in any rotation; nothing is replayed.
	 */
	private openFreshSession(convId: string): void {
		if (this.maintenanceId || this.omoStatus !== "ready") return;
		const conv = this.store.getConversation(convId);
		const rt = this.rt(convId);
		if (!conv?.threadId || rt.rotating) return;
		const from = conv.threadId;
		const sessionId = rt.sessionId;
		// Synchronous from the check above to the new thread, so no prompt or rotation interleaves; no latch is needed.
		this.emit(convId, "session.transition", { active: true, label: say(HUB_TEXT.sessionTransition) }, false);
		try {
			if (sessionId) this.retireScopedQuestions(convId, sessionId);
			rt.running = false;
			rt.durableId = null;
			rt.run++;
			this.finishRetirement(convId, {
				sessionId: sessionId ?? "", sessionPath: from, from, reason: "compaction_failed",
				handoff: this.buildHandoff(convId, "compaction_failed", from),
			});
			this.publishActivity(convId);
		} finally {
			this.emit(convId, "session.transition", { active: false, label: null }, false);
		}
		if (sessionId) void this.stopAbandonedSession(sessionId);
		if (this.store.pendingMainUsers(convId).length > 0) void this.recover();
		void this.notifyWorkUpdates(convId);
	}

	/** BC1: whether the Hub governs this conversation's session with policies (a registered agent's, with agent tools on). */
	private managedAgent(conv: ConversationInfo): boolean {
		return conv.agentId !== null && conv.agentId !== undefined && this.options.agentTools !== undefined;
	}

	/** Todo 16 (F15): whether the conversation is a managed agent's whose current file exists but has no identity record of the gateway. */
	private unrecordedAgentFile(conv: ConversationInfo): boolean {
		const file = this.sessionFile(conv);
		if (!this.managedAgent(conv) || file === null || !existsSync(file)) return false;
		return this.store.getLedger(conv.id)?.sessionPath !== file;
	}

	/**
	 * Todo 16 (F15): retires a managed agent's refused file without opening it (as openFreshSession retires a session without asking
	 * it): the conversation moves to a new file, which gets the identity the gateway chooses at its first open. The refused file stays
	 * on disk and gains no identity; the handoff carries the recent exchange from the gateway's own events.
	 */
	private retireRefusedAgentFile(convId: string, reason: RotationReason, from: string | null): ConversationInfo {
		const rt = this.rt(convId);
		rt.durableId = null;
		delete rt.identityRefused;
		const level = this.store.getSessionMeta(convId).thinkingLevel;
		this.finishRetirement(convId, { sessionId: "", sessionPath: from ?? "", from, reason, handoff: this.buildHandoff(convId, reason, from ?? ""),
			...(level ? { thinkingLevel: level } : {}) });
		this.publishActivity(convId);
		return this.store.getConversation(convId)!;
	}

	/** A detached session gets one abort and one close; it no longer routes to any conversation, so failures only log. */
	private async stopAbandonedSession(sessionId: string): Promise<void> {
		for (const command of ["abort", "close_session"] as const) {
			try {
				await this.requireOmo().command(command, { sessionId });
			} catch (error) {
				console.error(`abandoned session ${command} failed (${sessionId}): ${errorMessage(error)}`);
			}
		}
	}

	/** Bug 223: log with cached model identities; an unhealthy engine must never hold its own failure diagnostic. */
	private async logCompactionFailure(failureKind: CompactionFailureKind, failure: unknown): Promise<void> {
		// Loaded on first use: the security rules ship beside src/, and only a failure needs them.
		if (!this.providerErrorChecker) this.providerErrorChecker = (await import("./security-check.ts")).defaultChecker();
		const checker = this.providerErrorChecker;
		console.error("compaction_failed", JSON.stringify(compactionFailureLog(failureKind, failure, this.knownModels,
			(text) => sanitizeProviderError(text, checker))));
	}

	/** R-12: the compaction_failed fields of the replaced failure, plus the route and whether the request was skipped. */
	private async logCompactionFallback(fallback: unknown, reason: unknown): Promise<void> {
		if (!this.providerErrorChecker) this.providerErrorChecker = (await import("./security-check.ts")).defaultChecker();
		const checker = this.providerErrorChecker;
		const fields = typeof fallback === "object" && fallback !== null ? fallback as Record<string, unknown> : {};
		const kind = COMPACTION_FAILURE_KINDS.find((known) => known === fields.kind) ?? "provider";
		console.error("compaction_fallback", JSON.stringify({ ...compactionFailureLog(kind, fallback, this.knownModels, (text) => sanitizeProviderError(text, checker)),
			route: typeof reason === "string" && /^[a-z][a-z_-]{0,31}$/.test(reason) ? reason : "unknown",
			skippedRequest: typeof fields.skippedRequest === "boolean" ? fields.skippedRequest : "unknown" }));
	}

	/** Bug 357: the input id an earlier, never-completed dispatch of this accepted message recorded, so a replay keeps it. */
	private acceptedInputId(convId: string, messageSeq: number): string | null {
		for (const event of this.store.messageInputs(convId, messageSeq).reverse()) {
			const data = event.data as { origin?: unknown; input_id?: unknown; native_identity?: unknown };
			if (data.origin === "user" && data.native_identity === true && typeof data.input_id === "string") return data.input_id;
		}
		return null;
	}

	private freshSessionCompactionFailures(): number {
		return this.options.rotation?.freshSessionCompactionFailures ?? FRESH_SESSION_COMPACTION_FAILURES;
	}

	/**
	 * Bug 224: failed blocking compactions since the last completed one in this session, one per native request id.
	 * Improvement 230: a failed manual summary (`/compact`) does not count.
	 */
	private compactionFailuresInRow(conv: string): number {
		const failed = new Set<string>();
		for (const event of this.store.eventsOf(conv, ["session.compaction"], this.store.lastSeq(conv, "session.rotated")).reverse()) {
			const data = event.data as { status?: string; requestId?: unknown; reason?: unknown };
			if (data.status === "completed") break;
			if (data.status === "failed" && data.reason !== "manual" && typeof data.requestId === "string") failed.add(data.requestId);
		}
		return failed.size;
	}

	private closeUncertain(conv: string): boolean {
		return this.store.lastSeq(conv, "session.close.unknown") >
			Math.max(this.store.lastSeq(conv, "session.rotated"), this.store.lastSeq(conv, "session.close.resolved"));
	}

	/** A valid native inventory proves absence by target identity, not by the shape of unrelated worker entries. */
	private targetSessionPresent(listed: unknown, sessionId: string, sessionPath: string): boolean {
		if (typeof listed !== "object" || listed === null || !("sessions" in listed) || !Array.isArray(listed.sessions)) {
			throw new Error("session_list_invalid");
		}
		return listed.sessions.some((entry: unknown) => typeof entry === "object" && entry !== null &&
			(("sessionId" in entry && entry.sessionId === sessionId) || ("sessionPath" in entry && entry.sessionPath === sessionPath)));
	}

	private finishRetirement(convId: string, retirement: SessionRetirement): void {
		const rt = this.rt(convId);
		for (const release of rt.promptAdmissions) release();
		this.endAnswerWaits(convId);
		// Another rotation already gave the conversation a new session: a forced one scheduled before it has nothing left to do.
		const scheduled = this.takeovers.get(convId);
		if (scheduled && retirement.reason !== "manual_force") this.endTakeover(convId, scheduled, "done");
		if (retirement.sessionId) {
			const owner = this.ownerForConversation(convId, retirement.sessionId);
			this.sessionToConv.delete(retirement.sessionId);
			if (owner) this.releaseScopedUiOwner(owner);
		}
		// Bug 224: nothing the retired session left unfinished can run any more; close it so recovery never replays it.
		if (this.store.mainTurn(convId)) this.completeTurn(convId, "interrupted");
		rt.wake?.release?.();
		rt.wake = null;
		this.endReportRetry(rt);
		rt.sessionId = null;
		rt.modelOrigin = { source: "unknown", dedicated: null };
		rt.itemId = null;
		rt.itemText = "";
		rt.statsTurnId = null;
		rt.statsMessageIndex = 0;
		rt.hidden = rt.warmHold = false;
		rt.notified.clear();
		const to = sessionFileIn(this.options.sessionDir, `zgw-${convId}-${fileStamp(this.now())}-${crypto.randomUUID().slice(0, 8)}.jsonl`, this.options.platform);
		this.store.rotateThread(convId, to, new Date(this.now()).toISOString(), retirement.handoff, this.retiredThinkingLevel(convId, retirement));
		this.emit(convId, "conversation.thread", { threadId: to });
		this.emit(convId, "session.rotated", { reason: retirement.reason, from: retirement.from, to });
		this.emit(convId, "notice", { kind: "session-rotated", level: "info",
			message: say(HUB_TEXT.sessionRotated, { reason: this.reasonLabel(retirement.reason, serverLanguage()),
				extra: retirement.reason === "compaction_failed" ? say(HUB_TEXT.rotatedAfterFailure) : "" }) });
	}

	/**
	 * Bug 369: the level the retired session ended at. A close record of an older gateway has none; its session file
	 * then holds the last level the engine recorded. With neither, the next session starts at the configured default and
	 * the conversation and log say so.
	 */
	private retiredThinkingLevel(convId: string, retirement: SessionRetirement): string | null {
		const level = retirement.thinkingLevel ?? sessionFileThinkingLevel(retirement.sessionPath);
		if (level) return level;
		console.error(`session rotation (${convId}): the retired session's thinking level is unknown; the next session starts at the configured default`);
		this.emit(convId, "notice", { kind: "thinking-level-unknown", level: "warning", message: say(HUB_TEXT.thinkingLevelUnknown) });
		return null;
	}

	private closeTimer(callback: () => void, ms: number): ReturnType<typeof setTimeout> {
		const schedule = this.options.closeRecovery?.setTimeout;
		return schedule ? schedule(callback, ms) : setTimeout(callback, ms);
	}

	private clearCloseTimer(timer: ReturnType<typeof setTimeout>): void {
		(this.options.closeRecovery?.clearTimeout ?? clearTimeout)(timer);
	}

	private scheduleCloseRecovery(convId: string): void {
		if (this.omoStatus !== "ready" || !this.closeUncertain(convId)) return;
		const recovery = this.closeRecoveries.get(convId) ?? { attempts: 0, exhausted: false };
		this.closeRecoveries.set(convId, recovery);
		if (recovery.exhausted || recovery.timer !== undefined || recovery.flight) return;
		recovery.timer = this.closeTimer(() => {
			recovery.timer = undefined;
			return this.reconcileClose(convId).then(() => {
				if (this.omoStatus === "ready" && !this.closeUncertain(convId)) return this.recover();
			});
		}, this.options.closeRecovery?.intervalMs ?? 5_000);
	}

	/** Never re-close an uncertain native or send to it before a fresh inventory establishes ownership. */
	private reconcileClose(convId: string): Promise<void> {
		const recovery = this.closeRecoveries.get(convId) ?? { attempts: 0, exhausted: false };
		this.closeRecoveries.set(convId, recovery);
		if (recovery.flight) return recovery.flight;
		if (recovery.exhausted || this.omoStatus !== "ready" || this.rt(convId).rotating) return Promise.resolve();
		if (recovery.timer !== undefined) this.clearCloseTimer(recovery.timer);
		recovery.timer = undefined;
		const generation = this.generation;
		const event = this.store.getEvent(this.store.lastSeq(convId, "session.close.unknown"));
		if (!event || !this.closeUncertain(convId)) return Promise.resolve();
		recovery.attempts += 1;
		recovery.flight = (async () => {
			let timeout: ReturnType<typeof setTimeout> | undefined;
			try {
				const cancelled = new Promise<never>((_resolve, reject) => {
					recovery.cancel = () => reject(new Error("session_close_recovery_disconnected"));
					timeout = this.closeTimer(() => reject(new Error("session_close_verification_timeout")),
						this.options.closeRecovery?.timeoutMs ?? 10_000);
				});
				const listed = await Promise.race([
					this.requireOmo().command("list_sessions", { include_all: true, include_workers: true }), cancelled,
				]);
				if (generation !== this.generation || this.omoStatus !== "ready") return;
				const data = event.data as Partial<SessionRetirement>;
				if (typeof data.sessionId !== "string" || typeof data.sessionPath !== "string") throw new Error("session_close_identity_missing");
				const present = this.targetSessionPresent(listed, data.sessionId, data.sessionPath);
				const current = this.store.getConversation(convId);
				if (current?.threadId === data.sessionPath && !present) {
					const reason = data.reason ?? "manual";
					this.finishRetirement(convId, { sessionId: data.sessionId, sessionPath: data.sessionPath, from: data.from ?? data.sessionPath,
						reason, handoff: data.handoff ?? this.buildHandoff(convId, reason, data.sessionPath, event.seq - 1) });
				} else {
					// A successful close releases this connection even when another attachment keeps the native alive.
					// Reopen that source before sending again; a rejected close must not duplicate a still-owned attachment.
					if (present && data.closeAcknowledged && current?.threadId === data.sessionPath) {
						this.sessionToConv.delete(data.sessionId);
						this.rt(convId).sessionId = null;
						this.rt(convId).modelOrigin = { source: "unknown", dedicated: null };
					} else if (present && this.rt(convId).sessionId === data.sessionId && current?.threadId === data.sessionPath) {
						// The rejected close kept its trusted open_session attachment; restore the UI authority retired above.
						this.bindScopedUiOwner({ conv: convId, scope: this.conversationScope(convId), sessionId: data.sessionId, sessionPath: data.sessionPath });
					}
					this.emit(convId, "session.close.resolved", { sessionId: data.sessionId, sessionPath: data.sessionPath,
						outcome: present ? "retained" : "superseded", attempts: recovery.attempts });
					this.emit(convId, "notice", { kind: "session-close-resolved", level: "info",
						message: say(HUB_TEXT.closeResolved) });
				}
				this.closeRecoveries.delete(convId);
			} catch (error) {
				if (generation !== this.generation) return;
				if (recovery.attempts >= (this.options.closeRecovery?.maxAttempts ?? 3)) {
					recovery.exhausted = true;
					this.emit(convId, "error", { message: say(HUB_TEXT.closeRecoveryExhausted, { error: errorMessage(error) }) });
				}
			} finally {
				if (timeout !== undefined) this.clearCloseTimer(timeout);
				recovery.cancel = undefined;
				recovery.flight = undefined;
				if (generation === this.generation && this.closeUncertain(convId)) this.scheduleCloseRecovery(convId);
			}
		})();
		return recovery.flight;
	}

	private rotationBlocked(conv: string, inboxDecisions = true): boolean {
		return this.rotationBlockers(conv, inboxDecisions).length > 0;
	}

	/** Bug 72: every condition that now holds this conversation's session rotation, in check order. Empty: not held. */
	private rotationBlockers(conv: string, inboxDecisions = true): RotationBlocker[] {
		const blockers: RotationBlocker[] = [];
		const rt = this.rt(conv);
		if (rt.running) blockers.push({ kind: "main_turn", state: "running" });
		if (rt.opening) blockers.push({ kind: "main_turn", state: "opening" });
		if (rt.admitting > 0 || this.admissions > 0) blockers.push({ kind: "main_turn", state: "admitting" });
		if (rt.waking || rt.wake) blockers.push({ kind: "main_turn", state: "waking" });
		if (this.hasUnfinishedTurn(conv)) blockers.push({ kind: "main_turn", state: "unfinished_turn" });
		for (const work of this.workSummary(conv)) {
			blockers.push({ kind: "work", id: work.id, state: work.status, ...(work.status_reason ? { reason: work.status_reason } : {}) });
		}
		for (const update of this.store.unreportedWorkUpdates(conv)) blockers.push({ kind: "work_update", id: update.id, workId: update.workId, state: update.kind });
		const scope = this.conversationScope(conv);
		for (const dialog of this.dialogs.listScope(scope)) blockers.push({ kind: "dialog", id: dialog.actionId });
		for (const [id, question] of this.questions) if (question.scope === scope) blockers.push({ kind: "question", id });
		if (!inboxDecisions) return blockers;
		for (const decision of this.ownedOpenDecisions(conv)) blockers.push({ kind: "decision", id: decision.id, state: decision.status });
		return blockers;
	}

	/** The unresolved inbox decisions this conversation owns. */
	private ownedOpenDecisions(conv: string): ReturnType<Store["listDecisions"]>["decisions"] {
		const owned: ReturnType<Store["listDecisions"]>["decisions"][number][] = [];
		let cursor: string | undefined;
		do {
			const page = this.store.listDecisions({ limit: 200, cursor });
			for (const decision of page.decisions) {
				if (decision.ownerConv === conv) owned.push(decision);
			}
			cursor = page.nextCursor ?? undefined;
		} while (cursor);
		return owned;
	}

	/** What holds automatic rotation: the age rotation holds plus an unconfirmed session close. */
	private rotationHolds(conv: string): RotationBlocker[] {
		const holds = this.rotationHoldsFor(conv, false);
		return this.closeUncertain(conv) ? [{ kind: "session_close_unknown" }, ...holds] : holds;
	}

	/** Bug 72: remembers since when rotation is held and logs one line once it has been held ROTATION_HELD_LOG_MS. */
	private trackRotationHold(conv: string, holds: readonly RotationBlocker[], now: number): void {
		if (holds.length === 0) {
			this.rotationHeld.delete(conv);
			return;
		}
		const held = this.rotationHeld.get(conv) ?? { since: now, logged: false };
		this.rotationHeld.set(conv, held);
		if (held.logged || now - held.since < ROTATION_HELD_LOG_MS) return;
		held.logged = true;
		console.error(`session rotation held ${Math.floor((now - held.since) / 3_600_000)}h (${conv}): ${describeBlockers(holds)}`);
	}

	/** Bug 72: what holds each rotatable conversation's session rotation now (shown in /api/health). */
	rotationStatus(): Record<string, RotationStatus> {
		const status: Record<string, RotationStatus> = {};
		for (const conv of this.store.listConversations()) {
			if (this.sessionFile(conv) === null) continue;
			const blockers = this.rotationHolds(conv.id);
			const held = blockers.length > 0 ? this.rotationHeld.get(conv.id) : undefined;
			const recovery = this.closeRecoveries.get(conv.id);
			status[conv.id] = { blocked: blockers.length > 0, blockedSince: held ? new Date(held.since).toISOString() : null, blockers,
				...(this.takeovers.has(conv.id) ? { takeover: this.takeoverStatus(this.takeovers.get(conv.id)!) } : {}),
				...(recovery ? { closeRecovery: { state: recovery.exhausted ? "exhausted" as const : "recovering" as const,
					attempts: recovery.attempts, maxAttempts: this.options.closeRecovery?.maxAttempts ?? 3 } } : {}) };
		}
		return status;
	}

	async sweepSessions(): Promise<void> {
		if (this.maintenanceId) return;
		if (this.omoStatus !== "ready") return;
		for (const conv of this.store.listConversations()) {
			if (this.sessionFile(conv) !== null) this.trackRotationHold(conv.id, this.rotationHolds(conv.id), this.now());
			// A scheduled forced new session replaces this session anyway; another rotation first would only rotate twice.
			if (this.takeovers.has(conv.id)) continue;
			let forced: ForcedRotationReason | null = null;
			try {
				forced = this.forcedRotationReason(conv);
			} catch (error) {
				console.error(`session size check failed (${conv.id}): ${errorMessage(error)}`);
			}
			if (forced) {
				// The safe point: between main turns. Works, updates, decisions and questions do not wait.
				if (this.closeUncertain(conv.id) || this.rt(conv.id).rotating || this.rotationHeldFor(conv.id, true)) continue;
				await this.retryRotation(conv.id, forced, `${conv.id}, ${forced}`);
				continue;
			}
			if (!this.rotationEligible(conv)) continue;
			await this.retryRotation(conv.id, "age", conv.id);
		}
	}

	/** A sweep's rotation: after a failure it waits ROTATION_RETRY_MS, and a repeated failure is not logged again. */
	private async retryRotation(convId: string, reason: RotationReason, label: string): Promise<void> {
		const failed = this.rotationFailures.get(convId);
		if (failed && this.now() - failed.at < ROTATION_RETRY_MS) return;
		try {
			await this.rotateSession(convId, reason);
			this.rotationFailures.delete(convId);
		} catch (error) {
			const message = errorMessage(error);
			if (failed?.message !== message) console.error(`session rotation failed (${label}): ${message}`);
			this.rotationFailures.set(convId, { message, at: this.now() });
		}
	}

	private rotationHeldFor(conv: string, forced: boolean): boolean {
		return this.rotationHoldsFor(conv, forced).length > 0;
	}

	/**
	 * Bugs 72 and 86: what holds a rotation now. A main turn always holds; an age or manual rotation also waits for an open
	 * approval dialog or native question. Works, their unreported reports and inbox decisions belong to the conversation,
	 * not the session file, so they carry over to the next session (handoff, ZGW_WORK_STATE, work update wake) and never hold.
	 */
	private rotationHoldsFor(conv: string, forced: boolean): RotationBlocker[] {
		return this.rotationBlockers(conv, false).filter((blocker) =>
			blocker.kind === "main_turn" || (!forced && (blocker.kind === "dialog" || blocker.kind === "question")));
	}

	/** Bug 72 proposal 4: the user-confirmed limit this conversation's session reached, if any. */
	private forcedRotationReason(conv: ConversationInfo): ForcedRotationReason | null {
		const path = this.sessionFile(conv);
		if (path === null) return null;
		if (sessionFileSize(path) >= (this.options.rotation?.forceMaxBytes ?? FORCE_ROTATE_MAX_BYTES)) return "size";
		// A session's first compaction summarizes from scratch; each later one updates the previous summary.
		const updates = this.store.completedCompactions(conv.id, this.store.lastSeq(conv.id, "session.rotated")) - 1;
		return updates >= (this.options.rotation?.forceUpdateCompactions ?? FORCE_ROTATE_UPDATE_COMPACTIONS) ? "compactions" : null;
	}

	/**
	 * Bug 72 proposal 4: a forced rotation closes main's open question waits with the old session. Their decisions
	 * become answerable by resume, which reaches the conversation's next session once; the cards close.
	 */
	private retireScopedQuestions(conv: string, sessionId: string): void {
		const owner = this.ownerForConversation(conv, sessionId);
		if (owner) {
			this.decisions?.rotated(owner);
			this.releaseScopedUiOwner(owner);
		}
		const scope = this.conversationScope(conv);
		for (const [id, card] of [...this.questions]) {
			if (card.scope !== scope) continue;
			this.questions.delete(id);
			const historyActionId = this.legacyQuestionHistoryAliases.get(id) ?? id;
			this.legacyQuestionHistoryAliases.delete(id);
			this.emit(conv, "action.resolved", {
				actionId: historyActionId,
				answer: { kind: "cancel", reason: say(HUB_TEXT.rotationQuestionClosed) },
				by: "cancelled",
			});
		}
	}

	/** Bug 72 proposal 4: what stays open across the rotation, so the next session owns it. */
	private handoffOpenItems(conv: string): string[] {
		const open = this.ownedOpenDecisions(conv);
		return [
			this.workSummary(conv).length > 0
				? "끝나지 않은 작업은 그대로 이어집니다. 목록은 ZGW_WORK_STATE와 zgw_work_list로 보고, 보고하지 않은 결과는 작업 알림으로 다시 받습니다."
				: "",
			...(open.length > 0
				? ["열린 결정(받은편지함). 사용자의 답은 ZGW_DECISION_COMMAND로 옵니다:", ...open.map((decision) => `- ${decision.id}: ${decisionTitle(decision.payload)} (${decision.status})`)]
				: []),
		].filter(Boolean);
	}

	/**
	 * Work 6f7ef2d9 (user decisions 2026-12-18): a forced new session of main (web and app "Force a new session", `zigmini
	 * rotate-main --force`). It never stops a running turn: it runs right after that turn and after open dialogs and questions,
	 * waits up to TAKEOVER_WAIT_MS for background work that ends with the old session, and carries the unfinished goal, todo
	 * items and subtasks in the handoff memo. The schedule lives in this gateway run only.
	 */
	requestForcedRotation(convId: string): "scheduled" | "already" {
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
		const conv = this.store.getConversation(convId);
		if (!conv) throw new Error(`unknown_conversation:${convId}`);
		if (conv.agentId) throw new Error(FORCE_AGENT_UNSUPPORTED);
		const existing = this.takeovers.get(convId);
		if (existing) {
			this.broadcastTakeover(convId, existing, existing.waitStartedAt === null ? "scheduled" : "waiting");
			return "already";
		}
		const entry: ForcedTakeover = { requestedAt: this.now(), waitStartedAt: null, waiting: [], rotated: null, timer: null, flight: null };
		this.takeovers.set(convId, entry);
		this.broadcastTakeover(convId, entry, "scheduled");
		this.emit(convId, "notice", { kind: "session-force-scheduled", level: "info", message: say(HUB_TEXT.forceScheduled) });
		void this.driveTakeover(convId);
		return "scheduled";
	}

	/** Work 6f7ef2d9: what a forced new session would carry over and stop now, for the confirm card. It changes nothing. */
	async forcedRotationPreview(convId: string): Promise<ForcePreview> {
		const conv = this.store.getConversation(convId);
		if (!conv) throw new Error(`unknown_conversation:${convId}`);
		const entry = this.takeovers.get(convId);
		const reason = conv.agentId ? "agent" : this.maintenanceId ? "maintenance" : this.omoStatus !== "ready" ? "engine_not_ready" : null;
		const holds = reason === null ? this.rotationHoldsFor(convId, false) : [];
		// What a plain New session ends or waits for by itself is no reason to refuse it.
		const own = this.autoContinuing(convId) || this.residualTurn(convId, "manual") !== null;
		let carry = EMPTY_CARRY;
		const unknown: string[] = [];
		if (reason === null) {
			try {
				carry = (await this.takeoverReadiness(convId)).carry;
			} catch (error) {
				console.error(`forced session preview (${convId}): ${errorMessage(error)}`);
				unknown.push("readiness");
			}
		}
		const blockers = reason === null ? await this.plainRotationBlockers(convId, holds.filter((hold) => !own || hold.kind !== "main_turn"), carry) : [];
		const status = entry ? this.takeoverStatus(entry) : null;
		return {
			available: reason === null, reason, blockers,
			scheduled: status ? { requestedAt: status.requestedAt, waitUntil: status.waitUntil } : null,
			turnRunning: holds.some((hold) => hold.kind === "main_turn"),
			dialogs: holds.filter((hold) => hold.kind === "dialog").length,
			questions: holds.filter((hold) => hold.kind === "question").length,
			waitMs: this.takeoverWaitMs(),
			carry: { works: this.workSummary(convId).length, decisions: this.ownedOpenDecisions(convId).length, goal: carry.goal, todos: carry.todos, children: carry.children },
			cut: carry.cut,
			unknown: [...carry.unknown, ...unknown],
		};
	}

	/**
	 * Command 2 of work 6f7ef2d9: why a plain New session (manual rotation) is held now, named by kind. The gateway's own holds,
	 * then the bridge's plain readiness; when that refuses, every listed item that holds it is named, and a reason no list
	 * explains is "other". Unreadable readiness also counts as "other": the card then offers the forced change.
	 */
	private async plainRotationBlockers(convId: string, holds: readonly RotationBlocker[], carry: TakeoverCarry): Promise<ForceBlockerKind[]> {
		const kinds = new Set<ForceBlockerKind>(holds.map((hold) => hold.kind === "main_turn" || hold.kind === "dialog" || hold.kind === "question" ? hold.kind : "other"));
		let plain: { status?: unknown; reason?: unknown } | undefined;
		try {
			const { sessionId } = await this.ensureSession(this.store.getConversation(convId)!);
			plain = await this.requireOmo().command<{ status?: unknown; reason?: unknown }>("extension_request", { sessionId, name: "zgw.continuity_readiness" });
		} catch (error) {
			console.error(`new session preview readiness (${convId}): ${errorMessage(error)}`);
		}
		if (plain?.status !== "ready") {
			const reason = String(plain?.reason);
			const cut = carry.cut;
			const listed: readonly [boolean, ForceBlockerKind][] = [
				[carry.goal !== null, "goal"], [carry.todos.length !== 0, "todo"], [carry.children.length !== 0, "children"],
				[cut.cells.length !== 0, "eval_cells"], [cut.terminals.length !== 0, "terminals"], [cut.tools.length !== 0, "tool_calls"],
				[cut.inProcess.length !== 0, "in_process_children"], [cut.other.length !== 0, "other"],
			];
			for (const [present, kind] of listed) if (present) kinds.add(kind);
			const named = NATIVE_BUSY.has(reason) ? "main_turn" : PLAIN_REASON_KIND[reason];
			if (named) kinds.add(named);
			else if (reason !== "native_wake_ownership" || !listed.some(([present]) => present)) kinds.add("other");
			if (this.autoContinuing(convId)) for (const kind of ["main_turn", "tool_calls"] as const) kinds.delete(kind);
		}
		return FORCE_BLOCKER_KINDS.filter((kind) => kinds.has(kind));
	}

	private takeoverWaitMs(): number {
		return this.options.rotation?.takeoverWaitMs ?? TAKEOVER_WAIT_MS;
	}

	private takeoverStatus(entry: ForcedTakeover): NonNullable<RotationStatus["takeover"]> {
		return { requestedAt: new Date(entry.requestedAt).toISOString(),
			waitUntil: entry.waitStartedAt === null ? null : new Date(entry.waitStartedAt + this.takeoverWaitMs()).toISOString(), waiting: entry.waiting };
	}

	/** Live only (`session.force`): clients show the schedule; the stored notices tell the history. */
	private broadcastTakeover(convId: string, entry: ForcedTakeover, state: SessionForceData["state"], message?: string): void {
		const status = this.takeoverStatus(entry);
		const data: SessionForceData = { state, requestedAt: status.requestedAt,
			...(status.waitUntil === null ? {} : { waitUntil: status.waitUntil, waiting: status.waiting }), ...(message === undefined ? {} : { message }) };
		this.emit(convId, "session.force", data, false);
	}

	private async takeoverReadiness(convId: string): Promise<TakeoverReadiness> {
		const conv = this.store.getConversation(convId);
		if (!conv) throw new Error(`unknown_conversation:${convId}`);
		const { sessionId } = await this.ensureSession(conv);
		return readTakeoverReadiness(await this.requireOmo().command("extension_request", { sessionId, name: TAKEOVER_READINESS }));
	}

	/** One attempt at a time per conversation; a later trigger while one runs is covered by that attempt or its retry timer. */
	private async driveTakeover(convId: string): Promise<void> {
		const entry = this.takeovers.get(convId);
		if (!entry || entry.flight) return;
		if (entry.timer !== null) this.clearTakeoverTimer(entry.timer);
		entry.timer = null;
		entry.flight = this.tryTakeover(convId, entry).finally(() => { entry.flight = null; });
		await entry.flight;
	}

	private async tryTakeover(convId: string, entry: ForcedTakeover): Promise<void> {
		// Maintenance and an engine that is not ready refuse in ensureSession below (maintenance_held, omo_not_ready): a retry too.
		if (this.closeUncertain(convId) || this.rt(convId).rotating || this.rotationHeldFor(convId, false)) return this.armTakeover(convId, entry);
		try {
			// Checked before the rotation starts, so a wait for background work shows no session switch on the clients.
			const readiness = await this.takeoverReadiness(convId);
			if (this.takeovers.get(convId) !== entry) return;
			if (readiness.status !== "ready" && !NATIVE_BUSY.has(String(readiness.reason))) throw new Error(`session_ownership_unknown:${String(readiness.reason)}`);
			if (readiness.status !== "ready" || this.takeoverWaiting(convId, entry, readiness.waiting)) return this.armTakeover(convId, entry);
			await this.rotateSession(convId, "manual_force");
		} catch (error) {
			if (this.takeovers.get(convId) !== entry) return;
			const message = errorMessage(error);
			if (TAKEOVER_RETRY.has(message) || this.omoStatus !== "ready") return this.armTakeover(convId, entry);
			return this.endTakeover(convId, entry, "failed", message);
		}
		try {
			if (entry.rotated) await this.continueTakeover(convId, entry.rotated.carry, entry.rotated.memo);
		} catch (error) {
			this.emit(convId, "notice", { kind: "session-force-failed", level: "warning", message: say(HUB_TEXT.forceContinueFailed, { error: errorMessage(error) }) });
		}
		this.endTakeover(convId, entry, "done");
		void this.notifyWorkUpdates(convId);
	}

	/** Whether a forced rotation still waits for `waiting` (kinds that end with the old session); the first wait starts the cap. */
	private takeoverWaiting(convId: string, entry: ForcedTakeover, waiting: readonly string[]): boolean {
		if (waiting.length === 0) return false;
		const first = entry.waitStartedAt === null;
		const since = entry.waitStartedAt ?? this.now();
		entry.waitStartedAt = since;
		entry.waiting = waiting;
		if (first) {
			this.broadcastTakeover(convId, entry, "waiting");
			this.emit(convId, "notice", { kind: "session-force-waiting", level: "info", message: say(HUB_TEXT.forceWaiting, { minutes: Math.round(this.takeoverWaitMs() / 60_000),
				items: waiting.map((kind) => takeoverWaitLabel(kind, serverLanguage())).join(", ") }) });
		}
		return this.now() < since + this.takeoverWaitMs();
	}

	private armTakeover(convId: string, entry: ForcedTakeover): void {
		if (this.takeovers.get(convId) !== entry || entry.timer !== null) return;
		const poll = this.options.rotation?.takeoverPollMs ?? TAKEOVER_POLL_MS;
		const left = entry.waitStartedAt === null ? poll : entry.waitStartedAt + this.takeoverWaitMs() - this.now();
		const retry = () => {
			entry.timer = null;
			void this.driveTakeover(convId);
		};
		const delay = Math.max(0, Math.min(poll, left));
		const schedule = this.options.rotation?.setTimeout;
		entry.timer = schedule ? schedule(retry, delay) : setTimeout(retry, delay);
	}

	private clearTakeoverTimer(timer: ReturnType<typeof setTimeout>): void {
		(this.options.rotation?.clearTimeout ?? clearTimeout)(timer);
	}

	private endTakeover(convId: string, entry: ForcedTakeover, state: "done" | "failed", message?: string): void {
		if (entry.timer !== null) this.clearTakeoverTimer(entry.timer);
		entry.timer = null;
		this.takeovers.delete(convId);
		this.broadcastTakeover(convId, entry, state, message);
		if (state === "done") return;
		console.error(`forced session rotation failed (${convId}): ${message}`);
		this.emit(convId, "notice", { kind: "session-force-failed", level: "warning", message: say(HUB_TEXT.forceFailed, { error: message ?? "" }) });
	}

	/** Work 6f7ef2d9 (G3, G4): the forced rotation's carry in the memo, so the next session can check what ended and continue. */
	private handoffTakeoverItems(carry: TakeoverCarry): string[] {
		const item = (entry: ForcePreviewItem) => `${entry.id}${entry.label ? `: ${entry.label}` : ""}${entry.startedAt ? ` (시작 ${entry.startedAt})` : ""}`;
		const lines: string[] = [];
		if (carry.goal) lines.push(`- 끝나지 않은 목표(goal): ${carry.goal.objective} (상태 ${carry.goal.status}). 목표는 이전 세션에 묶여 있어 새 세션에 옮겨지지 않습니다. 아직 필요하면 create_goal로 다시 만드세요.`);
		if (carry.todos.length !== 0) lines.push("- 끝나지 않은 할 일(todo). 새 세션의 할 일 목록에 다시 적고 이어서 하세요:", ...carry.todos.map((todo) => `  - [${todo.phase}] ${todo.content} (${todo.status})`));
		if (carry.children.length !== 0) {
			lines.push("- 계속 도는 하위 작업(별도 프로세스의 카테고리 작업). 게이트웨이가 새 세션에서 task_send(all_scope: true)로 다시 연결합니다. " +
				"task_output은 새 세션에서 이 작업을 찾지 못합니다. 상태와 결과는 task_send 응답과 완료 알림으로 받고, 다시 보낼 때도 task_send에 all_scope: true를 넣으세요:",
			...carry.children.map((entry) => `  - ${item(entry)}`));
		}
		const cut = carry.cut;
		const stopped = [
			...cut.cells.map((entry) => `  - eval 셀 ${item(entry)}`),
			...cut.terminals.map((entry) => `  - 백그라운드 터미널 ${item(entry)}`),
			...cut.monitors.map((entry) => `  - 감시 ${item(entry)}`),
			...cut.tools.map((tool) => `  - 결과 없이 끊긴 도구 호출 ${tool.id} ${tool.name} ${tool.args}`),
			...cut.inProcess.map((entry) => `  - main 안에서 돌던 하위 작업 ${item(entry)}`),
			...cut.other.map((entry) => `  - 다른 백그라운드 작업 ${item(entry)}`),
		];
		if (stopped.length !== 0) lines.push("- 이전 세션을 닫으면서 멈춘 일. 다시 하기 전에 이미 끝난 효과(커밋, push, 파일 쓰기, 보낸 메시지)가 있는지 먼저 확인하고, 없을 때만 새로 시작하세요:", ...stopped);
		if (carry.unknown.length !== 0) lines.push(`- 게이트웨이가 읽지 못한 상태: ${carry.unknown.join(", ")}. 이전 세션 기록에서 직접 확인하세요.`);
		return lines.length === 0 ? [] : ["강제 교체 인계(게이트웨이가 이전 세션에서 읽은 상태입니다):", ...lines];
	}

	/**
	 * Work 6f7ef2d9 (G5): after a forced rotation with something to carry, the new session reconnects the old session's category
	 * children (their later results and completion notices come to it) and gets the memo once with a turn of its own. Both run
	 * once: the schedule ends right after, and the memo is taken off the next user message.
	 */
	private async continueTakeover(convId: string, carry: TakeoverCarry, memo: string): Promise<void> {
		const conv = this.store.getConversation(convId);
		if (!conv || this.handoffTakeoverItems(carry).length === 0) return;
		const { sessionId } = await this.ensureSession(conv);
		let reattached: { id: string; outcome: string; text: string }[] = [];
		if (carry.children.length !== 0) {
			const tasks = carry.children.map((child) => child.id);
			try {
				const answer = await this.requireOmo().command<{ results?: unknown }>("extension_request",
					{ sessionId, name: "zgw.continuity_reattach", data: { tasks, message: TAKEOVER_CHILD_MESSAGE } });
				const results = (Array.isArray(answer?.results) ? answer.results : []) as { id?: unknown; outcome?: unknown; text?: unknown }[];
				reattached = tasks.map((id) => {
					const found = results.find((result) => result?.id === id);
					return { id, outcome: typeof found?.outcome === "string" ? found.outcome : "unknown", text: typeof found?.text === "string" ? found.text : "" };
				});
			} catch (error) {
				reattached = tasks.map((id) => ({ id, outcome: "error", text: errorMessage(error) }));
			}
		}
		await this.requireOmo().command("send_custom_message", {
			sessionId, customType: "zgw.session_takeover", display: false, triggerTurn: true, deliverAs: "followUp",
			content: JSON.stringify({ handoff: memo, works: this.workSummary(convId), reattached, instruction: TAKEOVER_INSTRUCTION }),
		});
		if (this.store.getSessionMeta(convId).handoff === memo) this.store.setHandoff(convId, null);
		this.emit(convId, "notice", { kind: "session-force-continued", level: "info", message: say(HUB_TEXT.forceContinued) });
	}

	/** Work 3733c3bb: the cleanup notice waits for a turn of main. The ledger is read first: it tells whether the turn has a finished answer. */
	private async mainTurnEnded(owner: boolean, sessionId: string): Promise<void> {
		const cleanup = this.options.cleanup;
		if (!cleanup?.waiting()) return;
		const ledger = await this.currentLedger("main", sessionId, this.generation);
		if (!ledger) return;
		const last = this.store.ledgerPath(ledger.sessionPath, ledger.leafId, (entry) => entry.type === "message");
		await cleanup.turnEnded(owner && turnFinished(last?.entries ?? []));
	}

	/** What main's open session says about its extension and its memories; null while no session can answer. */
	async cleanupLook(): Promise<CleanupLook | null> {
		const sessionId = this.rt("main").sessionId;
		if (this.omoStatus !== "ready" || sessionId === null) return null;
		try {
			return await this.requireOmo().command<CleanupLook>("extension_request", { sessionId, name: CLEANUP_LOOK });
		} catch (error) {
			console.error(`update cleanup look: ${errorMessage(error)}`);
			return null;
		}
	}

	/** Starts a turn of main with the hidden cleanup notice; false when main is busy. `sending` runs right before the notice leaves. */
	async sendCleanup(notificationId: string, content: string, sending: () => void): Promise<boolean> {
		const rt = this.rt("main");
		if (this.omoStatus !== "ready" || this.maintenanceId || rt.sessionId === null || rt.rotating || this.takeovers.has("main") ||
			this.closeUncertain("main") || this.rotationHeldFor("main", true)) return false;
		sending();
		const notice = { notificationId };
		rt.wakeStarting = notice;
		try {
			await this.requireOmo().command("send_custom_message", {
				sessionId: rt.sessionId, customType: CLEANUP_MESSAGE, display: false, triggerTurn: true, deliverAs: "followUp",
				details: { notification_id: notificationId }, content,
			});
		} finally {
			this.endWakeStart("main", notice);
		}
		return true;
	}

	private rotationEligible(conv: ConversationInfo): boolean {
		if (this.sessionFile(conv) === null || this.closeUncertain(conv.id) || this.rotationHeldFor(conv.id, false)) return false;
		const started = Date.parse(this.store.getSessionMeta(conv.id).startedAt ?? conv.createdAt);
		const used = this.store.lastSeq(conv.id, "message.user") > this.store.lastSeq(conv.id, "session.rotated");
		if (!used) return false;
		const now = this.now();
		const last = this.store.lastActivity(conv.id);
		const quietFor = last ? now - Date.parse(last) : Number.POSITIVE_INFINITY;
		return (
			now - started >= (this.options.rotation?.maxAgeMs ?? ROTATE_MAX_AGE_MS) &&
			quietFor >= (this.options.rotation?.idleMs ?? ROTATE_IDLE_MS)
		);
	}

	/** `lang`: the UI language for the user notice, "ko" for the engine context (engine-facing text stays Korean). */
	private reasonLabel(reason: RotationReason, lang: Language): string {
		const hours = Math.round((this.options.rotation?.maxAgeMs ?? ROTATE_MAX_AGE_MS) / 3_600_000);
		if (reason === "size") return textIn(lang, ROTATION_REASON.size, { mb: Math.round((this.options.rotation?.forceMaxBytes ?? FORCE_ROTATE_MAX_BYTES) / 1024 / 1024) });
		if (reason === "compactions") return textIn(lang, ROTATION_REASON.compactions, { count: this.options.rotation?.forceUpdateCompactions ?? FORCE_ROTATE_UPDATE_COMPACTIONS });
		if (reason === "compaction_failed") return textIn(lang, ROTATION_REASON.compaction_failed, { count: this.freshSessionCompactionFailures() });
		if (reason === "manual_force") return textIn(lang, ROTATION_REASON.manual_force);
		return reason === "manual" ? textIn(lang, ROTATION_REASON.manual) : textIn(lang, ROTATION_REASON.age, { hours });
	}

	/** Recent user/assistant lines from the gateway's own history, newest kept, within HANDOFF_MAX_CHARS. */
	private buildHandoff(conv: string, reason: RotationReason, from: string | null, throughSeq = Number.POSITIVE_INFINITY, carry: TakeoverCarry | null = null): string {
		const lines: string[] = [];
		let budget = HANDOFF_MAX_CHARS;
		const { nickname, agentName } = readProfile(this.store);
		const said = this.store
			.recentEvents(conv, 400)
			.filter((event) => event.seq <= throughSeq && (event.type === "message.user" || event.type === "message.final"));
		for (const e of said.reverse()) {
			const text = (e.data as { text?: string }).text?.trim();
			if (!text) continue;
			const clipped = text.length > HANDOFF_LINE_CHARS ? `${text.slice(0, HANDOFF_LINE_CHARS)}…` : text;
			const line = `${e.type === "message.user" ? nickname : agentName}: ${clipped}`;
			if (line.length > budget) break;
			budget -= line.length;
			lines.unshift(line);
		}
		return [
			`[게이트웨이 알림] 이 대화는 새 엔진 세션으로 교체됐습니다 (${this.reasonLabel(reason, "ko")}).`,
			from ? `이전 세션의 전체 기록은 ${from} 에 남아 있습니다. 파일이 크니 필요할 때 끝부분이나 필요한 부분만 검색해서 보고, 전체를 읽지 마세요.` : "",
			...this.handoffOpenItems(conv),
			...(carry ? this.handoffTakeoverItems(carry) : []),
			"아래는 직전 대화의 최근 부분입니다. 맥락으로만 참고하세요.",
			"---",
			...lines,
			"---",
		]
			.filter(Boolean)
			.join("\n");
	}

	/**
	 * Bug 718: every accepted owner message reaches the engine through its conversation's line, oldest first and one at a time. Sent side
	 * by side, the message whose answers came first went first, and the engine does not keep the order of one session's commands either.
	 * The order is the stored seq, so a message left from before a reconnect goes ahead of a newer one.
	 */
	private enterLine(messageSeq: number, message: LineMessage): LineMessage {
		this.lineMessages.set(messageSeq, message);
		return message;
	}

	/** Returns when this message's own send ended, or when the line stopped before it (it stays stored as unsent). */
	private async passLine(convId: string, message: LineMessage): Promise<void> {
		await this.drainLine(convId);
		await message.sending;
	}

	private drainLine(convId: string): Promise<void> {
		const running = this.lines.get(convId);
		if (running) return running; // It reads the Store again before it ends, so it takes the newer messages along.
		const line = Promise.resolve().then(() => this.walkLine(convId));
		this.lines.set(convId, line);
		return line;
	}

	/**
	 * Sends the unsent messages until none is left or one cannot go now (no engine, another session, a summary, a work notice that starts
	 * its turn); what ends that state starts the line again. The next message goes once the engine answered this one, that is, started its turn or queued it. The engine's
	 * earlier `queued` frame says only that it read the command: messages sent on that frame still changed places.
	 */
	private async walkLine(convId: string): Promise<void> {
		try {
			for (;;) {
				const rt = this.rt(convId);
				if (this.omoStatus !== "ready" || this.maintenanceId || rt.rotating) return;
				if (rt.wakeStarting !== null || (rt.summary !== null && rt.summary.sessionId === rt.sessionId)) return;
				if (this.waitsForNextEngine(convId)) return this.holdForNextEngine(convId);
				const next = this.store.pendingMainUsers(convId)[0];
				if (!next) return;
				const message = this.lineMessages.get(next.seq) ?? this.storedLineMessage(next);
				const written = Promise.withResolvers<WrittenMessage>(), gone = Promise.withResolvers<null>();
				let left = false, again = false;
				rt.lineWait = () => { again = true; gone.resolve(null); };
				message.sending = this.prompt(convId, message.text, { ...message.options, messageSeq: next.seq, admitted: true, waited: message.waited, line: {
					written: (sent) => { left = true; written.resolve(sent); },
					returned: () => { left = false; again = true; },
					undelivered: () => { left = true; },
				} });
				const ended = message.sending.then(() => null, () => null);
				void ended.then(() => {
					if (!left) return;
					this.lineMessages.delete(next.seq);
					rt.stopMessages.delete(next.seq);
				});
				const sent = await Promise.race([written.promise, ended, gone.promise]);
				if (sent !== null) await this.awaitAnswer(convId, next.seq, sent, Promise.race([ended, gone.promise]));
				if (!left && !again) return;
			}
		} finally {
			this.rt(convId).lineWait = null;
			this.lines.delete(convId);
			if (this.omoStatus === "ready") void this.notifyWorkUpdates(convId); // A notice waits while the line runs.
		}
	}

	private restartLine(convId: string): void {
		if (this.omoStatus === "ready") void this.drainLine(convId).catch((error) => console.error(`message line (${convId}): ${errorMessage(error)}`));
	}

	/** A message whose send this gateway run does not know: what it needs is read back from the Store. */
	private storedLineMessage(user: StoredEvent): LineMessage {
		const data = user.data as { text: string; images?: string[]; references?: MessageReference[]; attachments?: AttachmentMetadata[]; documentFallback?: boolean; mode?: SendMode };
		const input = referencedInput(data.documentFallback ? "" : data.text, data.images ?? [], data.references, data.attachments, data.mode);
		return this.enterLine(user.seq, { text: input.text, options: { images: input.images, documents: data.attachments,
			originalText: data.documentFallback ? "" : data.text } });
	}

	/**
	 * An answer can be lost, and it must not hold the messages behind it for good; but a message sent past an unanswered one can overtake
	 * it. So after the limit the engine is asked: once it shows the message queued or in the transcript, its place is set and the next one
	 * goes. A message shown nowhere is reported to the owner and holds the next one until the missing limit; it is not sent again, because
	 * it may still arrive. The time a summary takes does not count: the message that started it is answered after it.
	 */
	private async awaitAnswer(convId: string, messageSeq: number, sent: WrittenMessage, answer: Promise<null>): Promise<void> {
		const limits = this.options.messageLine, limit = limits?.answerMs ?? MESSAGE_ANSWER_LIMIT_MS, missing = limits?.missingMs ?? MESSAGE_MISSING_LIMIT_MS;
		const rt = this.rt(convId);
		let from = performance.now(), checked = from, told = false;
		for (;;) {
			if (await this.within(answer.then(() => true), checked + limit).catch(() => false)) return;
			// An engine command can wait for the owner's own answer; nothing shows it, and it holds nobody.
			if (sent.command || this.omoStatus !== "ready") return;
			const counted = rt.summary !== null ? performance.now() : rt.summaryEndedAt;
			if (counted > from) {
				from = checked = counted;
				continue;
			}
			const place = await this.writtenPlace(convId, sent, limit);
			if (place === "placed" || this.omoStatus !== "ready") return;
			checked = performance.now();
			if (place === "summary") {
				from = checked;
				continue;
			}
			if (!told) this.emit(convId, "notice", { kind: "user-input-receipt-unknown", input_seq: sent.input.seq, message_seq: messageSeq,
				level: "warning", message: say(HUB_TEXT.sendReceiptUnknown) });
			told = true;
			if (checked - from >= missing) return;
		}
	}

	/** Where the engine shows a message it has not answered. */
	private async writtenPlace(convId: string, { input, sessionId }: WrittenMessage, limit: number): Promise<"placed" | "summary" | "missing"> {
		if (this.store.mainInputConsumed(input)) return "placed";
		const data = input.data as MainInput, deadline = performance.now() + limit;
		const [state, ledger] = await Promise.all([
			this.within(this.requireOmo().command<{ isCompacting?: boolean; ordered?: { text: string; clientInputId?: string }[] }>("get_state", { sessionId }), deadline).catch(() => null),
			this.within(this.currentLedger(convId, sessionId, this.generation), deadline).catch(() => null),
		]);
		const queued = state?.ordered?.some((item) => data.native_identity ? item.clientInputId === data.input_id : item.text === data.wire_message);
		if (queued || (ledger && this.ledgerInputEntry(ledger, data))) return "placed";
		return state?.isCompacting === true ? "summary" : "missing";
	}

	/** Bug 718: without a limit, one answer the engine never gives would hold every later message of the conversation. */
	private async within<T>(step: Promise<T>, deadline: number | null): Promise<T> {
		if (deadline === null) return step;
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			return await Promise.race([step, new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new EngineAnswerTimeout()), Math.max(0, deadline - performance.now()));
			})]);
		} finally {
			clearTimeout(timer);
		}
	}

	/**
	 * Bug 720: the engine refuses messages of this session until its summary ends, so the line stops until then. An engine that hands the
	 * session over refuses them too: the close of the session ends the wait, or a look at its state a second later asks again.
	 */
	private noteSummary(convId: string, sessionId: string): void {
		const rt = this.rt(convId);
		if (rt.summary?.sessionId === sessionId) return;
		clearTimeout(rt.summary?.timer);
		rt.summary = { sessionId, timer: undefined };
		this.watchSummary(convId, rt.summary);
	}

	/** The end event can be missed (a dropped link), so the engine's own state ends the wait too. */
	private watchSummary(convId: string, summary: SessionSummary): void {
		const every = this.options.messageLine?.summaryCheckMs ?? SUMMARY_CHECK_MS;
		summary.timer = setTimeout(async () => {
			const rt = this.rt(convId);
			if (this.omoStatus === "ready" && rt.sessionId === summary.sessionId) {
				const state = await this.within(this.requireOmo().command<{ isCompacting?: boolean }>("get_state", { sessionId: summary.sessionId }),
					performance.now() + every).catch(() => null);
				if (rt.summary !== summary) return;
				if (state === null || state.isCompacting === true) return this.watchSummary(convId, summary);
			}
			if (rt.summary === summary) this.endSummary(convId);
		}, every);
		summary.timer.unref?.();
	}

	private endSummary(convId: string): void {
		const rt = this.rt(convId);
		if (rt.summary === null) return;
		clearTimeout(rt.summary.timer);
		rt.summary = null;
		rt.summaryEndedAt = performance.now();
		this.restartLine(convId);
	}

	/** Sends input once. Native same-session compaction owns overflow recovery, never gateway replay. */
	private async prompt(convId: string, body: string, options: { readonly images?: string[]; readonly messageSeq?: number;
		readonly admitted?: boolean; readonly attachmentSnapshot?: ReturnType<Hub["attachments"]>; readonly protectedPayload?: boolean;
		readonly documents?: readonly AttachmentMetadata[];
		/** Bug 357: the accepted body of the stored user message `messageSeq`, before references, documents or handoff. */
		readonly originalText?: string;
		/** Bug 718: set for a message sent by its line; what is asked of the engine before the write is then limited. */
		readonly line?: LineSignals;
		readonly waited?: boolean;
	} & ({ readonly collaboration?: NonNullable<ReturnType<Store["nextAgentInput"]>>; readonly stageContinuationId?: string; readonly artifactRead?: never; readonly stage?: never } |
		{ readonly artifactRead: import("./security-allow.ts").ArtifactSecurityHold; readonly collaboration?: never; readonly stage?: never } |
		{ readonly stage: import("./agent/collaboration-types.ts").AgentArtifactStage; readonly collaboration?: never; readonly artifactRead?: never }) = {}): Promise<void> {
		const { images = [], messageSeq, admitted = false, attachmentSnapshot, protectedPayload = false, documents = [], collaboration, artifactRead, stage, originalText, line } = options;
		const stageContinuationId = stage?.continuationId ?? ("stageContinuationId" in options ? options.stageContinuationId : undefined);
		const authored = collaboration !== undefined || artifactRead !== undefined || stage !== undefined;
		this.requireVisibleAgent(convId);
		const conv = this.store.getConversation(convId);
		if (!conv) return;
		const rt = this.rt(convId);
		if (rt.rotating) return; // Accepted user intent remains definitely unsent until rotation finishes.
		const generation = this.generation;
		const run = rt.run;
		let input: StoredEvent | null = null;
		let nativeCommand = false;
		// Work 013ff0d3: a listed skill command is model input the engine expands, not a UI command. With input identity it takes
		// the handoff (after the command), binds collaboration tools and closes on a required-compaction refusal like a plain message.
		let skillCommand = false;
		let sessionId: string | null = null;
		const releaseAdmission = () => {
			rt.stopAdmissions.delete(releaseAdmission);
			if (rt.promptAdmissions.delete(releaseAdmission)) rt.admitting -= 1;
		};
		rt.promptAdmissions.add(releaseAdmission);
		if (messageSeq !== undefined && rt.stopMessages.delete(messageSeq)) rt.stopAdmissions.add(releaseAdmission);
		// Hold user admission through RPC settlement, including the idle-before-agent_start interval.
		rt.admitting += 1;
		try {
			({ sessionId } = await this.ensureSession(conv));
			if (generation !== this.generation || this.omoStatus !== "ready") return;
			const deadline = line ? performance.now() + (this.options.messageLine?.prepareMs ?? MESSAGE_PREPARE_LIMIT_MS) : null;
			this.toolMigrationBeforeTurn(convId);
			const reference = messageSeq ?? this.store.lastSeq(convId, "message.user");
			// sendText and reconnect recovery can share admission; only one may cross the write boundary.
			if (admitted && this.store.mainUserDispatched(convId, reference)) return;
			const commandName = body.slice(1).split(" ", 1)[0];
			nativeCommand = !authored && ((body === "." && images.length === 0) ||
				(body.startsWith("/") && (await this.within(this.commands(convId), deadline)).some((command) => command.name === commandName)));
			skillCommand = nativeCommand && rt.clientInputIdentity && startsWithSkillCommand(body);
			if (generation !== this.generation || this.omoStatus !== "ready" || rt.sessionId !== sessionId) return;
			if (admitted && this.store.mainUserDispatched(convId, reference)) return;
			const plain = (!nativeCommand || skillCommand) && !authored;
			const handoff = plain ? this.store.getSessionMeta(convId).handoff : null;
			const notes = plain ? this.userNotesFor(convId) : [];
			const attached = attachmentSnapshot ?? this.attachments(images);
			const text = [body, attached.note].filter(Boolean).join("\n\n");
			const context = [...(handoff ? [quotedMemo(`${handoff}\n\nZGW_WORK_STATE ${JSON.stringify(this.workSummary(convId))}`)] : []),
				...(notes.length > 0 ? [`ZGW_WORK_USER_NOTES ${JSON.stringify(userNotesForMain(notes))}`] : [])].join("\n\n");
			// Bug 357: only the accepted body is an original; peer, artifact and recovery prompts are not.
			const original = !authored && originalText !== undefined && rt.clientInputIdentity && rt.originalInputProtection ? originalText : null;
			const inputId = collaboration?.activation.inputId ?? (original !== null ? this.acceptedInputId(convId, reference) : null) ?? crypto.randomUUID();
			const originalReceipt = original !== null
				? originalInput({ inputId, origin: "human", receiptId: messageReceiptId(reference), text: original }) : null;
			const message = context ? withContext(`${context}\n\n[이번 메시지]\n`, text) : text;
			const wire = nativeCommand || rt.clientInputIdentity ? message : `ZGW_MAIN_INPUT ${JSON.stringify({ input_id: inputId, message_seq: reference })}\n${message}`;
			const params: Record<string, unknown> = {
				sessionId, message: wire,
				streamingBehavior: "steer",
				...(!authored ? { sessionTitlePrompt: body } : {}),
				...(rt.clientInputIdentity ? { clientInputId: inputId } : {}),
				...(originalReceipt ? { originalInput: originalReceipt } : {}),
				// Only the owner's messages have a line; a notice, a registered agent's request or a recovery interrupts nothing.
				...(line && rt.responseInterrupt && !options.waited ? { interruptResponse: true } : {}),
			};
			if (attached.images.length) params.images = attached.images;
			// Mac documents and their read binding belong to the owner's own input only; authored peer inputs never carry them.
			const incarnation = !authored && this.options.documents ? rt.documentIncarnation : undefined;
			if (!authored) {
				const native = documents.filter((item) => item.readMode === "native-document");
				if (native.length && this.options.documents && rt.clientInputIdentity) {
					try { Object.assign(params, this.options.documents.dispatchDocuments(convId, native)); }
					catch (error) { if (!(error instanceof AttachmentStoreError)) throw error; }
				}
				if (incarnation && sessionId) await this.within(this.announceDocumentInput(sessionId, incarnation, inputId), deadline);
			}
			if (authored) {
				const lifecycle = this.collaboration;
				if (!lifecycle) throw new CollaborationStoreError("collaboration_session_unavailable", 503);
				this.checkCollaborationText(body);
				const previousBinding = this.store.agentBinding(convId);
				if (!rt.clientInputIdentity) throw new CollaborationStoreError("client_input_identity_unavailable", 503);
				const context = collaboration ? { activationId: collaboration.activation.id,
					requestId: collaboration.activation.direction === "reply" ? collaboration.request.parentId : collaboration.request.id,
					rootId: collaboration.request.rootId } : { activationId: null, requestId: null, rootId: null };
				await lifecycle.bind(convId, inputId, { ...context,
					...(artifactRead ? { read: { continuationId: artifactRead.continuation.id, arguments: artifactRead.readArguments } } : {}),
					...(stageContinuationId ? { stage: { continuationId: stageContinuationId } } : {}),
					claim: binding => {
						if (generation !== this.generation || this.omoStatus !== "ready" || rt.sessionId !== sessionId ||
							rt.running || rt.run !== run || rt.admitting !== 1 || rt.rotating || this.maintenanceId) {
							throw new CollaborationStoreError("conversation_busy");
						}
						if (collaboration) {
							const { activation, request } = collaboration;
							input = this.store.admitAgentInput({ activationId: activation.id, activationRevision: activation.revision,
								requestRevision: request.revision, previousBinding, wireMessage: wire, nativeIdentity: rt.clientInputIdentity },
							binding, lifecycle.gate(request));
						} else if (artifactRead && previousBinding) {
							input = this.store.admitArtifactRead({ holdId: artifactRead.id, expectedRevision: artifactRead.revision,
								previousBinding, wireMessage: wire }, binding, lifecycle.artifactRead(artifactRead));
						} else if (stage && previousBinding) {
							input = this.store.admitStageInput({ transferId: stage.transferId, previousBinding, wireMessage: wire }, binding, lifecycle.gate());
						} else throw new CollaborationStoreError("artifact_resume_conflict");
						this.publishStored(input);
					} });
			} else {
				if ((!nativeCommand || skillCommand) && rt.clientInputIdentity) {
					// The owner's own message never depends on collaboration capability: a refused bind only leaves the tools unbound.
					try { if (this.collaboration) await this.within(this.collaboration.bind(convId, inputId), deadline); }
					catch (error) {
						if (!(error instanceof CollaborationStoreError) && !(error instanceof OmoCommandError)) throw error;
						this.collaboration?.retire(convId);
						this.emit(convId, "agent.collaboration.blocked", { code: error instanceof CollaborationStoreError ? error.code : "collaboration_native_unavailable" });
					}
				} else this.collaboration?.retire(convId);
				// The owner's own input lifts the Stop, a native command included (todo 17 F6/F7: the owner's command releases it the same way); its
				// human original-input receipt is what makes it the owner's. Peer, artifact-read and recovery prompts carry none.
				if (originalReceipt !== null && conv.agentId) await this.within(this.liftOwnerStop(convId, sessionId, reference), deadline);
				if (messageSeq !== undefined) await this.within(this.tellGuard(convId, sessionId, messageSeq), deadline);
				// Bug 714: the waits above can outlast the session (an update closes the old engine's main and the number changes).
				// Nothing is recorded or sent for a session that is no longer this conversation's: the message stays undispatched,
				// and recovery sends it once to the session that takes over.
				if (generation !== this.generation || this.omoStatus !== "ready" || rt.sessionId !== sessionId) return;
				if (admitted && this.store.mainUserDispatched(convId, reference)) return;
				input = this.emit(convId, "main.input", {
					origin: "user", input_ref: { message_seq: reference },
					session_path: this.store.getConversation(convId)?.threadId, handoff, ...(notes.length > 0 ? { user_notes: notes.map(({ id }) => id) } : {}),
					...(!nativeCommand || rt.clientInputIdentity ? {
						input_id: inputId, wire_message: wire, native_identity: rt.clientInputIdentity,
					} : {}),
				});
			}
			if (incarnation && input) this.options.documents?.bindings.setInput(convId, incarnation, inputId, input.seq);
			if (admitted) this.store.appendEvent(convId, "main.user.dispatched", { message_seq: reference, input_seq: input?.seq });
			const sent = this.requireOmo().command<{ disposition?: string }>("prompt", params);
			const command = nativeCommand && !skillCommand;
			if (input && !command) rt.unanswered.add(input);
			if (input && sessionId !== null) line?.written({ input, sessionId, command });
			if (collaboration) testCrashPoint("collaboration.input.rpc-written");
			const receipt = await sent;
			// Verifier F2: the owner pressed Stop while this prompt was on its way; the turn it started is stopped now that it exists.
			if (rt.stopAdmissions.delete(releaseAdmission) && sessionId !== null && rt.sessionId === sessionId && receipt?.disposition !== "handled") {
				await this.stopSession(convId, sessionId, "owner");
			}
			if (input) this.inputAnswered(convId, input); // Before the check of a queued one below, which leaves out what has no answer yet.
			if (input && generation === this.generation && this.omoStatus === "ready" && rt.sessionId === sessionId) {
				this.store.ackMainInput(input);
				if (collaboration) {
					const activation = this.store.getAgentActivation(collaboration.activation.id);
					if (activation?.binding) this.store.recordAgentActivationEvidence({ activationId: activation.id,
						expectedRevision: activation.revision, state: "acknowledged" }, activation.binding);
				}
				if (nativeCommand && receipt?.disposition === "handled") this.emit(convId, "main.input.handled", { input_seq: input.seq });
				if (!rt.running && receipt?.disposition === "queued") void this.reconcileMainUsers(convId, sessionId, generation);
			}
			this.decisions?.refresh();
		} catch (error) {
			// Bug 720: nothing of this message ran, whatever became of the session meanwhile. It takes its place in the line again, under the
			// same message and input id, and goes once the summary ended, or once the next engine has the session.
			const again = goesAgain(error);
			if (line && input && messageSeq !== undefined && this.omoStatus === "ready" && again !== null) {
				this.emit(convId, "main.input.handled", { input_seq: input.seq, reason: again });
				this.store.reopenMainUser(convId, messageSeq, again);
				line.returned();
				if (rt.stopAdmissions.delete(releaseAdmission)) rt.stopMessages.add(messageSeq); // A Stop pressed meanwhile is for its turn.
				if (sessionId !== null) this.noteSummary(convId, sessionId);
				return;
			}
			if (generation !== this.generation || this.omoStatus !== "ready") return;
			// A retired session's late answer: retirement already closed its input, so it must not close or report it again.
			const retired = sessionId !== null && rt.sessionId !== sessionId;
			if (line && messageSeq !== undefined && !retired && error instanceof EngineAnswerTimeout) {
				// Recorded as closed: recovery must not send it later, next to the copy the owner sends again.
				this.store.appendEvent(convId, "main.user.dispatched", { message_seq: messageSeq, reason: "undelivered" });
				line.undelivered();
				this.emit(convId, "notice", { kind: "user-message-undelivered", message_seq: messageSeq, level: "warning",
					message: say(HUB_TEXT.messageUndelivered, { text: (originalText || body).slice(0, 80) }) });
				if (protectedPayload) throw new SecurityRuntimeError("dispatch_failed");
				return;
			}
			// Bug 224: the engine refused this prompt before accepting it, so it never runs and must not hold the turn.
			// Native commands ("." continues through a queued custom message) and unknown delivery stay open.
			const refused = !retired && input !== null && (!nativeCommand || skillCommand) && error instanceof OmoCommandError &&
				error.command === "prompt" && REQUIRED_COMPACTION_REFUSALS.has(error.code) && !this.store.mainInputConsumed(input);
			if (refused && input) this.emit(convId, "main.input.handled", { input_seq: input.seq, reason: "prompt_rejected" });
			if (protectedPayload) throw new SecurityRuntimeError("dispatch_unknown");
			if (retired) return;
			if (collaboration) {
				const activation = this.store.getAgentActivation(collaboration.activation.id);
				if (error instanceof CollaborationStoreError && COLLABORATION_DEFINITE_REFUSALS.has(error.code)) {
					this.store.rejectQueuedAgentInput(collaboration.activation.id, error.code);
					this.wakeCollaborationReplies();
				}
				if (activation?.binding && activation.state !== "queued") this.store.recordAgentActivationEvidence({
					activationId: activation.id, expectedRevision: activation.revision, state: "unknown" }, activation.binding);
				if (error instanceof CollaborationStoreError) this.emit(convId, "agent.collaboration.blocked", { code: error.code });
				else this.emit(convId, "agent.collaboration.blocked", { code: "dispatch_unknown" });
				return;
			}
			if (stage) {
				// A stage continuation that crossed admission is never sent again (its binding replaced the staging one); a definite refusal
				// before that ends it (F2), and any other failure leaves it queued for the next dispatch.
				if (error instanceof CollaborationStoreError && COLLABORATION_DEFINITE_REFUSALS.has(error.code)) this.store.rejectStageInput(stage.transferId, error.code);
				this.emit(convId, "agent.collaboration.blocked", { code: error instanceof CollaborationStoreError ? error.code : "dispatch_unknown", transferId: stage.transferId });
				return;
			}
			if (artifactRead) {
				const hold = this.store.artifactSecurityHold(artifactRead.id);
				if (hold?.continuation.state === "dispatched" && hold.continuation.targetBinding) this.store.recordArtifactDelivery({
					holdId: hold.id, dispatchReceiptId: hold.continuation.dispatchReceiptId,
					releaseReceiptId: hold.continuation.releaseReceiptId, state: "unknown" }, hold.continuation.targetBinding);
				this.emit(convId, "agent.collaboration.blocked", { code: error instanceof CollaborationStoreError ? error.code : "dispatch_unknown",
					holdId: artifactRead.id });
				return;
			}
			if (error instanceof AgentSessionError) return; // The definition failure was already persisted and broadcast.
			const message = errorMessage(error);
			const notOpened = error instanceof OmoCommandError && error.command === "open_session" && sessionPathRetryMs(error) !== null;
			this.emit(convId, "error", refused ? { kind: "compaction-required", message: say(COMPACTION_REQUIRED_MESSAGE) }
				: notOpened ? { message: say(HUB_TEXT.notOpened) } : this.turnError(message));
		} finally {
			releaseAdmission();
			if (input) this.inputAnswered(convId, input);
			// An owner input that superseded a peer execution ended that request and queued its requester's reply.
			if (!authored) { void this.dispatchCollaboration(convId); this.wakeCollaborationReplies(); }
		}
	}

	/**
	 * Improvement 822: a message that carries the owner's answer to main's git security card goes to its session's guard first, so main
	 * finds the approval when it runs git again, and only this session has it. A guard that refuses gives none: the check asks again.
	 */
	private async tellGuard(convId: string, sessionId: string, messageSeq: number): Promise<void> {
		const given = this.store.guardCardAnswer(messageSeq);
		if (!given) return;
		if (given.allow) this.keepAllowed(convId, given.allow.values, given.actionId);
		try { await this.requireOmo().command("extension_request", { sessionId, name: GIT_GUARD_ANSWER_RPC, data: given.answer }); }
		catch (error) {
			if (!(error instanceof OmoCommandError)) throw error;
			console.error(`git guard answer (${convId}): ${errorMessage(error)}`);
		}
	}

	/** "Allow and proceed" on a git security card. The values are the user's findings: a failure's log names its kind only. */
	private keepAllowed(conv: string, values: GuardAllow["values"], actionId: string): void {
		try { this.options.gitGuardAllow?.(values, actionId); }
		catch (error) {
			console.error(`git guard allow ${actionId}: ${error instanceof Error ? error.name : "failed"}`);
			this.emit(conv, "notice", { message: say(HUB_TEXT.gitGuardAllowFailed), level: "error" });
		}
	}

	/**
	 * Web onboarding todo 8: the engine's turn error for a Claude account that must sign in again (anthropic-subscription
	 * sign-in-again.js) ends with a terminal command; the chat shows where to sign in instead, with the re-login action.
	 */
	private turnError(message: string): { message: string; kind?: "continuity-protected" | "sign-in-required"; action?: "login" } {
		if (message.includes(INSTRUCTIONS_MISSING)) return { message: say(HUB_TEXT.instructionsMissing) };
		if (message.includes(SUMMARY_DAMAGED)) return { message: say(HUB_TEXT.summaryDamaged) };
		if (!message.includes(ENGINE_SIGN_IN_ERROR)) return this.continuityError(message);
		this.refreshAttention();
		return { kind: "sign-in-required", action: "login", message: say(HUB_TEXT.signInAgain) };
	}

	/**
	 * Work 0d5f1d7d: one error notice in `conv` per broken settings file and chat (`key`). A tool call that ran proves the
	 * engine loaded its settings again, so a later break of the same file is told again. Other refusals tell nothing.
	 */
	private settingsRefusal(key: string, conv: string, event: OmoEvent, work?: string): void {
		if (!event.isError) {
			this.settingsRefused.delete(key);
			return;
		}
		const told = this.settingsRefused.get(key) ?? new Set<string>();
		for (const file of settingsRefusalFiles(event.result)) {
			if (told.has(file)) continue;
			told.add(file);
			const message = work === undefined ? say(HUB_TEXT.settingsRefused, { file }) : say(HUB_TEXT.workSettingsRefused, { file, work });
			this.emit(conv, "notice", { kind: "settings-refused", level: "error", message });
		}
		if (told.size > 0) this.settingsRefused.set(key, told);
	}

	/** Work 0d5f1d7d: a work session's event (main.ts onWorkEvent); its settings refusal is told in the owner's chat. */
	workToolResult(work: { readonly id: string; readonly ownerConv: string; readonly title: string }, event: OmoEvent): void {
		if (event.type === "tool_execution_end") this.settingsRefusal(`work:${work.id}`, work.ownerConv, event, work.title);
	}

	private continuityError(message: string): { message: string; kind?: "continuity-protected" } {
		if (!CONTEXT_OVERFLOW.test(message)) return { message };
		return {
			kind: "continuity-protected",
			message: say(HUB_TEXT.continuityProtected, { message }),
		};
	}

	private now(): number {
		return this.options.now?.() ?? Date.now();
	}

	async sendVoice(convId: string, audio: Blob, filename: string, src: Source): Promise<string> {
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
		const rt = this.rt(convId);
		rt.admitting += 1;
		try {
			const text = await this.stt.transcribe(audio, { language: this.options.sttLanguage, filename });
			await this.sendText(convId, text, { ...src, device: src.device ?? "mic" }, "owner-voice");
			return text;
		} finally {
			rt.admitting -= 1;
		}
	}

	async interrupt(convId: string): Promise<void> {
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
		const rt = this.rt(convId);
		if (convId === "main") this.providerRetries.cancel(convId);
		if (rt.handedOver !== null) rt.handedOver.stopped = true;
		// Verifier F2: a turn whose input is durable but whose agent_start the Hub has not handled yet is running in the engine, and a
		// prompt still on its way starts one; both are stopped, never skipped as idle.
		const inFlight = [...rt.promptAdmissions];
		if (this.lines.has(convId) || rt.wakeStarting !== null) for (const waiting of this.store.pendingMainUsers(convId)) rt.stopMessages.add(waiting.seq);
		// Operator decision q1 (one Stop state): an agent's Stop stands until the owner's next message. The durable marker names the
		// owner's last message, so the next one lifts it; peer and artifact-read inputs for the agent wait (queued) while it stands.
		const agent = Boolean(this.store.getConversation(convId)?.agentId);
		if (agent) this.store.appendEvent(convId, OWNER_STOP, { owner_input_revision: this.store.lastSeq(convId, "message.user") });
		if (this.store.mainTurn(convId) !== null) this.store.appendEvent(convId, TURN_STOP, {});
		// F4 (operator Q1 decision): Stop ends the agent's requests parked or waiting on their own 294 card; their requesters are told once.
		if (agent) {
			this.store.endHeldOnOwnerStop(convId);
			this.wakeCollaborationReplies();
		}
		if (!rt.sessionId || !rt.running) {
			// Bug 556: no abort reaches the engine's turn; consume the next observed main provider retry until a new turn starts (also
			// when a durable main turn or an admission in flight is stopped below).
			if (convId === "main") this.mainProviderRetryStopped = true;
			if (!rt.sessionId || (this.store.mainTurn(convId) === null && inFlight.length === 0)) {
				// An idle agent still owns its background work: the session Stop ends it and holds the session's automatic turns too.
				if (agent && rt.sessionId && this.omoStatus === "ready") await this.stopSession(convId, rt.sessionId, "owner");
				return;
			}
		}
		for (const admission of inFlight) rt.stopAdmissions.add(admission);
		// Stopping a run that executes a peer request is the owner cancelling that request: it is recorded before the abort,
		// so the aborted run settles once on the cancel path and the requester gets one result-less final reply.
		const activationId = this.store.agentBinding(convId)?.activationId ?? null;
		const executing = activationId !== null && (this.store.mainTurn(convId)?.inputs.some(input => {
			const data: MainInput = JSON.parse(JSON.stringify(input.data));
			return (data.origin === "agent_collaboration" || data.origin === "agent_tool_permission") && data.input_ref.activation_id === activationId;
		}) ?? false);
		const cancelled = executing ? this.store.cancelStoppedAgentExecution(convId, activationId, "owner_stopped") : null;
		if (cancelled) {
			this.wakeCollaborationReplies();
			// An agent's session Stop ends this run first and then everything the session owns, in one command; every other running
			// execution of a child cancelled with it is stopped on its own session. Main's run is aborted on the cancel path.
			await this.interruptCancelledCollaboration(agent ? convId : undefined);
			if (agent) await this.stopSession(convId, rt.sessionId, "owner");
		} else await this.stopSession(convId, rt.sessionId, "owner");
		this.dialogs.cancelScope(this.conversationScope(convId), say(HUB_TEXT.userStopped));
		this.decisions?.stopGuardCards(this.conversationScope(convId));
	}

	/**
	 * Agent isolation todo 18 (verifier F-STRAND): the engine's session Stop cancels every input queued before it and names their client
	 * ids (`cancelledInputs`). Exactly those main inputs are settled as handled (cancelled as unstarted effects), so the turn that carried
	 * them closes instead of waiting on an input that will never run; the conversation's queue is then dispatched once, so the Stop
	 * marker's notice and the owner-first order apply as for any other Stop.
	 */
	private settleCancelledInputs(convId: string, answer: unknown): void {
		const ids = typeof answer === "object" && answer !== null && "cancelledInputs" in answer && Array.isArray(answer.cancelledInputs)
			? new Set(answer.cancelledInputs.filter((id): id is string => typeof id === "string")) : new Set<string>();
		if (ids.size === 0) return;
		for (const input of this.store.mainTurn(convId)?.inputs ?? []) {
			const inputId = (input.data as MainInput).input_id;
			if (typeof inputId === "string" && ids.has(inputId) && !this.store.mainInputConsumed(input)) {
				this.emit(convId, "main.input.handled", { input_seq: input.seq, reason: "cancelled_by_stop" });
			}
		}
		void this.dispatchCollaboration(convId);
	}

	/** Operator decision q1: the latest owner Stop of an agent conversation, the owner message it names, and whether it was lifted. */
	private ownerStop(convId: string): { readonly seq: number; readonly revision: number; readonly lifted: boolean } | null {
		const seq = this.store.lastSeq(convId, OWNER_STOP);
		if (seq === 0) return null;
		const data: unknown = this.store.getEvent(seq)?.data;
		const revision = typeof data === "object" && data !== null && "owner_input_revision" in data && typeof data.owner_input_revision === "number"
			? data.owner_input_revision : 0;
		return { seq, revision, lifted: this.store.lastSeq(convId, OWNER_STOP_LIFTED) > seq };
	}

	/** The owner's Stop stands while the owner has written nothing since it. */
	ownerStopStands(convId: string): boolean {
		const stop = this.ownerStop(convId);
		return stop !== null && stop.revision === this.store.lastSeq(convId, "message.user");
	}

	/**
	 * The owner's own next input (`reference`, written after the Stop) lifts the Stop: the engine's hold is released right before that
	 * input is sent, once. Peer requests, artifact reads and recovery prompts (no human receipt) never come here.
	 */
	private async liftOwnerStop(convId: string, sessionId: string, reference: number): Promise<void> {
		const stop = this.ownerStop(convId);
		if (stop === null || stop.lifted || reference <= stop.revision) return;
		await this.requireOmo().command("resume_session", { sessionId, mode: "release" });
		this.store.appendEvent(convId, OWNER_STOP_LIFTED, { stop_seq: stop.seq, message_seq: reference });
	}

	/** Tells each requester whose queued request waits on this agent's owner Stop why, once per Stop. */
	private noticeOwnerStopped(convId: string): void {
		const stop = this.ownerStop(convId);
		if (stop === null) return;
		for (const request of this.store.listAgentRequests(convId).requests) {
			if (request.targetConv !== convId || request.state !== "queued") continue;
			const told = this.store.eventsOf(request.requesterConv, ["agent.collaboration.status"], stop.seq).some((e) => typeof e.data === "object" &&
				e.data !== null && "requestId" in e.data && e.data.requestId === request.id && "reason" in e.data && e.data.reason === OWNER_STOPPED_REASON);
			if (!told) this.emit(request.requesterConv, "agent.collaboration.status", { requestId: request.id, state: request.state, revision: request.revision,
				reason: OWNER_STOPPED_REASON });
		}
	}

	/**
	 * Agent isolation todo 18. Main keeps its turn abort. An agent session gets the engine's Stop with receipts: the owner's Stop ends
	 * everything the session owns (`background: "session"`); a cancelled peer request ends only the run that executes it and the
	 * background work that run started (`background: "stop"`), never another activation's. A receipt that names an execution the
	 * engine could not stop is logged with the conversation; nothing treats the Stop as complete from the answer alone.
	 */
	private async stopSession(convId: string, sessionId: string, scope: "owner" | "run"): Promise<void> {
		if (!this.store.getConversation(convId)?.agentId) {
			await this.requireOmo().command("abort", { sessionId });
			if (this.options.moving?.(sessionId)) await this.stopMovedCells(convId, sessionId);
			return;
		}
		const answer = await stopEngineSession(this.requireOmo(), sessionId, scope === "owner" ? "session" : "stop");
		this.settleCancelledInputs(convId, answer);
		const receipt = ownedStopReceipt(answer);
		if (receipt.failed.length > 0) console.error("agent_stop_incomplete", JSON.stringify({ conv: convId, scope, failed: receipt.failed.slice(0, 8) }));
	}

	/**
	 * Improvement 230: `/compact` asks the engine to summarize this conversation's session now. The message stays in the
	 * history and its input is closed before the RPC, so recovery never sends it. While an answer runs, a summary runs, a
	 * retry waits or the session is being replaced it is refused with a notice and never queued. The engine's own
	 * compaction_start/compaction_end events carry the usual start and terminal notices; this returns once the RPC is sent.
	 */
	private async manualCompact(convId: string, messageSeq: number, instructions: string, protectedPayload: boolean): Promise<void> {
		const conv = this.store.getConversation(convId);
		if (!conv) return;
		const rt = this.rt(convId);
		const refuse = (message: Text) => this.refuseCompact(convId, message, protectedPayload);
		const held = () => rt.rotating || this.closeUncertain(convId) ? COMPACT_REFUSED.session
			: this.manualCompactions.has(convId) ? COMPACT_REFUSED.compacting
			: rt.running || rt.handedOver !== null || rt.promptAdmissions.size > 0 || rt.waking !== null || this.store.pendingMainUsers(convId).length > 0
				? COMPACT_REFUSED.answering : null;
		const early = this.omoStatus !== "ready" ? COMPACT_REFUSED.engine : held();
		if (early) return refuse(early);
		const generation = this.generation;
		let sessionId: string;
		let state: { isStreaming?: boolean; isCompacting?: boolean; isBashRunning?: boolean; pendingMessageCount?: number; retryAttempt?: number };
		try {
			({ sessionId } = await this.ensureSession(conv));
			state = await this.requireOmo().command("get_state", { sessionId });
		} catch (error) {
			console.error(`manual compaction state: ${errorMessage(error)}`);
			return refuse(COMPACT_REFUSED.engine);
		}
		if (this.omoStatus !== "ready") return refuse(COMPACT_REFUSED.engine);
		if (generation !== this.generation || rt.sessionId !== sessionId) return refuse(COMPACT_REFUSED.session);
		const busy = held() ?? (state.isCompacting ? COMPACT_REFUSED.compacting
			: (state.retryAttempt ?? 0) > 0 ? COMPACT_REFUSED.retrying
			: state.isStreaming || state.isBashRunning || (state.pendingMessageCount ?? 0) > 0 ? COMPACT_REFUSED.answering : null);
		if (busy) return refuse(busy);
		this.manualCompactions.add(convId);
		const input = this.emit(convId, "main.input", { origin: "user", input_ref: { message_seq: messageSeq },
			session_path: this.store.getConversation(convId)?.threadId, handoff: null });
		if (input) {
			this.store.ackMainInput(input);
			this.emit(convId, "main.input.handled", { input_seq: input.seq, reason: "compact" });
		}
		const before = this.store.lastSeq(convId, "session.compaction");
		void this.requireOmo().command("compact", { sessionId, ...(instructions ? { customInstructions: instructions } : {}) })
			.catch(async (error) => {
				if (generation !== this.generation || this.rt(convId).sessionId !== sessionId) return;
				// A summary that started reports its own terminal notice and failure log line (bug 223).
				const reported = this.store.eventsOf(convId, ["session.compaction"], before).some((event) => (event.data as { status?: string }).status !== "running");
				if (reported) return;
				if (!this.providerErrorChecker) this.providerErrorChecker = (await import("./security-check.ts")).defaultChecker();
				console.error("manual_compaction_failed", JSON.stringify({ error: sanitizeProviderError(errorMessage(error), this.providerErrorChecker) ?? "unknown" }));
				this.emit(convId, "error", { kind: "compaction-failed", action: "retry", message: compactNotReported() });
			})
			.catch((error) => console.error(`manual compaction: ${errorMessage(error)}`))
			.finally(() => this.manualCompactions.delete(convId));
	}

	/** A security hold that released this `/compact` ends as failed (nothing was sent), not as an unconfirmed send. */
	private refuseCompact(convId: string, message: Text, protectedPayload: boolean): void {
		this.emit(convId, "notice", { kind: "compact-refused", level: "warning", message: say(message) });
		if (protectedPayload) throw new SecurityRuntimeError("dispatch_failed");
	}


	/** omo's slash commands and skills for the conversation's session, trimmed to what the input menu shows. */
	async commands(convId: string): Promise<SlashCommand[]> {
		const conv = this.store.getConversation(convId);
		if (!conv) throw new Error(`unknown_conversation:${convId}`);
		const { sessionId } = await this.ensureSession(conv);
		const { commands } = await this.requireOmo().command<{ commands: { name: string; description?: string; source: string }[] }>("get_commands", { sessionId });
		const visible = conv.agentId ? allowedAgentCommands(commands, await this.appliedSkills(conv.id, sessionId)) : commands;
		const listed = visible.map((c) => ({ name: c.name, description: c.description ?? "", source: c.source }));
		const own = [...(this.options.versionReport ? [VERSION_COMMAND] : []), ...(this.options.usageReport ? [USAGE_COMMAND] : []), COMPACT_COMMAND];
		return [...listed.filter((c) => !own.some((command) => command.name === c.name)), ...own];
	}

	/**
	 * T05/H-G02: the skills the agent session applied and can run now (zgw.agent_skills, states ready and missing_resource). A saved
	 * definition never changes an open session's skills, so the menu follows the session's manifest; a failed or malformed report
	 * (a missing list or entry throws here) lists none.
	 */
	private async appliedSkills(convId: string, sessionId: string): Promise<ReadonlySet<string>> {
		const report = await this.agentSkillsReport(convId, sessionId);
		return new Set(menuSkillNames(report));
	}

	/** The session's zgw.agent_skills report: applied (its bound manifest), not_ready (no manifest bound yet) or unknown (a failed or malformed report). */
	private async agentSkillsReport(convId: string, sessionId: string): Promise<AgentSkillsReport> {
		try {
			const report = await this.requireOmo().command<{ ready?: unknown; appliedSha?: unknown; manifest?: unknown; skills?: unknown }>("extension_request",
				{ sessionId, name: "zgw.agent_skills" });
			if (report.ready !== true) return { state: "not_ready", appliedSha: null, manifest: null, items: [] };
			if (!Array.isArray(report.skills) || !report.skills.every((entry) => typeof entry?.name === "string" && typeof entry?.state === "string")) {
				throw new Error("malformed_skills_report");
			}
			return { state: "applied", appliedSha: typeof report.appliedSha === "string" ? report.appliedSha : null, manifest: typeof report.manifest === "string" ? report.manifest : null,
				items: (report.skills as { name: string; state: string }[]).map(({ name, state }) => ({ name, state })) };
		} catch (error) {
			console.error(`agent skills report failed (${convId}): ${errorMessage(error)}`);
			return { state: "unknown", appliedSha: null, manifest: null, items: [] };
		}
	}

	/**
	 * Todo 25: what an agent conversation's open session applied, read without opening one (GET /api/agents/:id/runtime). No open session
	 * (or a rotation in progress) is `none` with no skills; the saved definition is the agent detail's own value.
	 */
	async agentRuntime(convId: string): Promise<{ session: "open" | "none"; skills: (AgentSkillsReport & { readonly menu: readonly string[] }) | null }> {
		const rt = this.runtime.get(convId);
		const sessionId = rt?.sessionId;
		if (!sessionId || rt.rotating || this.omoStatus !== "ready") return { session: "none", skills: null };
		const skills = await this.agentSkillsReport(convId, sessionId);
		return { session: "open", skills: { ...skills, menu: menuSkillNames(skills) } };
	}

	answerAction(data: ActionAnswerData, conv?: string): boolean {
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
		if (this.decisions) {
			if (!data || typeof data.actionId !== "string") return this.decisions.answerAction(data, conv);
			const pending = this.resolvePendingAction(data.actionId);
			const request = pending?.question ?? pending?.dialog;
			const decision = request ? this.store.getDecisionBySource({
				scope: request.scope, sourceSessionPath: request.targetSessionPath, sourceRequestId: request.sourceRequestId,
			}) : null;
			return this.decisions.answerAction(data, conv, decision?.id);
		}
		return this.answerPendingAction(data);
	}

	private answerPendingAction(data: ActionAnswerData): boolean {
		const pending = this.resolvePendingAction(data.actionId);
		if (!pending) return false;
		if (pending.question) return this.answerQuestion(pending.question, data);
		const request = pending.dialog;
		if (!request || !this.currentScopedUiOwner(request.scope, request.targetSessionPath)) return false;
		let answer: DialogAnswer;
		if (data.cancel) answer = { kind: "cancel", reason: null };
		else if (typeof data.confirmed === "boolean") answer = { kind: "confirm", confirmed: data.confirmed };
		else if (typeof data.value === "string") answer = { kind: "value", value: data.value };
		else return false;
		return this.dialogs.answer(request.actionId, answer);
	}

	async onEvent(event: OmoEvent): Promise<void> {
		this.eventCount += 1;
		if (event.type === "auth_accounts_changed") this.refreshAttention();
		const sessionId = typeof event.sessionId === "string" ? event.sessionId : null;
		const conv = sessionId ? this.sessionToConv.get(sessionId) : undefined;
		if (!conv || !sessionId) return;
		const owner = this.ownerForConversation(conv, sessionId);
		if (!owner) return;
		if (!this.isCurrentScopedUiOwner(owner)) return;
		if (this.handleScopedNativeEvidence(owner, event)) return;
		if (event.type === "question_resolved") {
			this.handleScopedQuestionResolution(owner, event);
			return;
		}
		const rt = this.rt(conv);
		switch (event.type) {
			case "session_lifecycle":
				if (conv === "main") this.observeMainProviderRetry(sessionId, providerRetry(event.lifecycle));
				return;
			case "extension_event": {
				if (event.name === PROMPT_CACHE_EVENT) {
					const report = promptCacheReport(event.data);
					if (!report) return;
					this.store.setPromptCache(conv, report.cache && { ...report.cache, hidden: rt.hidden });
					this.refreshCacheWarm();
				} else if (event.name === TURN_STARTED_EVENT) {
					rt.statsTurnId = nativeTurnStarted(event.data);
					rt.statsMessageIndex = 0;
				} else if (event.name === TURN_STATS_EVENT && rt.durableId) {
					const measured = nativeTurnStats(event.data);
					if (!measured) return;
					const stored = this.store.appendTurnStats(conv, rt.durableId, measured);
					if (stored) this.publishStored(stored);
				} else if (event.name === AGENT_WARNING_EVENT) {
					const notice = agentWarningNotice(event.data);
					if (notice) this.emit(conv, "notice", notice);
				} else if (event.name === MAIN_WAITS_WANTED) this.resendMainWaits(conv);
				return;
			}
			case "entry_appended": {
				// Native emits message_end before persistence; this later event closes that gap.
				const entry = nativeReplyEntry(event.entry);
				if (entry && this.options.replies) {
					this.options.replies.observe({ sessionPath: owner.sessionPath, conv, title: this.store.getConversation(conv)?.title ?? "Reply" },
						[entry], this.options.replies.revision());
					return;
				}
				return this.options.replies ? this.syncLedger(conv) : undefined;
			}
			case "agent_start":
				if (conv === "main") {
					this.mainProviderRetryStopped = false;
					this.providerRetries.clear(conv);
				}
				// The engine's own retry inside a turn starts it again.
				this.hideTurn(conv, rt.warming || (rt.running && rt.hidden));
				rt.warming = false;
				if (!rt.hidden) rt.warmHold = false;
				rt.run++;
				rt.running = true;
				rt.cutRun = null;
				this.endWakeStart(conv, rt.wakeStarting);
				this.publishActivity(conv);
				this.startMainTurn(conv);
				this.movedRun(conv, sessionId);
				if (this.engineStartedLockedAgentTurn(conv)) void this.stopLockedAgentTurn(conv, sessionId);
				return;
			case "message_start": {
				const message = event.message as { role?: string; customType?: string } | undefined;
				const hidden = hiddenAfter(rt.hidden, message);
				if (hidden !== rt.hidden) {
					this.hideTurn(conv, hidden);
					this.publishActivity(conv);
				}
				if (message?.role === "assistant" && !hidden) {
					rt.itemId = this.nextId("m");
					rt.itemText = "";
				}
				return;
			}
			case "message_update": {
				const delta = event.assistantMessageEvent as { type?: string; delta?: string } | undefined;
				if (typeof delta?.delta !== "string" || !rt.itemId) return;
				if (delta.type === "text_delta") {
					rt.itemText += delta.delta;
					this.emit(conv, "message.delta", { itemId: rt.itemId, delta: delta.delta }, false);
				} else if (delta.type === "thinking_delta") {
					this.emit(conv, "thinking.delta", { itemId: rt.itemId, delta: delta.delta }, false);
				}
				return;
			}
			case "message_end": {
				const message = event.message as {
					role?: string; content?: ContentPart[] | string; stopReason?: string; errorMessage?: string; clientInputId?: string; timestamp?: unknown;
					customType?: string; details?: { notification_id?: string };
				} | undefined;
				if (message?.role === "user") {
					const input = this.store.mainUserInput(conv, owner.sessionPath, contentText(message.content), message.clientInputId);
					if (input) {
						const data: MainInput = JSON.parse(JSON.stringify(input.data));
						let native: { entry: LedgerEntry; durableId: string } | undefined;
						switch (data.origin) {
							case "user": case "work_update": break;
							case "agent_collaboration": case "agent_tool_permission": case "collaboration_artifact_read": case "collaboration_stage": {
								const ledger = await this.currentLedger(conv, sessionId, this.generation);
								const entry = ledger && this.ledgerInputEntry(ledger, data);
								if (!ledger || !entry) return;
								native = { entry, durableId: ledger.durableId };
								break;
							}
							default: return collaborationNever(data);
						}
						const consumed = this.store.consumeMainInput(input, native);
						if (consumed) this.publishStored(consumed);
						this.startMainTurn(conv);
					}
					return;
				}
				const wakeInput = rt.wake?.input;
				const wakeData = wakeInput?.data as MainInput | undefined;
				if (message?.role === "custom" && message.customType === "zgw.work_update"
					&& wakeInput && wakeData?.origin === "work_update"
					&& message.details?.notification_id === wakeData.input_ref.notification_id) {
					this.store.consumeMainInput(wakeInput);
					this.startMainTurn(conv);
					return;
				}
				if (message?.role === "custom" && message.customType === EVAL_CELL_NOTICE) {
					const notice = contentText(message.content);
					for (const cell of rt.handedOver?.cells ?? []) if (notice.includes(cell)) rt.handedOver?.cells.delete(cell);
					if (rt.handedOver !== null) this.restartLine(conv);
				}
				if (message?.role !== "assistant" || rt.hidden) return;
				rt.statsMessageIndex++;
				const itemId = rt.itemId ?? this.nextId("m");
				const content = typeof message.content === "string" ? [{ type: "text", text: message.content }] : message.content ?? [];
				const thinking = content.filter((c) => c.type === "thinking").map((c) => c.thinking ?? "").join("\n\n").trim();
				if (thinking) this.emit(conv, "thinking.final", { itemId, text: thinking });
				const text = content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
				if (text || rt.itemText) this.emit(conv, "message.final", {
					itemId, text: text || rt.itemText,
					...(rt.statsTurnId && rt.durableId && messageTimestamp(message.timestamp) &&
						message.stopReason !== "aborted" && message.stopReason !== "error" && !message.errorMessage
						? { engineTurn: { id: rt.statsTurnId, sessionId: rt.durableId, messageTimestamp: message.timestamp, messageIndex: rt.statsMessageIndex } } : {}),
				});
				if (message.stopReason === "aborted") {
					this.emit(conv, "notice", { message: say(HUB_TEXT.stopped), level: "info" });
				} else if (message.stopReason === "error" || message.errorMessage) {
					this.emit(conv, "error", this.turnError(message.errorMessage ?? say(HUB_TEXT.modelResponseError)));
				}
				rt.itemId = null;
				rt.itemText = "";
				return this.options.replies ? this.syncLedger(conv) : undefined;
			}
			case "tool_execution_start":
				if (rt.hidden) return;
				if (rt.handedOver !== null && !rt.handedOver.working && !this.options.moving?.(sessionId)) {
					rt.handedOver.working = true;
					this.restartLine(conv);
				}
				this.emit(conv, "progress.update", {
					itemId: event.toolCallId,
					kind: event.toolName,
					summary: summarizeArgs(event.args),
					status: "inProgress",
				});
				if (ASK_TOOL.test(String(event.toolName))) this.watchAsk(conv, String(event.toolCallId), event.args);
				return;
			case "tool_execution_end": {
				if (rt.hidden) return;
				this.unwatchAsk(String(event.toolCallId));
				const result = event.result as { content?: ContentPart[]; details?: { cells?: { status?: string }[] } } | undefined;
				if (this.options.moving?.(sessionId) && result?.details?.cells?.[0]?.status === "detached") this.startHandover(conv)?.cells.add(String(event.toolCallId));
				const output = (result?.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
				this.emit(conv, "progress.update", {
					itemId: event.toolCallId,
					kind: event.toolName,
					summary: summarizeArgs(event.args),
					status: event.isError ? "failed" : "completed",
					output: output.slice(0, 2000),
				});
				this.settingsRefusal(conv, conv, event);
				return;
			}
			case "compaction_start": {
				// During a run the engine queues messages behind its summary; otherwise it refuses them (bug 720).
				if (blockingCompaction(event) && !rt.running) this.noteSummary(conv, sessionId);
				if (!blockingCompaction(event) || this.compactionSeen(conv, event, false)) return;
				const requestId = typeof event.requestId === "string" ? event.requestId : undefined;
				this.emit(conv, "session.compaction", { status: "running", requestId, ...(event.reason === "manual" ? { reason: "manual" } : {}) });
				this.emit(conv, "notice", { kind: "compaction-started", level: "info", requestId,
					message: say(HUB_TEXT.compactionStarted) });
				return;
			}
			case "compaction_end": {
				if (blockingCompaction(event)) this.endSummary(conv);
				if (!blockingCompaction(event) || this.compactionSeen(conv, event, true)) return;
				const requestId = typeof event.requestId === "string" ? event.requestId : undefined;
				const outcome = compactionOutcome(event);
				this.emit(conv, "session.compaction", {
					...outcome, requestId, accepted: outcome.status === "completed",
					...(event.reason === "manual" ? { reason: "manual" } : {}),
				});
				switch (outcome.status) {
					case "cancelled":
						this.emit(conv, "notice", { kind: "compaction-cancelled", level: "warning", requestId,
							message: say(HUB_TEXT.compactionCancelled) });
						break;
					case "failed": {
						const recovery = COMPACTION_RECOVERY[outcome.failureKind];
						if (recovery.action === "login") this.refreshAttention();
						this.emit(conv, "error", { kind: "compaction-failed", requestId, failureKind: outcome.failureKind,
							action: recovery.action, message: say(COMPACTION_FAILED, { recovery: say(recovery.message) }) });
						void this.logCompactionFailure(outcome.failureKind, event.failure)
							.catch((error) => console.error(`compaction failure log: ${errorMessage(error)}`));
						if (this.compactionFailuresInRow(conv) >= this.freshSessionCompactionFailures()) this.openFreshSession(conv);
						break;
					}
					case "completed":
						this.emit(conv, "notice", { kind: "compaction-completed", level: "info", requestId,
							message: say(HUB_TEXT.compactionCompleted) });
						// R-12: a deterministic fallback replaced a failed summary (or skipped a repeat request). It applied, so it is not a failure.
						if (event.fallback !== undefined) void this.logCompactionFallback(event.fallback, event.reason)
							.catch((error) => console.error(`compaction fallback log: ${errorMessage(error)}`));
						break;
				}
				return;
			}
			case "agent_settled": {
				// Bug 794: taken before any wait, so an answer sent while the session is read is not judged by this turn's end.
				const turnEndSeq = this.store.newestSeq();
				const settledTurn = this.store.mainTurn(conv);
				const source = settledTurn?.source;
				const ownerTurn = this.store.mainConsumedSource(conv)?.origin === "user";
				// Todo 23 F9: this settle ends only the sessions of inputs it consumed; an input bound meanwhile (its prompt queued behind this run,
				// even when it joined this turn) is not consumed yet and keeps its session for its own run.
				const consumedInputs = () => new Set((this.store.mainTurn(conv)?.inputs ?? []).filter(input => this.store.mainInputConsumed(input))
					.map(input => (input.data as MainInput).input_id).filter((id): id is string => typeof id === "string"));
				if (source && source.origin !== "user" && source.origin !== "work_update") {
					const generation = this.generation, run = rt.run;
					const state = await this.requireOmo().command<{ isStreaming?: boolean; pendingMessageCount?: number }>("get_state", { sessionId });
					if (generation !== this.generation || rt.run !== run || rt.sessionId !== sessionId ||
						state.isStreaming !== false || state.pendingMessageCount !== 0) return;
				}
				this.collaboration?.retire(conv, consumedInputs());
				// Bug 1001: the old engine sends this for a whole answer and for a run it ended to move the session. settleMainTurn reads which it was.
				if (this.options.moving?.(sessionId)) this.startHandover(conv);
				const hidden = rt.hidden;
				rt.running = false;
				rt.runEnded?.();
				rt.runEnded = null;
				rt.hidden = false;
				this.storeHidden(conv, false);
				rt.statsTurnId = null;
				rt.statsMessageIndex = 0;
				this.publishActivity(conv);
				this.unwatchConversation(conv);
				this.dialogs.cancelScope(owner.scope, say(HUB_TEXT.turnEnded));
				this.toolMigrationIdle(conv);
				// A keep-alive answers nothing, so its end decides nothing about main's open questions.
				if (this.decisions && !hidden) {
					const settledPath = this.store.getConversation(conv)?.threadId;
					void this.reconcileDecisionMain(conv)
						.then(() => { if (this.store.getConversation(conv)?.threadId === settledPath) this.decisions?.settled(owner.scope, turnEndSeq); })
						.catch((error) => console.error("main decision reconciliation:", error));
				}
				this.settling.set(conv, (this.settling.get(conv) ?? 0) + 1);
				const settled = this.settleMainTurn(conv, sessionId).finally(() => {
					const remaining = (this.settling.get(conv) ?? 1) - 1;
					if (remaining) this.settling.set(conv, remaining);
					else this.settling.delete(conv);
					void this.dispatchCollaboration(conv);
					void this.driveTakeover(conv);
					if (conv === "main") void this.mainTurnEnded(ownerTurn, sessionId)
						.catch((error) => console.error(`update cleanup: ${errorMessage(error)}`));
				});
				return conv === "main" && this.modelPending
					? Promise.all([settled, this.refreshPendingModel()]).then(() => undefined)
					: settled;
			}
			case "extension_ui_request":
				this.handleScopedUiRequest(owner, event);
				return;
			case "session_closed":
			case "session_parked": {
				const moved = event.type === "session_parked" || event.reason === "handoff_parked";
				if (conv === "main") this.providerRetries.clear(conv);
				this.collaboration?.retire(conv);
				this.collaborationIncarnations.delete(conv);
				this.sessionToConv.delete(sessionId);
				this.releaseScopedUiOwner(owner, moved);
				if (moved) this.startHandover(conv);
				else this.endHandover(rt);
				rt.sessionId = null;
				this.endAnswerWaits(conv);
				rt.modelOrigin = { source: "unknown", dedicated: null };
				rt.durableId = null;
				rt.statsTurnId = null;
				rt.statsMessageIndex = 0;
				rt.running = false;
				rt.hidden = rt.warmHold = false;
				this.storeHidden(conv, false);
				this.publishActivity(conv);
				rt.run++;
				rt.wake?.release?.();
				rt.wake = null;
				rt.notified.clear();
				this.endSummary(conv); // Nobody summarizes a session that is gone, so a refused message goes to the next one now.
				this.watchHandover(conv);
				return;
			}
			default:
				return;
		}
	}

	private observeMainProviderRetry(sessionId: string, retry: ProviderRetry | null): void {
		if (retry && this.mainProviderRetryStopped) {
			this.mainProviderRetryStopped = false;
			this.providerRetries.cancel("main", retry.runId);
			return;
		}
		const generation = this.generation;
		const current = () => this.omoStatus === "ready" && this.generation === generation && this.rt("main").sessionId === sessionId;
		this.providerRetries.observe("main", retry, async (failed) => {
			const blocked = () => !current() || !this.providerRetries.current("main", failed) ||
				this.maintenanceId !== null || this.rt("main").running || this.rt("main").rotating ||
				this.rt("main").admitting > 0 || this.rt("main").promptAdmissions.size > 0 || this.rt("main").wake !== null ||
				this.store.pendingMainUsers("main").length > 0 ||
				this.openQuestionCards("main", this.conversationScope("main")).size > 0 ||
				this.dialogs.listScope(this.conversationScope("main")).length > 0 ||
				// Bug 812: main's git security card belongs to no running call, so it does not hold the retry.
				this.ownedOpenDecisions("main").some(decision => decision.scope === this.conversationScope("main") && !heldGuard(decision));
			if (blocked()) return;
			const rpc = this.requireOmo();
			const state = await rpc.command<unknown>("get_state", { sessionId });
			if (!current() || !this.providerRetries.current("main", failed)) return;
			const live = idleProviderRetry(state);
			if (live && sameProviderRetry(live, failed)) {
				if (!blocked() && this.providerRetries.claimDispatch("main", failed)) {
					await rpc.command("extension_request", { sessionId, name: PROVIDER_RETRY_RPC, data: failed });
				}
				return;
			}
			if (live) return this.observeMainProviderRetry(sessionId, live);
			// Clear only when the idle durable failure itself is gone, not during transient compaction/streaming.
			if (typeof state === "object" && state !== null && "isStreaming" in state && state.isStreaming === false) {
				const durable = providerRetry("lifecycle" in state ? state.lifecycle : undefined);
				if (!durable || !sameProviderRetry(durable, failed)) this.providerRetries.clear("main");
			}
		});
	}

	stopProviderRetries(): void { this.providerRetries.disconnect(); }

	/** Bug 419: close the git guard cards a pass of their session settled, and end any dialog of them still open. */
	guardCardsCleared(owner: DecisionOwner, value: unknown): void {
		for (const decision of this.decisions?.guardCardsCleared(owner, value) ?? []) {
			this.dialogs.cancel(scopedActionId(decision.scope, decision.sourceRequestId), say(GIT_GUARD_CLEARED));
		}
	}

	handleScopedNativeEvidence(owner: ScopedUiOwner, event: OmoEvent): boolean {
		if (event.type === "extension_event" && event.name === "zgw.git_guard_cleared") {
			if (event.sessionId === owner.sessionId && this.isCurrentScopedUiOwner(owner)) this.guardCardsCleared(owner, event.data);
			return true;
		}
		if (event.type !== "extension_event" ||
			(event.name !== "zgw.native_permission_asked" && event.name !== "zgw.native_permission_replied")) return false;
		if (event.sessionId === owner.sessionId && this.isCurrentScopedUiOwner(owner)) {
			this.decisions?.nativePermissionEvidence(owner,
				event.name === "zgw.native_permission_asked" ? "asked" : "replied", event.data);
		}
		return true;
	}

	handleScopedUiRequest(owner: ScopedUiOwner, event: OmoEvent): void {
		if (event.sessionId !== owner.sessionId) return;
		if (!this.isCurrentScopedUiOwner(owner)) return;
		if (event.name === MAIN_WAITS_WANTED) {
			this.resendMainWaits(owner.scope);
			return;
		}
		const method = event.method as string;
		const requestId = String(event.id);
		if (method === "notify") {
			this.emit(owner.conv, "notice", { message: event.message, level: event.notifyType ?? "info" });
			return;
		}
		if (method === "question") {
			if (owner.scope === this.conversationScope(owner.conv)) this.unwatchConversation(owner.conv);
			this.openQuestion(owner, event as unknown as ScopedQuestionFrame);
			return;
		}
		if (!DIALOG_METHODS.has(method as DialogMethod)) return;
		if (owner.scope === this.conversationScope(owner.conv)) this.unwatchConversation(owner.conv);
		const { title: rawTitle, allow, guard } = takeGuardAllow(typeof event.title === "string" ? event.title : "");
		const permission = method === "select" && (event.nativePermission === undefined
			? rawTitle.startsWith(PERMISSION_PREFIX) : event.nativePermission !== null);
		const guardCard = method === "select" && guard && !permission;
		const { title: cardTitle, held } = takeHeldCard(rawTitle);
		const [firstLine, ...rest] = cardTitle.split("\n");
		const detailParts = [rest.join("\n").trim(), typeof event.message === "string" ? event.message : "", typeof event.prefill === "string" ? event.prefill : ""];
		const options = Array.isArray(event.options) ? (event.options as unknown[]).map(String) : [];
		const actionId = scopedActionId(owner.scope, requestId);
		if (guardCard && held && this.decisions && owner.scope === this.conversationScope(owner.conv)) {
			// Improvement 822: the gateway keeps main's card, so the engine's wait ends as main's own questions do (releaseMainWait).
			const kept = this.decisions.holdGuardCard(owner, { actionId, sourceRequestId: requestId, payload: { title: firstLine ?? "", detail: detailParts.filter(Boolean).join("\n\n"), options,
				...(typeof event.toolCallId === "string" ? { toolCallId: event.toolCallId } : {}), gitGuard: true, guard: { ...held, allow } } },
			(decision) => this.emit(owner.conv, "action.request", releasedCard(decision)));
			if (kept) this.omo?.send({ type: "extension_ui_response", id: requestId, sessionId: owner.sessionId, cancelled: true });
			return;
		}
		if (this.dialogs.getExact(actionId) || this.questions.has(actionId)) return;
		// Bug 848: the asker's timeout ends the wait. A request sent again (lost link, restart) still names its first timeout
		// while the engine's clock runs on, so it keeps the deadline of its first card.
		let deadlineAt: number | undefined;
		if (typeof event.timeout === "number" && event.timeout > 0) {
			const first = this.store.getDecisionBySource({ scope: owner.scope, sourceSessionPath: owner.sessionPath, sourceRequestId: requestId });
			deadlineAt = first?.deadlineAt ?? Date.now() + event.timeout;
		}
		const request = this.dialogs.open(
			{
				actionId,
				scope: owner.scope,
				conv: owner.conv,
				targetSessionPath: owner.sessionPath,
				sourceRequestId: requestId,
				legacyActionIds: [requestId],
				method: method as DialogMethod,
				permission,
				title: permission ? say(HUB_TEXT.permissionTitle, { tool: firstLine?.slice(PERMISSION_PREFIX.length).trim() ?? "" }) : (firstLine ?? ""),
				detail: detailParts.filter(Boolean).join("\n\n"),
				options,
			},
			// A git security card's "allow and proceed" belongs to this card only; the gate accepts only its own options.
			(resolution) => this.onDialogResolved(owner, requestId, resolution, method === "select" ? allow : null),
			deadlineAt,
		);
		const decision = this.decisions?.observe(owner, {
			actionId: request.actionId, sourceRequestId: requestId, method: request.method,
			permission: request.permission,
			...(typeof event.required === "boolean" ? { required: event.required } : {}),
			payload: { title: request.title, detail: request.detail, options: request.options,
				...(event.nativePermission ? { nativePermission: event.nativePermission } : {}),
				...(typeof event.toolCallId === "string" ? { toolCallId: event.toolCallId } : {}),
				...(guardCard ? { gitGuard: true } : {}) },
			deadlineAt: request.deadlineAt,
		});
		if (decision) this.linkCollaborationQuestion(owner.conv, decision.id);
		this.emit(owner.conv, "action.request", decision ? { ...request, decisionId: decision.id } : request);
		if (decision) this.decisions?.resendGuardAnswer(decision.id);
	}

	/**
	 * Bug 426: a person's answer goes to the engine as a command naming the request it answers (`uiRequestId`) and the
	 * card's submission (`answerId`). The engine's reply comes after the extension's dialog took the answer; that reply is
	 * the dialog's receipt, for every extension. A timeout or cancel needs no receipt.
	 */
	private onDialogResolved(owner: ScopedUiOwner, sourceRequestId: string, resolution: DialogResolution, allow: GuardAllow | null = null): void {
		const current = this.currentScopedUiOwner(owner.scope, owner.sessionPath);
		const omo = this.omo;
		this.decisions?.dialogEnded(owner, sourceRequestId, resolution.by, current !== null && omo !== null);
		if (allow !== null && resolution.by === "user" && resolution.answer.kind === "value" && resolution.answer.value === allow.option) {
			this.keepAllowed(owner.conv, allow.values, resolution.actionId);
		}
		if (current && omo) {
			const a = resolution.answer;
			const answer = a.kind === "value" ? { value: a.value } : a.kind === "confirm" ? { confirmed: a.confirmed } : { cancelled: true };
			if (resolution.by !== "user") {
				omo.send({ type: "extension_ui_response", id: sourceRequestId, sessionId: current.sessionId, ...answer });
			} else {
				const submissionId = this.store.getDecisionBySource({ scope: owner.scope, sourceSessionPath: owner.sessionPath, sourceRequestId })?.submissionId ?? null;
				void omo.command("extension_ui_response", { uiRequestId: sourceRequestId, sessionId: current.sessionId, ...answer,
					...(submissionId === null ? {} : { answerId: submissionId }) })
					.then(() => {
						if (submissionId !== null) this.decisions?.dialogAnswersReceived(current, [{ uiRequestId: sourceRequestId, answerId: submissionId }]);
					}, (error) => {
						console.error(`dialog answer ${sourceRequestId}: ${errorMessage(error)}`);
						// Any other error (a lost link) proves nothing: the next open reads the engine's receipts and waiting dialogs.
						if (submissionId !== null && error instanceof OmoCommandError) this.decisions?.dialogAnswerRefused(owner, sourceRequestId, submissionId);
					});
			}
		}
		this.emit(owner.conv, "action.resolved", resolution);
	}

	/**
	 * A question asked inside a collaboration execution holds that request (and its descendants) in waiting_owner until
	 * the owner's real answer; independent requests keep running. A refused link is reported, never treated as an answer.
	 */
	private linkCollaborationQuestion(conv: string, decisionId: string): void {
		try {
			if (this.store.linkCurrentAgentDecision(conv, decisionId)) this.emit(conv, "agent.collaboration.waiting_owner", { decisionId });
		} catch (error) {
			if (!(error instanceof CollaborationStoreError)) throw error;
			this.emit(conv, "agent.collaboration.blocked", { code: error.code, decisionId });
		}
	}

	/** Shows an ask_user_question card once; a replay of a card already in the conversation history only re-arms it. */
	private openQuestion(owner: ScopedUiOwner, frame: ScopedQuestionFrame): void {
		const actionId = scopedActionId(owner.scope, frame.id);
		if (this.questions.has(actionId) || this.dialogs.getExact(actionId)) return;
		if (owner.scope === `conv:${owner.conv}` && this.decisions && !this.store.getDecisionBySource({ scope: owner.scope, sourceSessionPath: owner.sessionPath, sourceRequestId: frame.id })) {
			const verdict = judgeMainQuestion(openWorkQuestions(this.store.openDecisions(), owner.conv), owner.conv, frame.questions, this.acknowledgedMainQuestions);
			if (verdict.kind !== "post") {
				this.omo?.send({ type: "extension_ui_response", id: frame.id, sessionId: owner.sessionId, answers: {}, comment: verdict.comment });
				return;
			}
		}
		const now = Date.now();
		const card: QuestionCard = {
			actionId,
			scope: owner.scope,
			conv: owner.conv,
			targetSessionPath: owner.sessionPath,
			sourceRequestId: frame.id,
			legacyActionId: frame.id,
			method: "question",
			permission: false,
			title: frame.questions.map((q) => q.header || q.question).join(" · "),
			detail: "",
			options: [],
			questions: frame.questions,
			createdAt: frame.askedAtMs ?? now,
			deadlineAt: frame.deadlineAtMs ?? null,
		};
		this.questions.set(actionId, card);
		const decision = this.decisions?.observe(owner, {
			actionId, sourceRequestId: frame.id, method: "question", permission: false,
			payload: { title: card.title, detail: card.detail, options: [], questions: frame.questions,
				...(frame.toolCallId ? { toolCallId: frame.toolCallId } : {}),
				...(frame.waitForAnswer === false ? { waitForAnswer: false } : {}) },
			deadlineAt: frame.deadlineAtMs ?? null,
		});
		if (decision) this.linkCollaborationQuestion(owner.conv, decision.id);
		const open = this.openQuestionCards(owner.conv, owner.scope);
		if (open.has(frame.id)) this.legacyQuestionHistoryAliases.set(actionId, frame.id);
		if (!open.has(actionId) && !open.has(frame.id)) {
			this.emit(owner.conv, "action.request", decision ? { ...card, decisionId: decision.id } : card);
		}
		if (decision && this.decisions?.releaseMainWait(decision.id)) {
			this.questions.delete(actionId);
			this.legacyQuestionHistoryAliases.delete(actionId);
			this.releasedQuestions.add(actionId);
			this.omo?.send({ type: "extension_ui_response", id: frame.id, sessionId: owner.sessionId, answers: {}, comment: MAIN_QUESTION_RELEASED });
		}
	}

	/**
	 * Bug 236: a newer instruction was queued behind this work's turn. Each required question the turn waits on ends its
	 * native wait (the queued instruction then runs at the tool boundary) and stays open in the inbox.
	 */
	releaseScopedQuestions(owner: ScopedUiOwner): void {
		if (!this.isCurrentScopedUiOwner(owner)) return;
		for (const [actionId, card] of [...this.questions]) {
			if (card.scope !== owner.scope || card.targetSessionPath !== owner.sessionPath) continue;
			const decision = this.store.getDecisionBySource({ scope: owner.scope, sourceSessionPath: owner.sessionPath, sourceRequestId: card.sourceRequestId });
			if (!decision || !this.decisions?.releaseWorkWait(decision.id)) continue;
			this.questions.delete(actionId);
			this.legacyQuestionHistoryAliases.delete(actionId);
			this.releasedQuestions.add(actionId);
			this.omo?.send({ type: "extension_ui_response", id: card.sourceRequestId, sessionId: owner.sessionId, answers: {}, comment: WORK_QUESTION_RELEASED });
		}
	}

	private answerQuestion(card: QuestionCard, data: ActionAnswerData): boolean {
		const owner = this.currentScopedUiOwner(card.scope, card.targetSessionPath);
		if (!owner || !this.omo) return false;
		const base = { type: "extension_ui_response", id: card.sourceRequestId, sessionId: owner.sessionId };
		if (data.cancel) this.omo.send({ ...base, cancelled: true });
		else if (data.answers) this.omo.send({ ...base, answers: data.answers, comment: data.comment ?? "" });
		else return false;
		return true;
	}

	handleScopedQuestionResolution(owner: ScopedUiOwner, event: OmoEvent): void {
		const current = this.currentScopedUiOwner(owner.scope, owner.sessionPath);
		if (!current || current.sessionId !== owner.sessionId || event.sessionId !== owner.sessionId) return;
		const actionId = scopedActionId(owner.scope, String(event.id));
		if (this.releasedQuestions.delete(actionId)) return;
		this.decisions?.questionResolved(owner, event);
		const card = this.questions.get(actionId);
		if (!card) return;
		this.questions.delete(actionId);
		const historyActionId = this.legacyQuestionHistoryAliases.get(actionId) ?? actionId;
		this.legacyQuestionHistoryAliases.delete(actionId);
		const outcome = String(event.outcome);
		this.emit(card.conv, "action.resolved", {
			actionId: historyActionId,
			answer: { kind: "question", outcome, answers: event.answers ?? {}, comment: event.comment ?? "" },
			by: QUESTION_OUTCOME_BY[outcome] ?? "user",
		});
	}

	/** After (re)attaching: re-arm the questions omo still waits on, and close history cards omo no longer has. */
	syncScopedQuestions(owner: ScopedUiOwner, pending: readonly ScopedQuestionFrame[]): void {
		if (!this.isCurrentScopedUiOwner(owner)) return;
		for (const frame of pending) this.openQuestion(owner, frame);
		this.decisions?.syncQuestions(owner, new Set(pending.map((frame) => frame.id)));
		const live = new Set(pending.flatMap((frame) => [frame.id, scopedActionId(owner.scope, frame.id)]));
		for (const [id, card] of [...this.questions]) {
			if (card.scope !== owner.scope || live.has(id)) continue;
			this.questions.delete(id);
			const historyActionId = this.legacyQuestionHistoryAliases.get(id) ?? id;
			this.legacyQuestionHistoryAliases.delete(id);
			this.emit(owner.conv, "action.resolved", { actionId: historyActionId, answer: { kind: "cancel", reason: say(HUB_TEXT.endedWhileOff) }, by: "cancelled" });
		}
		for (const id of this.openQuestionCards(owner.conv, owner.scope)) {
			if (live.has(id)) continue;
			if (this.store.getDecisionByAlias(owner.scope, id)?.sourceRequestId.startsWith("legacy:")) continue;
			this.emit(owner.conv, "action.resolved", { actionId: id, answer: { kind: "cancel", reason: say(HUB_TEXT.endedWhileOff) }, by: "cancelled" });
		}
	}

	/** Bug 453: the requests of `pending` (the engine's waiting questions and dialogs) that have no open card in the gateway. */
	uncardedRequests(owner: ScopedUiOwner, pending: readonly OmoEvent[]): string[] {
		const bound = this.isCurrentScopedUiOwner(owner);
		return pending.flatMap((frame) => {
			if (typeof frame.id !== "string") return [];
			const actionId = scopedActionId(owner.scope, frame.id);
			const carded = bound && (this.dialogs.getExact(actionId) !== null || this.questions.has(actionId) || this.releasedQuestions.has(actionId));
			return carded ? [] : [frame.id];
		});
	}

	/** Bug 453: interrupting a work ends its open dialogs in the engine and in the inbox, as stopping main does for main's. */
	cancelScopedDialogs(owner: ScopedUiOwner): void {
		if (!this.isCurrentScopedUiOwner(owner)) return;
		this.dialogs.cancelScope(owner.scope, say(HUB_TEXT.userStopped));
	}

	/** ids of question cards in the conversation history that have no action.resolved yet. */
	private openQuestionCards(conv: string, scope: string): Set<string> {
		const open = new Set<string>();
		for (const e of this.store.recentEvents(conv)) {
			const data = e.data as { actionId?: string; method?: string; scope?: string };
			if (!data.actionId) continue;
			if (e.type === "action.request" && data.method === "question" && (data.scope ?? this.conversationScope(conv)) === scope) open.add(data.actionId);
			else if (e.type === "action.resolved") open.delete(data.actionId);
		}
		return open;
	}

	private resolvePendingAction(actionId: string): { question: QuestionCard | null; dialog: DialogRequest | null } | null {
		const exactQuestion = this.questions.get(actionId) ?? null;
		const exactDialog = this.dialogs.getExact(actionId);
		if (exactQuestion || exactDialog) {
			return exactQuestion && exactDialog ? null : { question: exactQuestion, dialog: exactDialog };
		}
		const questions = [...this.questions.values()].filter((card) => card.legacyActionId === actionId);
		const dialogs = this.dialogs.findLegacy(actionId);
		if (questions.length + dialogs.length !== 1) return null;
		return { question: questions[0] ?? null, dialog: dialogs[0] ?? null };
	}

	/**
	 * Trusted attachment boundary. WorkRouter must call this only after the current open_session/reattach
	 * command has acknowledged this exact session ID and persistent session path. UI events and pending
	 * question synchronization never create authority themselves.
	 */
	bindScopedUiOwner(owner: ScopedUiOwner): boolean {
		if (this.omoStatus !== "ready" || !this.omo) return false;
		const previous = this.uiOwners.get(owner.scope);
		const sessionScope = this.uiSessionScopes.get(owner.sessionId);
		if (sessionScope && sessionScope !== owner.scope) return false;
		if (previous && previous.sessionId !== owner.sessionId && this.uiSessionScopes.get(previous.sessionId) === owner.scope) {
			this.uiSessionScopes.delete(previous.sessionId);
		}
		this.uiOwners.set(owner.scope, owner);
		this.uiSessionScopes.set(owner.sessionId, owner.scope);
		// Bug 1024: a session attached again may have heard another number, or none.
		if (this.decisions && owner.scope.startsWith("work:")) {
			this.mainWaits.delete(owner.scope);
			this.setMainWaits(owner.scope, this.decisions.waitingQuestions(owner.scope));
		}
		return true;
	}

	private isCurrentScopedUiOwner(owner: ScopedUiOwner): boolean {
		const current = this.uiOwners.get(owner.scope);
		return this.omoStatus === "ready" && current?.sessionId === owner.sessionId && current.sessionPath === owner.sessionPath && current.conv === owner.conv;
	}

	/** `moved`: the session goes on in another engine (bug 704). */
	releaseScopedUiOwner(owner: ScopedUiOwner, moved = false): void {
		const current = this.uiOwners.get(owner.scope);
		if (!current || current.sessionId !== owner.sessionId || current.sessionPath !== owner.sessionPath) return;
		// Bug 1024: a session that leaves hears no more, also not that its questions lost their wait. The next one starts with the number of then.
		this.mainWaits.delete(owner.scope);
		for (const decision of this.decisions?.release(owner, moved) ?? []) {
			this.dialogs.cancel(scopedActionId(decision.scope, decision.sourceRequestId), say(PERMISSION_WITHDRAWN));
		}
		this.uiOwners.delete(owner.scope);
		if (this.uiSessionScopes.get(owner.sessionId) === owner.scope) this.uiSessionScopes.delete(owner.sessionId);
	}

	private currentScopedUiOwner(scope: string, sessionPath: string): ScopedUiOwner | null {
		if (this.omoStatus !== "ready") return null;
		const owner = this.uiOwners.get(scope);
		return owner?.sessionPath === sessionPath ? owner : null;
	}

	private conversationScope(conv: string): string {
		return `conv:${conv}`;
	}

	private ownerForConversation(conv: string, sessionId: string): ScopedUiOwner | null {
		const info = this.store.getConversation(conv);
		const sessionPath = info ? this.sessionFile(info) : null;
		if (sessionPath === null) return null;
		return { conv, scope: this.conversationScope(conv), sessionId, sessionPath };
	}

	private async recoverConversation(conv: ConversationInfo): Promise<void> {
		const generation = this.generation;
		const turn = this.store.mainTurn(conv.id);
		if (!turn) return;
		const rt = this.rt(conv.id), moved = rt.handedOver !== null;
		const { sessionId, streaming } = await this.ensureSession(conv);
		// The open itself noted the run of a moved turn, and that run may have ended since.
		if (streaming && !moved) {
			rt.running = true;
			this.publishActivity(conv.id);
			// Only the connection was gone, so a Stop pressed meanwhile did not reach the run.
			if (this.turnStopped(conv.id)) await this.stopSession(conv.id, sessionId, "owner");
		}
		if (!rt.running) this.watchHandover(conv.id);
		const ledger = await this.currentLedger(conv.id, sessionId, generation);
		if (generation !== this.generation || this.omoStatus !== "ready" || rt.sessionId !== sessionId) return;
		if (!ledger) throw new Error("session_history_unavailable");
		if (conv.id === "main" && !streaming) {
			const state = await this.requireOmo().command<unknown>("get_state", { sessionId });
			if (generation !== this.generation || rt.sessionId !== sessionId) return;
			const retry = idleProviderRetry(state);
			if (retry) {
				// This was a settled provider failure, not a turn interrupted by the disconnect.
				this.observeMainProviderRetry(sessionId, retry);
				await this.settleMainTurn(conv.id, sessionId);
				return;
			}
		}
		const currentTurn = this.store.mainTurn(conv.id);
		if (!currentTurn || currentTurn.seq !== turn.seq) return;
		switch (turn.source.origin) {
			case "agent_collaboration": case "agent_tool_permission": case "collaboration_artifact_read": case "collaboration_stage":
				// Reconcile exact evidence only. Recovery never creates a replacement peer input.
				for (const input of turn.inputs) {
					const data: MainInput = JSON.parse(JSON.stringify(input.data));
					const entry = this.ledgerInputEntry(ledger, data);
					if (!entry) continue;
					const consumed = this.store.consumeMainInput(input, { entry, durableId: ledger.durableId });
					if (consumed) this.publishStored(consumed);
				}
				// A native run that finished while no gateway was attached sends no later agent_end; settle it on the same evidence.
				if (!streaming) await this.settleMainTurn(conv.id, sessionId);
				return;
			case "user": case "work_update": break;
			default: return collaborationNever(turn.source);
		}
		const workInputs = turn.inputs.filter((input) => (input.data as MainInput).origin === "work_update");
		for (const input of workInputs) {
			const data = input.data as MainInput;
			if (data.origin !== "work_update") continue;
			for (const id of data.input_ref.update_ids) rt.notified.add(id);
			if (this.store.ledgerWorkUpdate(ledger.sessionPath, data.input_ref.notification_id)) this.store.consumeMainInput(input);
		}
		const lastWorkInput = workInputs.at(-1);
		if (lastWorkInput) rt.wake ??= { input: lastWorkInput };
		// A newly accepted user steer owns the live turn now. Recovery must not close or replay it.
		if (currentTurn.inputs.at(-1)?.seq !== turn.inputs.at(-1)?.seq) return;
		const userInputs = turn.inputs.filter((input) => (input.data as MainInput).origin === "user");
		if (userInputs.length > 0) {
			let anchor: LedgerEntry | null = null;
			for (const input of userInputs) {
				const data = input.data as MainInput;
				if (data.origin !== "user" || data.session_path !== ledger.sessionPath) continue;
				const entry = this.ledgerInputEntry(ledger, data);
				if (!entry) continue;
				if (!anchor || entry.ord > anchor.ord) anchor = entry;
				const consumed = this.store.consumeMainInput(input);
				if (consumed) this.publishStored(consumed);
			}
			const afterInput = anchor ? this.ledgerAfter(ledger, anchor) : null;
			const recovered = this.emitMissedAnswers(conv.id, assistantTexts(afterInput ?? []));
			// The end of a run that goes on looks at the inputs, and a closed turn has none left.
			if (!rt.running && afterInput && await this.continueCutTurn(conv.id, sessionId, generation, afterInput, recovered)) return;
			await this.reconcileMainUsers(conv.id, sessionId, generation);
			return;
		}
		// Without the exact report-input boundary, old assistant/user history belongs to an older turn.
		const currentEntries = turn.source.origin === "work_update"
			? this.reportTurnEntries(ledger, workInputs)
			: this.legacyTurnEntries(conv.id, ledger);
		const recovered = this.emitMissedAnswers(conv.id, assistantTexts(currentEntries));
		if (!this.hasUnfinishedTurn(conv.id)) return;
		if (rt.running) {
			this.emit(conv.id, "notice", { kind: "reattached", level: "info", message: say(HUB_TEXT.reattached, { recovered: recoveredNote(recovered) }) });
			return;
		}
		if (turn.source.origin === "work_update") {
			if (currentEntries.length > 0) {
				if (await this.continueCutTurn(conv.id, sessionId, generation, currentEntries, recovered, true)) return;
				// Below, main gets a report it has not published once more. That is told and counted as going on.
				if (turn.reportEventSeq === null && !turnFinished(currentEntries) && !turnFailed(currentEntries) &&
					!this.announceContinue(conv.id, recovered)) return this.closeRecoveredTurn(conv.id, "interrupted");
			}
			this.completeTurn(conv.id, turn.reportEventSeq === null ? "interrupted" : "completed");
			rt.wake?.release?.();
			rt.wake = null;
			rt.notified.clear();
			// Recovery may repeat a notification, but never the user's old delegation.
			// Only publishWorkUpdates, not this receipt or idle state, completes reporting.
			return;
		}
		const userMessageSeq = turn.source.input_ref.message_seq;
		const userInput = [...turn.inputs].reverse().find((input) => {
			const data = input.data as MainInput;
			return data.origin === "user" && data.input_ref.message_seq === userMessageSeq;
		});
		if (userInput && this.store.mainUserDispatched(conv.id, turn.source.input_ref.message_seq)
			&& !this.workInputAcknowledged(userInput)) {
			this.emit(conv.id, "notice", {
				kind: "user-input-receipt-unknown", level: "warning",
				message_seq: turn.source.input_ref.message_seq,
				message: say(HUB_TEXT.sendReceiptUnknown),
			});
			return;
		}
		if (turnFinished(currentEntries)) {
			this.emit(conv.id, "notice", { kind: "recovered", level: "info", message: say(HUB_TEXT.recovered, { recovered: recoveredNote(recovered) }) });
			this.completeTurn(conv.id, "completed");
			rt.wake?.release?.();
			rt.wake = null;
			return;
		}
		if (!this.announceContinue(conv.id, recovered)) {
			this.completeTurn(conv.id, "interrupted");
			rt.wake?.release?.();
			rt.wake = null;
			return;
		}
		const promptReached = (userInput !== undefined && this.workInputAcknowledged(userInput))
			|| currentEntries.some((e) => e.type === "message" && e.role === "user");
		const lastUser = this.store.getEvent(turn.source.input_ref.message_seq)?.data as { text?: string; images?: string[]; mode?: SendMode } | undefined;
		// Bug 357: re-sending the accepted text is a replay of that original; the continue notice is not one. A mode message keeps its directive.
		const replayed = promptReached || !lastUser?.text ? null : lastUser.text;
		const message = replayed === null ? CONTINUE_PROMPT : sendModePrompt(replayed, lastUser?.mode);
		await this.prompt(conv.id, message, { images: promptReached ? [] : lastUser?.images ?? [], messageSeq: turn.source.input_ref.message_seq,
			...(replayed !== null ? { originalText: replayed } : {}) });
	}

	/**
	 * Bug 988: the engine or its bridge ended in the middle of main's answer. The owner is told, and main goes on from its session file.
	 * What the engine took is never sent again and the gateway runs no tool again (b8788de40); the engine's own note, or CONTINUE_PROMPT
	 * where the engine marked nothing, tells the model to look first at what is already done. The owner's Stop, a newer message and a new
	 * session win over it. `report`: the turn answers a work report, which recovery itself gives main again where the engine marked
	 * nothing; a marked session takes no report before it goes on. Answers false when the turn is left to the caller.
	 */
	private async continueCutTurn(convId: string, sessionId: string, generation: number, after: readonly LedgerEntry[], recovered: number,
		report = false): Promise<boolean> {
		const rt = this.rt(convId);
		const state = await this.requireOmo().command<{ isStreaming?: boolean; holds?: { key?: string }[]; pause?: { pauseSeq?: number };
			pendingQuestions?: { waitForAnswer?: boolean }[] }>("get_state", { sessionId });
		if (rt.rotating) throw new Error("session_rotating"); // recover() comes back after the new session.
		// The next engine, a run or a newer message of the owner's has this turn now.
		if (generation !== this.generation || rt.sessionId !== sessionId || rt.running || state.isStreaming === true ||
			(rt.handedOver === null && this.store.pendingMainUsers(convId).length > 0)) return true;
		// The engine asks a required question again by itself, and its answer lets this turn go on (bug 32), a work report's too.
		if (state.pendingQuestions?.some((question) => question.waitForAnswer === true)) return true;
		this.keepCutText(convId, after);
		const marked = state.holds?.some((hold) => hold.key === INTERRUPTED_RUN) === true;
		const finished = turnFinished(after) && !(marked && ranOn(after));
		if (!marked && await this.leftToNextEngine(rt, sessionId, finished)) return true;
		const stopped = this.turnStopped(convId);
		if (stopped || finished) {
			if (marked) await this.liftCutMark(sessionId);
			if (stopped) this.emit(convId, "notice", { message: say(HUB_TEXT.stopped), level: "info" });
			else if (report) return false;
			this.closeRecoveredTurn(convId, stopped ? "interrupted" : "completed");
			return true;
		}
		if (!marked && report) return false;
		const failed = !marked && turnFailed(after);
		if (failed) this.emit(convId, "error", this.turnError(say(HUB_TEXT.modelResponseError)));
		if (failed || !this.announceContinue(convId, recovered)) {
			this.closeRecoveredTurn(convId, failed ? "completed" : "interrupted");
			return true;
		}
		if (!marked) {
			await this.asContinuation(rt, this.prompt(convId, CONTINUE_PROMPT, { messageSeq: this.store.lastSeq(convId, "message.user") }));
			return true;
		}
		const answer = await this.asContinuation(rt, this.requireOmo().command<{ resumed?: boolean; reason?: string }>("resume_session", {
			sessionId, mode: "interrupted", unlessStopped: true, expectedSeq: state.pause?.pauseSeq }));
		// `not_paused` and `stale`: a newer input has already let the session go on, and its run ends this turn.
		if (answer.resumed === true || answer.reason === "not_paused" || answer.reason === "stale" ||
			generation !== this.generation || rt.sessionId !== sessionId) return true;
		console.error(`cut answer not resumed (${convId}): ${answer.reason}`);
		this.emit(convId, "notice", { kind: "interrupted", level: "warning", message: say(HUB_TEXT.notContinued) });
		this.closeRecoveredTurn(convId, "interrupted");
		return true;
	}

	/** Nothing of the cut run is left to do; under its mark the engine would hold every work report back until the next message. */
	private async liftCutMark(sessionId: string): Promise<void> {
		await this.requireOmo().command("resume_session", { sessionId, mode: "release", unlessStopped: true });
	}

	/** A run the engine started by itself (main's goal, a keep-alive) has no turn here, but the engine's end cut it all the same. */
	private async recoverOwnRun(conv: ConversationInfo): Promise<void> {
		const rt = this.rt(conv.id), generation = this.generation;
		const { sessionId, streaming } = await this.ensureSession(conv);
		const run = rt.cutRun;
		rt.cutRun = null;
		if (streaming || run === null) return;
		if (run === "hidden") await this.liftCutMark(sessionId);
		else await this.continueCutTurn(conv.id, sessionId, generation, [], 0);
	}

	/** Marks the time in which the engine is asked to go on and its run is not seen yet. */
	private async asContinuation<T>(rt: ConvRuntime, asked: Promise<T>): Promise<T> {
		const mark = rt.continuing = asked.then(() => undefined, () => undefined);
		try { return await asked; }
		finally { if (rt.continuing === mark) rt.continuing = null; }
	}

	/** Main answers because the gateway itself went on with a cut answer; the owner wrote nothing since. */
	private autoContinuing(convId: string): boolean {
		const rt = this.rt(convId);
		if (!rt.running && rt.continuing === null) return false;
		const since = Math.max(this.store.lastSeq(convId, "message.user"), this.store.lastSeq(convId, "turn.completed"));
		return this.store.eventsOf(convId, ["notice"], since).some((event) => (event.data as { kind?: string }).kind === "auto-continue");
	}

	/** The new session the owner asks for wins over an answer only the gateway went on with: that run ends first, as by Stop. */
	private async endContinuation(convId: string): Promise<void> {
		const rt = this.rt(convId);
		const starting = rt.continuing !== null;
		const ended = new Promise<void>((resolve) => { rt.runEnded = resolve; });
		await rt.continuing;
		if (rt.sessionId === null || rt.rotating) return;
		await this.stopSession(convId, rt.sessionId, "run");
		// The engine answers the stop before the run is over, and even before the gateway saw it start. Without an end it is refused as any run.
		if (starting || rt.running) await this.within(ended, performance.now() + CONTINUATION_STOP_MS).catch(() => undefined);
	}

	/** What the model had written when it was cut stays in its place. Only a whole message is stored otherwise, so a reload lost it. */
	private keepCutText(convId: string, after: readonly LedgerEntry[] = []): void {
		const rt = this.rt(convId);
		const { itemId, itemText } = rt;
		rt.itemId = null;
		rt.itemText = "";
		if (itemId === null || !itemText || assistantTexts(after).some((text) => text.startsWith(itemText))) return;
		this.emit(convId, "message.final", { itemId, text: itemText });
	}

	/** Tells the owner that main goes on by itself, or that it stopped after AUTO_CONTINUE_LIMIT tries without a finished answer (false). */
	private announceContinue(convId: string, recovered: number): boolean {
		let tries = 0;
		for (const event of this.store.eventsOf(convId, ["notice", "turn.completed"], this.store.lastSeq(convId, "message.user"))) {
			const data = event.data as { kind?: string; status?: string };
			if (data.kind === "auto-continue") tries++;
			else if (data.status === "completed") tries = 0;
		}
		if (tries >= AUTO_CONTINUE_LIMIT) {
			this.emit(convId, "notice", { kind: "interrupted", level: "warning", message: say(HUB_TEXT.interrupted, { tries }) });
			return false;
		}
		this.emit(convId, "notice", { kind: "auto-continue", level: "warning", message: say(HUB_TEXT.autoContinue, { attempt: tries + 1, limit: AUTO_CONTINUE_LIMIT, recovered: recoveredNote(recovered) }) });
		return true;
	}

	/** Closes a turn that no engine run will end any more. An input the engine never read goes on to the next turn. */
	private closeRecoveredTurn(convId: string, status: "completed" | "interrupted"): void {
		const rt = this.rt(convId);
		if (this.store.mainTurn(convId) === null) return;
		this.startMainTurn(convId);
		const pending = (this.store.mainTurn(convId)?.inputs ?? []).filter((input) => !this.store.mainInputConsumed(input));
		this.completeTurn(convId, status, pending.map((input) => input.seq));
		if (rt.wake && this.store.mainInputConsumed(rt.wake.input)) {
			rt.wake.release?.();
			rt.wake = null;
		}
	}

	/** Bug 1001: from here on the open turn belongs to the update's move; null when no turn is open, which an update only moves. */
	private startHandover(convId: string): Handover | null {
		const turn = this.store.mainTurn(convId);
		if (turn === null) return null;
		// Unlike turnStopped: a message written after the Stop waits for a turn of its own here, and does not take the Stop back.
		const stop = this.store.lastSeq(convId, TURN_STOP);
		const stopped = stop > this.store.lastSeq(convId, "turn.completed") && turn.inputs.every((input) => input.seq < stop);
		return this.rt(convId).handedOver ??= { cells: new Set(), stopped, working: false, failures: 0, timer: undefined };
	}

	/** The messages stay stored and unsent, also over a restart of the gateway. The owner is told once why the oldest one waits. */
	private holdForNextEngine(convId: string): void {
		const waiting = this.store.pendingMainUsers(convId), oldest = waiting[0];
		for (const user of waiting) (this.lineMessages.get(user.seq) ?? this.storedLineMessage(user)).waited = true;
		if (!oldest || (this.rt(convId).running && this.rt(convId).handedOver?.stopped)) return;
		if (this.store.eventsOf(convId, ["notice"], oldest.seq).some(({ data }) => (data as { kind?: string }).kind === MESSAGE_WAITS)) return;
		this.emit(convId, "notice", { kind: MESSAGE_WAITS, level: "info", message: say(HUB_TEXT.messageWaits) });
	}

	/** An update moves the session: the next engine goes on by itself, and watchHandover looks whether it did. */
	private async leftToNextEngine(rt: ConvRuntime, sessionId: string, finished: boolean): Promise<boolean> {
		if (rt.handedOver === null) return false;
		if (!finished) await this.readMovedCells(sessionId, rt.handedOver);
		return !finished || rt.handedOver.cells.size > 0;
	}

	/** The gateway was away when the old engine put the tools in the background, so it asks which of them still run there. */
	private async readMovedCells(sessionId: string, move: Handover): Promise<void> {
		if (!this.options.moving?.(sessionId)) return;
		try {
			const cells = await this.requireOmo().command<{ cellId?: string; state?: string }[]>("extension_request", { sessionId, name: "eval_cells.list" });
			for (const { cellId, state } of cells) if (LIVE_CELL.has(String(state))) move.cells.add(String(cellId));
		} catch (error) {
			console.error(`moved cells not read (${sessionId}): ${errorMessage(error)}`);
		}
	}

	private endHandover(rt: ConvRuntime): void {
		const timer = rt.handedOver?.timer;
		if (timer !== undefined) (this.options.handover?.clearTimeout ?? clearTimeout)(timer);
		rt.handedOver = null;
	}

	/**
	 * The old engine is done with the moved turn and the next one does not run it yet, or a Stop ends it: what comes now waits for that. The next
	 * engine tells main one thing after the other: go on, then how each tool in the background ended. A message that starts a run in between
	 * makes it keep the rest back, so a message also waits until main reads the last of them, or works on with a tool.
	 */
	private waitsForNextEngine(convId: string): boolean {
		const { handedOver, running } = this.rt(convId);
		return handedOver !== null && (!running || handedOver.stopped || (handedOver.cells.size > 0 && !handedOver.working));
	}

	/** Whether the open turn goes on after this end of a run, because an update takes it to the next engine. */
	private async turnGoesOn(convId: string, sessionId: string, generation: number, move: Handover): Promise<boolean> {
		const moving = this.options.moving?.(sessionId) === true;
		// The engine starts nothing by itself after the Stop of a run, so the ends of the tools are not waited for.
		if (move.stopped && !moving) return false;
		if (move.cells.size > 0) return true;
		if (!moving) return false;
		const ledger = await this.currentLedger(convId, sessionId, generation)
			.catch((error: unknown) => console.error(`moved turn not read (${convId}): ${errorMessage(error)}`));
		if (!ledger) return true; // The recovery on the next engine reads it again.
		const last = this.store.ledgerPath(ledger.sessionPath, ledger.leafId, (entry) => entry.type === "message")?.entries ?? [];
		return !turnFinished(last) && !turnFailed(last) && !(move.stopped && turnAborted(last));
	}

	/** The moved turn goes on in this run. A Stop pressed on the way reaches it now, and so do the messages that waited for it. */
	private movedRun(convId: string, sessionId: string): void {
		const move = this.rt(convId).handedOver;
		if (move === null) return;
		if (!move.stopped) return this.restartLine(convId);
		void this.stopSession(convId, sessionId, "owner").catch((error) => console.error(`moved turn not stopped (${convId}): ${errorMessage(error)}`));
	}

	/** Looks later whether the next engine goes on with the moved turn. If it does not, the turn is left to the recovery (continueCutTurn). */
	private watchHandover(convId: string): void {
		const rt = this.rt(convId), move = rt.handedOver, timers = this.options.handover;
		if (move === null) return;
		if (move.timer !== undefined) (timers?.clearTimeout ?? clearTimeout)(move.timer);
		const look = () => {
			move.timer = undefined;
			if (rt.running) return; // Its end looks again, and so does the next connection.
			if (rt.opening !== null || (rt.sessionId !== null && this.options.moving?.(rt.sessionId))) return this.watchHandover(convId);
			if (rt.sessionId !== null) {
				this.endHandover(rt);
				this.publishActivity(convId);
			}
			void this.recover();
		};
		move.timer = timers?.setTimeout ? timers.setTimeout(look, HANDOVER_LOOK_MS) : setTimeout(look, HANDOVER_LOOK_MS);
		move.timer.unref?.();
	}

	/** The moved session could not be opened. It is tried again; after HANDOVER_OPENS times the owner is told, so the turn is not open for good. */
	private moveFailed(convId: string): void {
		const move = this.rt(convId).handedOver;
		if (move === null) return;
		if (++move.failures < HANDOVER_OPENS) return this.watchHandover(convId);
		this.emit(convId, "notice", { kind: "interrupted", level: "warning", message: say(HUB_TEXT.notContinued) });
		this.closeRecoveredTurn(convId, "interrupted");
	}

	/**
	 * For the move the old engine put the running tool in the background, where the turn's abort does not reach it. That engine ends every eval
	 * cell before the session leaves, so this only ends them now. Background commands stay, as with any Stop.
	 */
	private async stopMovedCells(convId: string, sessionId: string): Promise<void> {
		try {
			const { stopped = [] } = await this.requireOmo().command<{ stopped?: { cellId?: string }[] }>("extension_request", { sessionId, name: "eval_cells.stop_all" });
			// The notice of a cell stopped this way starts no run, so the turn does not wait for it.
			for (const { cellId } of stopped) this.rt(convId).handedOver?.cells.delete(String(cellId));
		} catch (error) {
			console.error(`moved cells not stopped (${convId}): ${errorMessage(error)}`);
		}
	}

	/** The owner stopped the open turn and wrote nothing since. */
	private turnStopped(convId: string): boolean {
		const stop = this.store.lastSeq(convId, TURN_STOP);
		return stop > this.store.lastSeq(convId, "turn.completed") && stop > this.store.lastSeq(convId, "message.user");
	}

	private hasUnfinishedTurn(conv: string): boolean {
		return this.store.mainTurn(conv) !== null || this.store.pendingMainUsers(conv).length > 0;
	}

	/** Work 013ff0d3: a mode starts a work through main, so a registered agent's conversation refuses it. */
	private sendModeOf(convId: string, text: string, value: unknown): SendMode | undefined {
		const mode = sendMode(value, text.trim());
		if (mode && this.store.getConversation(convId)?.agentId) throw new SendModeError("send_mode_unavailable");
		return mode;
	}

	private refuseLockedAgent(convId: string): void {
		if (this.options.agentsLocked && this.store.getConversation(convId)?.agentId) throw new Error(AGENTS_LOCKED);
	}

	/**
	 * Improvement 592: a locked agent turn the gateway did not start is the engine's own wake (goal continuation, scheduled prompt,
	 * /loop). Every turn the gateway starts holds a prompt admission until the engine settles it or leaves a dispatched input.
	 */
	private engineStartedLockedAgentTurn(convId: string): boolean {
		return Boolean(this.options.agentsLocked) && Boolean(this.store.getConversation(convId)?.agentId) && this.rt(convId).promptAdmissions.size === 0 &&
			this.store.mainTurn(convId) === null && this.store.pendingMainUsers(convId).length === 0;
	}

	/**
	 * Stops that run only (`background: "stop"`): turns and background work of requests accepted before the lock keep running. The
	 * engine records the user abort as the agent's wake stop, so its later wakes are refused until the owner's own next message.
	 */
	private async stopLockedAgentTurn(convId: string, sessionId: string): Promise<void> {
		try {
			await this.stopSession(convId, sessionId, "run");
			console.error("agent_locked_wake_stopped", JSON.stringify({ conv: convId }));
		} catch (error) {
			console.error("agent_locked_wake_stop_failed", JSON.stringify({ conv: convId, error: errorMessage(error) }));
		}
	}

	private requireVisibleAgent(convId: string): void {
		if (this.deletingAgents.has(convId)) throw new Error("agent_busy");
		const conv = this.store.getConversation(convId);
		if (conv?.agentId && !this.store.listConversations(false).some((visible) => visible.id === convId)) {
			throw new Error("agent_hidden");
		}
	}

	private completeTurn(conv: string, status: "completed" | "interrupted", pendingInputSeqs: number[] = []): void {
		const turn = this.store.mainTurn(conv);
		const source = this.store.mainConsumedSource(conv);
		this.emit(conv, "turn.completed", {
			status,
			...(pendingInputSeqs.length > 0 ? { pending_input_seqs: pendingInputSeqs } : {}),
			...(source?.origin === "work_update" && turn?.reportEventSeq != null ? { report_event_seq: turn.reportEventSeq } : {}),
		});
		const rt = this.rt(conv);
		if (rt.handedOver === null) return;
		this.endHandover(rt);
		this.publishActivity(conv);
		this.restartLine(conv); // For a message that waited for the next engine.
	}

	/**
	 * Brings the ledger up to date with a read that started no earlier than the caller's last observed native event or
	 * connection change; it is not a guarantee about entries native persisted without telling us since that read was
	 * sent (such a gap degrades a consumer to unknown until a later boundary). Concurrent callers share that read; a
	 * caller that arrives while an older read is in flight waits for the next one. Rejects when the read failed or was
	 * discarded because the session it was issued against changed. It never changes input or turn state.
	 */
	private syncLedger(conv: string): Promise<void> {
		const need = this.eventCount;
		const running = this.ledgerReads.get(conv);
		if (running && running.startedAt >= need) return running.promise;
		const queued = this.ledgerNextReads.get(conv);
		if (queued) return queued;
		const start = (): Promise<void> => {
			const read = { promise: this.readLedger(conv), startedAt: this.eventCount };
			this.ledgerReads.set(conv, read);
			void read.promise.catch(() => undefined).finally(() => {
				if (this.ledgerReads.get(conv) === read) this.ledgerReads.delete(conv);
			});
			return read.promise;
		};
		if (!running) return start();
		const next = running.promise.catch(() => undefined).then(() => {
			this.ledgerNextReads.delete(conv);
			return start();
		});
		this.ledgerNextReads.set(conv, next);
		return next;
	}

	private async readLedger(conv: string): Promise<void> {
		const replyRevision = this.options.replies?.revision();
		const rt = this.rt(conv);
		const generation = this.generation;
		const sessionId = rt.sessionId;
		const sessionPath = this.store.getConversation(conv)?.threadId;
		const durableId = rt.durableId ?? "";
		if (!sessionId || !sessionPath) throw new Error("session_history_unavailable");
		// Evidence is kept only for the exact session the read was issued against.
		const current = () => generation === this.generation && this.omoStatus === "ready" && rt.sessionId === sessionId &&
			(rt.durableId ?? "") === durableId && this.store.getConversation(conv)?.threadId === sessionPath;
		const ledger = this.store.getLedger(conv);
		if (ledger?.sessionPath === sessionPath && ledger.durableId === durableId && ledger.lastEntryId !== null) {
			const since = ledger.lastEntryId;
			try {
				const result = await readHistory<SessionEntry>(this.requireOmo(), sessionId, since, current);
				if (result === null) throw new LedgerReadDiscarded();
				logLedgerRead(conv, "since", result);
				if (!current()) throw new LedgerReadDiscarded();
				const entries = ledgerEntries(result.entries);
				// Persist notification identity before advancing the native history cursor.
				if (replyRevision !== undefined) this.options.replies?.observe({ sessionPath, conv, title: this.store.getConversation(conv)?.title ?? "Reply" }, result.entries, replyRevision);
				this.store.appendLedger(conv, { sessionPath, durableId, lastEntryId: since }, entries, result.leafId);
				return;
			} catch (error) {
				if (!entryNotFound(error)) throw error;
				console.error(`omo history cursor lost (${conv}, ${since}); rebuilding from a full read`);
			}
		}
		// Bug 714: both reads walk pages (readHistory), so a history over the engine's one-answer bound still reads, and the
		// gateway serves other requests between pages. A full read is the long one: one at a time across conversations.
		const rebuild = this.ledgerRebuilds.then(async () => {
			if (!current()) throw new LedgerReadDiscarded();
			const rebuildReplyRevision = this.options.replies?.revision();
			const result = await readHistory<SessionEntry>(this.requireOmo(), sessionId, null, current);
			if (result === null) throw new LedgerReadDiscarded();
			logLedgerRead(conv, "full", result);
			if (!current()) throw new LedgerReadDiscarded();
			const entries = ledgerEntries(result.entries);
			if (rebuildReplyRevision !== undefined) this.options.replies?.observe({ sessionPath, conv, title: this.store.getConversation(conv)?.title ?? "Reply" }, result.entries, rebuildReplyRevision);
			this.store.rebuildLedger(conv, sessionPath, durableId, entries, result.leafId);
		});
		this.ledgerRebuilds = rebuild.catch(() => undefined);
		await rebuild;
	}

	/** The current session's ledger after a fresh read; null on timeout or when the read was discarded. */
	private async currentLedger(conv: string, sessionId: string, generation: number, timeoutMs?: number): Promise<LedgerState | null> {
		const read = this.syncLedger(conv);
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			const outcome = await Promise.race([
				read.then(() => "read" as const),
				...(timeoutMs === undefined ? [] : [new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), timeoutMs); })]),
			]);
			if (outcome === "timeout") return null;
		} catch (error) {
			// An older ledger row must never stand in for the read this caller asked for.
			if (error instanceof LedgerReadDiscarded) return null;
			throw error;
		} finally {
			clearTimeout(timer);
		}
		const rt = this.rt(conv);
		const path = this.store.getConversation(conv)?.threadId;
		const ledger = this.store.getLedger(conv);
		if (generation !== this.generation || this.omoStatus !== "ready" || rt.sessionId !== sessionId || !path ||
			ledger?.sessionPath !== path || ledger.durableId !== (rt.durableId ?? "")) return null;
		return ledger;
	}

	private ledgerInputEntry(ledger: LedgerState, data: MainInput): LedgerEntry | null {
		switch (data.origin) {
			case "work_update": return null;
			case "user": case "agent_collaboration": case "agent_tool_permission": case "collaboration_artifact_read": case "collaboration_stage": break;
			default: return collaborationNever(data);
		}
		if (typeof data.input_id !== "string" || data.session_path !== ledger.sessionPath) return null;
		if (data.native_identity) return this.store.ledgerUser(ledger.sessionPath, { clientInputId: data.input_id });
		return typeof data.wire_message === "string" ? this.store.ledgerUser(ledger.sessionPath, { text: data.wire_message }) : null;
	}

	/** Entries after `anchor` on the active path; null when `anchor` is not provably on it. */
	private ledgerAfter(ledger: LedgerState, anchor: LedgerEntry): LedgerEntry[] | null {
		const path = this.store.ledgerPath(ledger.sessionPath, ledger.leafId, (entry) => entry.ord <= anchor.ord);
		if (!path?.anchored || path.entries[0]?.entryId !== anchor.entryId) return null;
		return path.entries.slice(1);
	}

	/** The work report entry this turn delivered and what followed it on the active path. */
	private reportTurnEntries(ledger: LedgerState, workInputs: StoredEvent[]): LedgerEntry[] {
		const reports = workInputs.flatMap((input) => {
			const data = input.data as MainInput;
			const entry = data.origin === "work_update" ? this.store.ledgerWorkUpdate(ledger.sessionPath, data.input_ref.notification_id) : null;
			return entry ? [entry] : [];
		});
		const report = reports.sort((a, b) => a.ord - b.ord)[0];
		if (!report) return [];
		const after = this.ledgerAfter(ledger, report);
		return after ? [report, ...after] : [];
	}

	/**
	 * A turn recorded before the durable input ledger has no exact input entry: every active-path entry written after
	 * this turn's instruction (5s for container/host clock skew), including answers before a mid-turn user message.
	 */
	private legacyTurnEntries(conv: string, ledger: LedgerState): LedgerEntry[] {
		const firstUser = this.store.eventsOf(conv, ["message.user"], this.store.lastSeq(conv, "turn.completed"))[0];
		const since = firstUser ? new Date(Date.parse(firstUser.ts) - 5000).toISOString() : "";
		const path = this.store.ledgerPath(ledger.sessionPath, ledger.leafId, (entry) => (entry.ts ?? "") < since);
		if (!path) throw new Error("session_history_path_unknown");
		return path.entries.filter((entry) => (entry.ts ?? "") >= since);
	}

	/** 세션에는 있지만 이번 턴 기록에 아직 없는 어시스턴트 답을 message.final 로 보냅니다. */
	private emitMissedAnswers(conv: string, texts: readonly string[]): number {
		const shown = new Set(
			this.store
				.eventsOf(conv, ["message.final"], this.store.lastSeq(conv, "turn.completed"))
				.map((e) => (e.data as { text?: string }).text),
		);
		let count = 0;
		for (const text of texts) {
			if (!text || shown.has(text)) continue;
			shown.add(text);
			this.emit(conv, "message.final", { itemId: this.nextId("m"), text, recovered: true });
			count += 1;
		}
		return count;
	}

	private openSession(conv: ConversationInfo) {
		const storedPath = this.sessionFile(conv);
		const sessionPath = storedPath ?? defaultSessionFile(this.options.sessionDir, conv.id, this.options.platform);
		let agent: MergedAgentDefinition | undefined;
		let cwd = this.options.cwd;
		// Agent isolation todo 11: the engine's memory store of a registered agent is its own folder beside its knowledge, never the
		// operator's personal store; the engine binds the agent's memory tools and background work to it and refuses memory without it.
		let memoryRoot: string | null = null;
		let model = this.conversationModel(conv.id) ?? this.savedModel();
		if (conv.agentId) {
			try {
				const files = this.options.agents ?? new AgentFileStore();
				agent = mergeAgentDefinition(files.read(conv.agentId), files.readDefaults());
				cwd = join(files.root, conv.agentId, "knowledge");
				memoryRoot = join(files.root, conv.agentId, "memory");
				const selected = agent.fields.model;
				if (selected !== undefined) {
					if (typeof selected !== "object" || selected === null ||
						!("provider" in selected) || typeof selected.provider !== "string" || !selected.provider.trim() ||
						!("modelId" in selected) || typeof selected.modelId !== "string" || !selected.modelId.trim()) {
						throw new AgentDefinitionError("model", "provider and modelId required");
					}
					model = { provider: selected.provider, modelId: selected.modelId };
				}
			} catch {
				// File/parser errors can contain private paths or definition text. Publish only the stable code.
				this.emit(conv.id, "error", { kind: "agent-definition", message: "agent_definition_invalid" });
				throw new AgentSessionError();
			}
		}
		// ensureSession read the registry just before this open.
		if (conv.agentId && agentModelLaneIn(model, this.registry()) !== null) {
			this.emit(conv.id, "error", { kind: "agent-model", code: "agent_model_lane_unsupported",
				message: `${model?.provider}/${model?.modelId}: ${agentModelLaneMessage()}` });
			throw new AgentModelLaneError();
		}
		const resumed = existsSync(sessionPath);
		// Bug 369: a new session file starts at the conversation's carried level (the level of the session it replaced).
		const carried = !resumed && typeof agent?.fields.thinking !== "string" ? this.store.getSessionMeta(conv.id).thinkingLevel : null;
		const agentMode = conv.agentId ? this.store.toolPermissions.mode(conv.agentId) : null;
		// BC1: a session the Hub governs with policies is created managed: the engine installs a pending-deny authority from
		// context.zgw_tool_binding before the session exists, so nothing runs until a policy of this agent's binding is applied.
		const managed = this.managedAgent(conv);
		if (managed) {
			const protocol = this.requireOmo().protocolInfo as { capabilities?: unknown } | null;
			// Only an engine that reports the boundary can hold a managed session closed; missing or malformed capabilities are not it.
			if (!Array.isArray(protocol?.capabilities) || !protocol.capabilities.includes(AGENT_AUTHORITY_CAPABILITY)) {
				this.emit(conv.id, "error", { kind: "agent-authority", message: "agent_authority_unsupported" });
				throw new Error("agent_authority_unsupported");
			}
		}
		// Todo 16 (F14): a managed agent's new file gets the identity the gateway chose and recorded before the open; the engine applies
		// it only when this open creates the file, so a file that appeared at the path in the meantime keeps its own id and is refused.
		const identity = managed && !resumed ? claimAgentSessionIdentity(this.store, conv.id, sessionPath) : undefined;
		// Bug 631: the engine opens a message-free file as a new session and records its configured default level in that file,
		// so main's own level is read before the open. ensureSession restores it when the open was such a cold empty reopen.
		const fileLevel = conv.id === "main" ? sessionFileThinkingLevel(sessionPath) : null;
		const opened = this.requireOmo().command<{ sessionId: string; attached?: boolean; state?: {
			isStreaming?: boolean; pendingQuestions?: ScopedQuestionFrame[];
			clientInputIdentity?: boolean; atomicQueuedResume?: boolean; responseInterrupt?: boolean;
			autoCompactionEnabled?: boolean; sessionId?: string;
			messageCount?: number; model?: OmoModel | null; pendingModelSwitch?: { provider: string; id: string } | null;
		} }>("open_session", {
			sessionPath,
			// Native ignores creation defaults when the session file already exists.
			...(model ?? {}),
			...(typeof agent?.fields.thinking === "string" ? { thinkingLevel: agent.fields.thinking } : {}),
			...(carried ? { thinkingLevel: carried } : {}),
			cwd,
			permissionPreset: agentSessionPreset(this.options.permissionPreset, agentMode),
			retain_on_disconnect: true,
			...(identity === undefined ? {} : { durableSessionId: identity }),
			kind: "interactive",
			promptSurface: "app",
			context: conv.agentId
				// C6: the session's adapter learns that the agent authority (not a native preset) governs it.
				? { zgw_conv: conv.id, zgw_role: "agent", zgw_agent: conv.agentId, ...(memoryRoot === null ? {} : { zgw_memory_root: memoryRoot }),
					...(agentMode === "managed" ? { zgw_tool_authority: "managed" } : {}),
					...(managed ? { zgw_tool_binding: bindingContext({ role: "agent", agentId: conv.agentId, convId: conv.id }) } : {}) }
				: { zgw_conv: conv.id, zgw_role: "main" },
		});
		return { sessionPath, opened, agent, resumed, managed, fileLevel };
	}

	private watchAsk(conv: string, toolCallId: string, args: unknown): void {
		this.unwatchAsk(toolCallId);
		const timer = setTimeout(() => void this.recoverMissingQuestion(conv, toolCallId, args), this.options.questionGraceMs ?? QUESTION_GRACE_MS);
		this.askWatches.set(toolCallId, { conv, timer });
	}

	private unwatchAsk(toolCallId: string): void {
		const watch = this.askWatches.get(toolCallId);
		if (!watch) return;
		clearTimeout(watch.timer);
		this.askWatches.delete(toolCallId);
	}

	private unwatchConversation(conv: string): void {
		for (const [id, watch] of this.askWatches) if (watch.conv === conv) this.unwatchAsk(id);
	}

	/**
	 * An ask_user_question whose card never arrived: omo may have routed it to another connection.
	 * Re-attaching lists the questions omo still waits on; if ours is not among them, show its text so it is not invisible.
	 */
	private async recoverMissingQuestion(conv: string, toolCallId: string, args: unknown): Promise<void> {
		if (!this.askWatches.delete(toolCallId)) return;
		const info = this.store.getConversation(conv);
		if (info) {
			try {
				const { sessionPath, opened } = this.openSession(info);
				const { sessionId, state } = await opened;
				const pending = state?.pendingQuestions ?? [];
				const owner = { conv, scope: this.conversationScope(conv), sessionId, sessionPath };
				if (!this.bindScopedUiOwner(owner)) return;
				for (const frame of pending) this.openQuestion(owner, frame);
				if (pending.some((f) => f.toolCallId === toolCallId || f.toolCallId === undefined)) return;
			} catch (error) {
				console.error(`question recovery failed (${conv}): ${errorMessage(error)}`);
			}
		}
		this.emit(conv, "notice", { kind: "question-unreachable", level: "warning", message: unreachableQuestionText(args) });
	}

	private async ensureSession(conv: ConversationInfo, duringRotation = false): Promise<OpenResult> {
		// D1-1: an agent's open decides its model lane against the engine registry, so read that first; the checks below then run after the read.
		if (conv.agentId && !this.maintenanceId && !this.rt(conv.id).sessionId && !this.rt(conv.id).opening) await this.readModelRegistry();
		if (this.maintenanceId) throw new MaintenanceError("maintenance_held");
		if (!duringRotation) this.requireVisibleAgent(conv.id);
		if (this.omoStatus !== "ready") throw new Error("omo_not_ready");
		if (this.closeUncertain(conv.id)) throw new Error("session_close_unknown: source retained; verify native closure before retry");
		const rt = this.rt(conv.id);
		if (rt.rotating && !duringRotation) throw new Error("session_rotating");
		if (rt.sessionId) return { sessionId: rt.sessionId, streaming: rt.running };
		if (rt.opening) return rt.opening;
		const generation = this.generation;
		let revision = this.modelRevision;
		const { sessionPath, opened, agent, resumed, managed, fileLevel } = this.openSession(conv);
		const opening = opened
			.then(async (data) => {
				if (generation !== this.generation || this.omoStatus !== "ready") throw new Error("stale_open_session");
				const reported = typeof data.state?.sessionId === "string" ? data.state.sessionId : null;
				// Todo 16 (F1b/F1c/F14): a managed agent's session is bound only with the identity the gateway recorded for the
				// conversation's file; any other file is closed again, bound to nothing and runs nothing.
				const refusal = managed && reported !== null ? admitAgentSessionIdentity(this.store, conv.id, sessionPath, reported) : null;
				if (refusal !== null) {
					rt.identityRefused = sessionPath;
					this.emit(conv.id, "error", { kind: "agent-identity", code: refusal, message: AGENT_SESSION_IDENTITY_MESSAGES[refusal] });
					await this.requireOmo().command("close_session", { sessionId: data.sessionId })
						.catch((error: unknown) => console.error(`agent session identity refusal: close failed (${conv.id}): ${errorMessage(error)}`));
					throw new Error(refusal);
				}
				// An admitted open clears an earlier refusal of this conversation's file (it was restored).
				delete rt.identityRefused;
				// Bug 412: a cold empty main has no message history from which native can restore a model.
				// Restore the saved global choice before publishing the handle or accepting a prompt.
				const state = data.state;
				if (conv.id === "main" && resumed && data.attached !== true && state?.messageCount === 0 &&
					state.isStreaming === false && state.pendingModelSwitch == null) {
					let wanted = this.savedModel();
					if (wanted?.provider === state.model?.provider && wanted?.modelId === state.model?.id) wanted = null;
					while (wanted) {
						try {
							await this.requireOmo().command("extension_request", { sessionId: data.sessionId, name: "zgw.set_model", data: wanted });
						} catch (error) {
							console.error(`model sync after open failed (${conv.id}): ${errorMessage(error)}`);
						}
						if (generation !== this.generation || this.omoStatus !== "ready") throw new Error("stale_open_session");
						// A selection saved while the RPC was in flight takes precedence over its open-time snapshot.
						const latest = this.savedModel();
						if (latest?.provider === wanted.provider && latest.modelId === wanted.modelId) break;
						wanted = latest;
					}
					// Bug 631: the same open applied the engine's configured default level instead of the file's. Restore it after
					// the model, because an unscoped engine's model switch reapplies its remembered level.
					if (fileLevel !== null) {
						try {
							const live = await this.requireOmo().command<{ thinkingLevel?: unknown; thinkingSelection?: unknown }>("get_state", { sessionId: data.sessionId });
							if (requestedThinkingLevel(live) !== fileLevel) {
								await this.requireOmo().command("set_thinking_level", { sessionId: data.sessionId, level: fileLevel });
							}
						} catch (error) {
							console.error(`thinking level sync after open failed (${conv.id}): ${errorMessage(error)}`);
						}
						if (generation !== this.generation || this.omoStatus !== "ready") throw new Error("stale_open_session");
					}
					revision = this.modelRevision;
				}
				rt.sessionId = data.sessionId;
				rt.modelOrigin = { source: "unknown", dedicated: null };
				rt.durableId = reported;
				this.collaborationIncarnations.set(conv.id, crypto.randomUUID());
				rt.clientInputIdentity = data.state?.clientInputIdentity === true;
				rt.originalInputProtection = originalInputProtected(data.state);
				rt.atomicQueuedResume = data.state?.atomicQueuedResume === true;
				rt.responseInterrupt = data.state?.responseInterrupt === true;
				this.sessionToConv.set(data.sessionId, conv.id);
				// Bug 1001: the next engine starts its run of a moved turn before it answers the open. Every later event is newer than this.
				if (rt.handedOver !== null && data.state?.isStreaming === true) rt.running = true;
				// This gateway started, or connected again, in the middle of a move: the old engine still has the session and runs nothing.
				if (data.state?.isStreaming !== true && this.options.moving?.(data.sessionId)) this.startHandover(conv.id);
				if (conv.threadId !== sessionPath) {
					this.store.setThread(conv.id, sessionPath);
					if (!this.store.getSessionMeta(conv.id).startedAt) this.store.setSessionStarted(conv.id, new Date(this.now()).toISOString());
					this.emit(conv.id, "conversation.thread", { threadId: sessionPath });
				}
				const owner = { conv: conv.id, scope: this.conversationScope(conv.id), sessionId: data.sessionId, sessionPath };
				if (!this.bindScopedUiOwner(owner)) throw new Error("omo_owner_not_ready");
				await this.bindDocuments(conv, data.sessionId, sessionPath, rt, generation);
				await this.bindAgentTools(conv, data.sessionId, sessionPath, rt, generation);
				let reopened = false, applyGlobal = false;
				if (agent) {
					const rotated = this.store.lastSeq(conv.id, "session.rotated");
					let warnings: { code: string; message: string }[] = [];
					let appliedSha: string | undefined;
					try {
						const result = await this.requireOmo().command<{ warnings?: { code: string; message: string }[]; appliedSha?: unknown } | null>(
							"extension_request", { sessionId: data.sessionId, name: "zgw.agent_warnings" });
						if (typeof result?.appliedSha === "string") appliedSha = result.appliedSha;
						if (Array.isArray(result?.warnings)) warnings = result.warnings;
						else console.error(`agent startup warnings failed (${conv.id}): invalid warnings response`);
					} catch (error) {
						console.error(`agent startup warnings failed (${conv.id}): ${errorMessage(error)}`);
					}
					// A report belongs to the session that requested it, even if a native handle is reused.
					if (generation !== this.generation || rt.sessionId !== data.sessionId ||
						rotated !== this.store.lastSeq(conv.id, "session.rotated")) throw new Error("stale_open_session");
					const last = this.store.latestEvent(conv.id, "agent.applied", this.store.lastSeq(conv.id, "session.rotated"))?.data;
					const previous = typeof last === "object" && last !== null ? last : undefined;
					let snapshot: Record<string, unknown> | undefined;
					if (data.attached !== true && !resumed) {
						// Only a new file uses creation defaults. Old extensions retain the open-time fallback.
						snapshot = appliedSha === undefined || appliedSha === agent.sha
							? { sha: agent.sha, model: agent.fields.model ?? null, thinking: agent.fields.thinking ?? null }
							: { sha: null, mixed: true };
					} else if (appliedSha !== undefined) {
						if (data.attached === true) {
							// A retained native session never reloads its creation controls.
							if (previous && "sha" in previous && previous.sha !== appliedSha) snapshot = { sha: null, mixed: true };
						} else if (!previous || !("sha" in previous) || previous.sha !== appliedSha) {
							// Cold resume reloads the extension, but keeps the model/thinking in the file.
							let loaded = agent;
							if (loaded.sha !== appliedSha && conv.agentId) {
								try {
									const files = this.options.agents ?? new AgentFileStore();
									loaded = mergeAgentDefinition(files.read(conv.agentId), files.readDefaults());
								} catch {
									// A concurrent invalid save cannot prove which definition the extension loaded.
									console.error(`agent resumed definition unavailable (${conv.id})`);
								}
							}
							snapshot = loaded.sha === appliedSha && previous && "model" in previous && "thinking" in previous &&
								isDeepStrictEqual(previous.model, loaded.fields.model ?? null) && previous.thinking === (loaded.fields.thinking ?? null)
								? { sha: appliedSha, model: loaded.fields.model ?? null, thinking: loaded.fields.thinking ?? null }
								: { sha: null, mixed: true };
						}
					}
					if (snapshot) {
						// Reattachment does not change the live notification policy.
						const notify = data.attached === true
							? previous !== undefined && "notify" in previous && previous.notify === true
							: agent.fields.notify === true;
						this.emit(conv.id, "agent.applied", { ...snapshot, at: new Date(this.now()).toISOString(), notify });
					}
					const applied = snapshot ?? previous;
					const origin = data.attached !== true && !resumed
						? modelOrigin(agent.fields.model ?? null)
						: recordedOrigin(applied, agent.fields.model ?? null);
					const designated = modelOrigin(agent.fields.model ?? null);
					const revertKey = `${FOLLOW_GLOBAL_SETTING}${conv.id}`, reverted = this.store.getSetting(revertKey) !== null;
					// N4: the current designation wins over a reopened file's record; otherwise a saved choice makes it conversation-scoped (N1),
					// and a closed-session "follow global" pick makes it global (F1).
					rt.modelOrigin = designated.source === "dedicated" ? designated
						: this.conversationModel(conv.id) ? { source: "conversation", dedicated: null }
						: reverted ? { source: "global", dedicated: null } : origin;
					reopened = resumed || data.attached === true;
					// F1: the pick is used once; only a reopened file still runs its old model, a new file already starts on global.
					applyGlobal = reopened && reverted && rt.modelOrigin.source === "global";
					if (reverted) this.store.deleteSetting(revertKey);
					if (data.attached !== true) {
						for (const warning of warnings) this.emit(conv.id, "notice", { kind: "agent-warning", level: "warning", ...warning });
					}
				} else rt.modelOrigin = { source: "global", dedicated: null };
				// I1: a choice saved while this session was opening skipped it; apply the latest one for its origin once.
				// N1: a reopened agent file keeps its old model (its file controls), so only a saved conversation choice is applied once too.
				if (revision !== this.modelRevision || (reopened && rt.modelOrigin.source === "conversation") || applyGlobal) {
					try {
						const wanted = applyGlobal ? await this.globalModel()
							: rt.modelOrigin.source === "global" ? this.savedModel()
							: rt.modelOrigin.source === "conversation" ? this.conversationModel(conv.id) : null;
						if (wanted) await this.requireOmo().command("extension_request", { sessionId: data.sessionId, name: "zgw.set_model", data: wanted });
					} catch (error) {
						console.error(`model sync after open failed (${conv.id}): ${errorMessage(error)}`);
					}
				}
				this.syncScopedQuestions(owner, data.state?.pendingQuestions ?? []);
				if (data.state?.isStreaming !== true) {
					rt.hidden = false;
					this.storeHidden(conv.id, false);
				}
				this.publishActivity(conv.id);
				if (rt.running) this.movedRun(conv.id, data.sessionId);
				this.resendMainWaits(conv.id);
				return { sessionId: data.sessionId, streaming: data.state?.isStreaming === true };
			})
			.finally(() => {
				if (rt.opening === opening) rt.opening = null;
			});
		rt.opening = opening;
		return opening;
	}

	private requireOmo(): OmoRpc {
		if (!this.omo) throw new Error("omo_not_attached");
		return this.omo;
	}

	private rt(conv: string): ConvRuntime {
		let rt = this.runtime.get(conv);
		if (!rt) {
			rt = {
				sessionId: null, summary: null, summaryEndedAt: 0, wakeStarting: null, unanswered: new Set(), resumeHeld: false, lineWait: null, stopMessages: new Set(), opening: null, running: false, run: 0, rotating: false, rotations: 0, admitting: 0, clientInputIdentity: false, originalInputProtection: false, atomicQueuedResume: false, responseInterrupt: false, durableId: null,
				modelOrigin: { source: "unknown", dedicated: null },
				waking: null, wake: null, warming: false, hidden: this.store.getPromptCache(conv)?.hidden ?? false, warmHold: false, notified: new Set(), reportRetry: null, promptAdmissions: new Set(), stopAdmissions: new Set(),
				itemId: null, itemText: "", statsTurnId: null, statsMessageIndex: 0,
				rotationDone: null, finishRotation: null, handedOver: null, cutRun: null, continuing: null, runEnded: null,
			};
			this.runtime.set(conv, rt);
		}
		return rt;
	}

	/** 294: host-only engine commands for the conversation's current session; null while it has none. */
	agentToolEngine(convId: string): ((type: string, params: Record<string, unknown>) => Promise<unknown>) | null {
		const rt = this.runtime.get(convId);
		const sessionId = rt?.sessionId;
		if (!sessionId || this.omoStatus !== "ready") return null;
		const command = (type: string, params: Record<string, unknown>) => this.requireOmo().command(type, { ...params, sessionId });
		// A bound agent session's policy commands carry this open's binding, and only an ACK of that binding counts (BC2).
		return rt.toolBinding ? boundEngineCommand(command, rt.toolBinding) : command;
	}

	/**
	 * 294 item 11: the migration card of a legacy agent, built from its current definition (C9). The same open card is
	 * returned again; a managed agent (new, clone, or already switched) gets null. Creating the card grants nothing and
	 * never blocks or restarts a running turn.
	 */
	ensureToolMigration(agentId: string, files: AgentFileStore = this.options.agents ?? new AgentFileStore()): AgentToolMigrationCard | null {
		const ledger = this.store.toolPermissions;
		const current = ledger.currentMigration(agentId);
		if (current && current.state !== "applied") return current;
		if (ledger.mode(agentId) === "managed") return null;
		const conv = this.store.listConversations(true).find((row) => row.agentId === agentId);
		if (!conv) return null;
		const merged = mergeAgentDefinition(files.read(agentId), files.readDefaults());
		const card = this.store.createAgentToolMigration(agentId, conv.id, legacyToolScopes(merged, join(files.root, agentId, "knowledge")));
		this.decisions?.refresh();
		return card;
	}

	/**
	 * 294 item 11: an idle conversation about to start a turn is also an idle boundary, so a card answered while the agent
	 * was idle applies to the next turn. A prompt steered into a running turn switches nothing; that turn ends legacy.
	 */
	toolMigrationBeforeTurn(convId: string): void {
		if (!this.rt(convId).running) this.toolMigrationIdle(convId);
	}

	/** 294 item 11: the idle boundary after a turn. An answered migration card switches its agent to managed here only. */
	toolMigrationIdle(convId: string): void {
		const agentId = this.store.getConversation(convId)?.agentId;
		if (!agentId) return;
		try {
			if (this.store.toolPermissions.applyMigrationAtIdle(agentId)) this.decisions?.refresh();
		} catch (error) {
			console.error(`agent tool migration switch failed (${convId}): ${errorMessage(error)}`);
		}
	}

	/**
	 * After the owner changed an agent's permissions (editor add, revoke, revoke-all, scope edit): every live session of that
	 * agent applies the new policy now, so a revoked tool is held again and an added one runs, without waiting for a reopen.
	 */
	async refreshAgentToolPolicy(agentId: string): Promise<void> {
		if (this.omoStatus !== "ready") return;
		for (const conv of this.store.listConversations(true)) {
			if (conv.agentId !== agentId) continue;
			const rt = this.runtime.get(conv.id);
			const command = this.agentToolEngine(conv.id);
			if (!command || !rt?.durableId) continue;
			try {
				const pushed = await pushSessionPolicy({ ledger: this.store.toolPermissions, engine: engineCommands(command) },
					{ agentId, durableSessionId: rt.durableId });
				if (pushed.state === "policy_unacknowledged") console.error(`agent tool policy not acknowledged (${conv.id}): revision ${pushed.revision}`);
			} catch (error) {
				console.error(`agent tool policy refresh failed (${conv.id}): ${errorMessage(error)}`);
			}
		}
	}

	/**
	 * BC2/BC12 (todo 25): the policy ACK of every open session of the agent. A session's binding counts only while it is this open's live bind
	 * of its durable session (AgentToolBindings.isLive); the ledger row of that durable session is compared with it (policyApplication).
	 */
	agentToolApplication(agentId: string): PolicyApplication {
		const ledger = this.store.toolPermissions;
		const bindings = this.options.agentTools?.bindings;
		const { view, grants, mode } = ledger.policyGrants(agentId);
		const sessions = this.store.listConversations(true).filter((conv) => conv.agentId === agentId).flatMap((conv) => {
			const rt = this.runtime.get(conv.id);
			if (!rt || (!rt.sessionId && !rt.rotating)) return [];
			const bound = rt.toolBinding ?? null;
			const live = bound !== null && rt.sessionId !== null && this.omoStatus === "ready" && rt.durableId === bound.durableSessionId &&
				bindings?.isLive(conv.id, bound.sessionIncarnation) === true;
			return [{ convId: conv.id, binding: live ? bound : null, ack: rt.durableId ? ledger.sessionPolicyAck(rt.durableId, agentId) : null, rotating: rt.rotating }];
		});
		return policyApplication({ view, grants, mode, sessions });
	}

	/** 294: rotates the agent session's internal-route secret on every native open; a failed bind leaves only refused calls. */
	private async bindAgentTools(conv: ConversationInfo, sessionId: string, sessionPath: string, rt: ConvRuntime, generation: number): Promise<void> {
		if (conv.agentId) {
			try {
				this.ensureToolMigration(conv.agentId);
			} catch (error) {
				console.error(`agent tool migration card failed (${conv.id}): ${errorMessage(error)}`);
			}
		}
		const agentTools = this.options.agentTools;
		rt.toolBinding = null;
		if (!agentTools || !conv.agentId || !rt.durableId) return;
		const issued = agentTools.bindings.bind({
			role: "agent", agentId: conv.agentId, convId: conv.id, convEpoch: 1, lifecycleEpoch: this.store.toolPermissions.policyGrants(conv.agentId).view.lifecycleEpoch,
			sessionPath, durableSessionId: rt.durableId,
		}, () => generation === this.generation && rt.sessionId === sessionId);
		try {
			await this.requireOmo().command("extension_request", { sessionId, name: "zgw.agent_tool_bind", data: { secret: issued.secret, identity: issued.identity } });
		} catch (error) {
			if (agentTools.bindings.isCurrent(conv.id, issued.identity.sessionIncarnation)) agentTools.bindings.retire(conv.id);
			console.error(`agent tool bind failed (${conv.id}): ${errorMessage(error)}`);
			return;
		}
		// BC1/BC2: a newer open (another bind, connection generation or session handle) superseded this one while its bind was in
		// flight: it pushes nothing and leaves the newer open's binding in place.
		if (!agentTools.bindings.isLive(conv.id, issued.identity.sessionIncarnation)) return;
		// D2: the authority is in place before the first turn, so an ungranted call is held for consent, not refused. BC2: this open's
		// binding replaces the previous open's (a rebind ordered by this gateway's bind sequence); later pushes of this open carry the
		// same binding and never rebind.
		const binding = engineBinding(issued.identity);
		rt.toolBinding = binding;
		try {
			const omo = this.requireOmo();
			const bound = boundEngineCommand((type, params) => omo.command(type, { ...params, sessionId }), binding, { rebind: true, sequence: issued.sequence });
			const pushed = await pushSessionPolicy({ ledger: this.store.toolPermissions, engine: engineCommands(bound) },
				{ agentId: conv.agentId, durableSessionId: rt.durableId });
			if (pushed.state === "policy_unacknowledged") console.error(`agent tool policy not acknowledged (${conv.id}): revision ${pushed.revision}`);
		} catch (error) {
			console.error(`agent tool policy push failed (${conv.id}): ${errorMessage(error)}`);
		}
		agentTools.ready?.(conv.id);
	}

	private nextId(prefix: string): string {
		return `${prefix}${Date.now().toString(36)}${(this.counter++).toString(36)}`;
	}

	/** Bug 704: opens (or attaches to) main without a message, for the update's move and check; null before its first conversation file. */
	async openMain(): Promise<string | null> {
		await this.rt("main").rotationDone;
		const main = this.store.getConversation("main");
		return main?.threadId ? (await this.ensureSession(main)).sessionId : null;
	}

	/** Improvement 77: one line in main about the update handoff (deadline moved, old generation ended). */
	runtimeNotice(message: string): void {
		this.emit("main", "notice", { kind: "update", level: "info", message });
	}

	/** Persisted lifecycle records also deduplicate a terminal replay after a gateway restart. */
	private compactionSeen(conv: string, event: OmoEvent, terminal: boolean): boolean {
		if (typeof event.requestId !== "string") return false;
		return this.store.eventsOf(conv, ["session.compaction"], this.store.lastSeq(conv, "session.rotated")).some((stored) => {
			const data = stored.data;
			return typeof data === "object" && data !== null && "requestId" in data && data.requestId === event.requestId &&
				(!terminal || ("status" in data && data.status !== "running"));
		});
	}

	private emit(conv: string, type: string, data: unknown, persist = true): StoredEvent | null {
		const stored = persist && conv !== "*" ? this.store.appendEvent(conv, type, data) : null;
		if (stored) this.publishStored(stored);
		else this.broadcast({ v: PROTOCOL_VERSION, id: this.nextId("e"), ts: new Date().toISOString(), conv, type, data });
		return stored;
	}

	/** Broadcast a transaction's already committed event without appending another message. */
	publishStored(stored: StoredEvent): void {
		const { conv, type, data } = stored;
		if (this.options.transcript) {
			const record = toRecord(type, data, { ts: stored.ts, conv, session: this.store.getConversation(conv)?.threadId ?? null });
			try {
				if (record) this.options.transcript.append(record);
			} catch (error) {
				console.error(`transcript append failed (${conv}): ${errorMessage(error)}`);
			}
		}
		this.broadcast({ v: PROTOCOL_VERSION, id: this.nextId("e"), ts: stored.ts, conv, type, data: this.withAttachmentState(stored).data, seq: stored.seq });
	}

	private withAttachmentState(stored: StoredEvent): StoredEvent {
		return stored.type === "message.user" ? { ...stored, data: this.store.attachments.withGrantState(stored.data) } : stored;
	}
}

function unreachableQuestionText(args: unknown): string {
	const questions = ((args as { questions?: unknown } | undefined)?.questions ?? []) as Partial<QuestionItem>[];
	const lines = questions.map((q) => {
		const options = (q.options ?? []).map((o) => o.label).join(" / ");
		return `- ${q.header ? `[${q.header}] ` : ""}${q.question ?? ""}${q.multiSelect ? say(HUB_TEXT.multiSelect) : ""}${options ? `: ${options}` : ""}`;
	});
	return [say(HUB_TEXT.questionUnreachable), ...lines].join("\n");
}

/** 2026-09-26T15:43:01.123Z -> 20260926T154301Z */
function fileStamp(ms: number): string {
	return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
}

function summarizeArgs(args: unknown): string {
	if (!args || typeof args !== "object") return "";
	const a = args as Record<string, unknown>;
	for (const key of ["command", "path", "file_path", "url", "query", "code"]) {
		if (typeof a[key] === "string") return String(a[key]).slice(0, 300);
	}
	return JSON.stringify(a).slice(0, 300);
}

function contentText(content: ContentPart[] | string | undefined): string {
	if (typeof content === "string") return content;
	return (content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
}

/** One line per completed history read, so operators can tell full reads from incremental ones. Counts only, no content. */
function logLedgerRead(conv: string, kind: "full" | "since", result: EntriesResult): void {
	console.log("omo history read", JSON.stringify({ conv, kind, entries: Array.isArray(result.entries) ? result.entries.length : null }));
}

/** A ledger read whose session changed before it could be stored; its caller learns nothing current from it. */
class LedgerReadDiscarded extends Error {
	constructor() {
		super("session_history_read_discarded");
	}
}

/** Custom entries whose stored data the main decision reconciliation applies. */
const LEDGER_CUSTOM_TYPES = ["zgw.native_permission_asked", "zgw.native_permission_replied", "zgw.work_report", "zgw.git_guard_cleared"] as const;

/** Validates a whole read before anything is stored: an entry without an id is a protocol violation, not skippable. */
function ledgerEntries(entries: readonly SessionEntry[]): LedgerEntryInput[] {
	return entries.map((entry) => {
		if (typeof entry.id !== "string" || entry.id === "") throw new Error("session_history_entry_without_id");
		const message = entry.type === "message" ? entry.message : undefined;
		const role = typeof message?.role === "string" ? message.role : null;
		const customType = typeof entry.customType === "string" ? entry.customType : null;
		const kept = entry.type === "custom" && customType !== null && (LEDGER_CUSTOM_TYPES as readonly string[]).includes(customType);
		return {
			entryId: entry.id,
			parentId: typeof entry.parentId === "string" ? entry.parentId : null,
			type: typeof entry.type === "string" ? entry.type : "",
			ts: typeof entry.timestamp === "string" ? entry.timestamp : null,
			role,
			stopReason: typeof message?.stopReason === "string" ? message.stopReason : null,
			customType,
			clientInputId: typeof message?.clientInputId === "string" ? message.clientInputId : null,
			notificationId: entry.type === "custom_message" && typeof entry.details?.notification_id === "string" ? entry.details.notification_id : null,
			text: role === "user" || role === "assistant" ? contentText(message?.content) : null,
			data: kept ? JSON.stringify(entry.data ?? null) : null,
		};
	});
}

function assistantTexts(entries: readonly LedgerEntry[]): string[] {
	return entries.flatMap((entry) => entry.type === "message" && entry.role === "assistant" && entry.text ? [entry.text] : []);
}

/** The last message on the segment is a completed assistant answer. */
function turnFinished(entries: readonly LedgerEntry[]): boolean {
	const last = entries.filter((entry) => entry.type === "message").at(-1);
	return last?.role === "assistant" && last.stopReason === "stop";
}

/** After its last whole answer something started the model again, such as its goal, and that run has no answer yet. */
function ranOn(entries: readonly LedgerEntry[]): boolean {
	const last = entries.map((entry) => entry.role).lastIndexOf("assistant");
	return entries.slice(last + 1).some((entry) => entry.type === "custom_message");
}

/** The model's last answer on the segment ended with an error: that run is over, nothing cut it. */
function turnFailed(entries: readonly LedgerEntry[]): boolean {
	const last = entries.filter((entry) => entry.type === "message").at(-1);
	return last?.role === "assistant" && last.stopReason !== "toolUse" && last.stopReason !== "aborted";
}

function turnAborted(entries: readonly LedgerEntry[]): boolean {
	const last = entries.filter((entry) => entry.type === "message").at(-1);
	return last?.role === "assistant" && last.stopReason === "aborted";
}

/** The sentence added to a recovery notice for answers the gateway filled in while it was away (exported for tests). */
export function recoveredNote(count: number): string {
	if (count <= 0) return "";
	return count === 1 ? say(HUB_TEXT.recoveredOne) : say(HUB_TEXT.recoveredMany, { count });
}

/**
 * 294 C6: a registered agent under managed tool permissions has one authority, the gateway's agent authority, which runs
 * before every native hook. Its session therefore opens full-access, so an owner-allowed stored call is not asked a second
 * time by a native preset prompt nobody answers. Main, work and legacy agents keep the gateway preset.
 */
export function agentSessionPreset(gatewayPreset: string, agentMode: "legacy" | "managed" | null): string {
	return agentMode === "managed" ? "full-access" : gatewayPreset;
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

export const AGENT_TOOL_INTERNAL_ROUTES: Readonly<Record<string, { method: "GET" | "POST"; operation: string }>> = {
	"/internal/agent-tools/request": { method: "POST", operation: "agent_tool.request" },
	"/internal/agent-tools/reserve": { method: "POST", operation: "agent_tool.reserve" },
	"/internal/agent-tools/start": { method: "POST", operation: "agent_tool.start" },
	"/internal/agent-tools/result": { method: "POST", operation: "agent_tool.result" },
	"/internal/agent-tools/policy": { method: "GET", operation: "agent_tool.policy" },
};

export const AGENT_SESSION_IDENTITY_MISMATCH = "agent_session_identity_mismatch";
export const AGENT_SESSION_IDENTITY_UNRECORDED = "agent_session_identity_unrecorded";
type AgentSessionIdentityRefusal = typeof AGENT_SESSION_IDENTITY_MISMATCH | typeof AGENT_SESSION_IDENTITY_UNRECORDED;
const AGENT_SESSION_IDENTITY_MESSAGES: Record<AgentSessionIdentityRefusal, string> = {
	[AGENT_SESSION_IDENTITY_MISMATCH]: "This agent's session file names another identity than the one the gateway gave it (an edited, swapped or copied file), so it was not opened for the agent and nothing ran. Start a new session file for this conversation (rotate); the old file is kept.",
	[AGENT_SESSION_IDENTITY_UNRECORDED]: "The gateway has no identity record for this agent's session file (for example a file from before this check), so it was not opened for the agent and nothing ran. Start a new session file for this conversation (rotate); the old file is kept.",
};

/**
 * Todo 16 (F14): the identity of a managed agent's new session file, chosen and recorded by the gateway before the engine opens it, in the
 * conversation's history-ledger row (the existing record: its file and that file's durable id). The open asks the engine to create the
 * session with it (`durableSessionId`, applied only when that open creates the file), so the engine never decides the identity from a
 * file it finds there. A file the gateway already chose an identity for keeps it (a reopen before the engine wrote the file, or an
 * attach to its live session); a rotation's new file gets its own.
 */
export function claimAgentSessionIdentity(store: Pick<Store, "getLedger" | "rebuildLedger">, convId: string, sessionPath: string): string {
	const recorded = store.getLedger(convId);
	if (recorded !== null && recorded.sessionPath === sessionPath) return recorded.durableId;
	const id = randomUUID();
	store.rebuildLedger(convId, sessionPath, id, [], null);
	return id;
}

/**
 * Todo 16 (F1b/F1c/F14): admits a managed agent's opened session under the durable id the engine reports, or says why not: the
 * conversation's record must name exactly this file and id. No record for this file (a file from before the check, a pre-placed file,
 * a retired file after a rotation) is `unrecorded`; a recorded file reporting another id (edited, swapped, copied, or planted while the
 * gateway created it) is `mismatch`. Later history reads keep the same row (same file, same id).
 */
export function admitAgentSessionIdentity(store: Pick<Store, "getLedger">, convId: string, sessionPath: string, reported: string): AgentSessionIdentityRefusal | null {
	const recorded = store.getLedger(convId);
	if (recorded === null || recorded.sessionPath !== sessionPath) return AGENT_SESSION_IDENTITY_UNRECORDED;
	return recorded.durableId === reported ? null : AGENT_SESSION_IDENTITY_MISMATCH;
}

interface AgentToolLive { readonly session: ManagedSession; readonly incarnation: string; readonly secret: KeyObject; readonly live: () => boolean; readonly nonces: Set<string> }

/**
 * 294 custody of the agent session secrets for /internal/agent-tools/*. Each bind rotates the secret; a call is accepted
 * only for an agent role, the live incarnation of this gateway generation, and a logical call id tied to its tool call.
 */
export class AgentToolBindings {
	readonly generation = randomUUID();
	private readonly byConv = new Map<string, AgentToolLive>();
	private sequence = 0;
	/**
	 * `sequence` rises with every bind of this gateway generation: the engine accepts another open's binding of a session only from a
	 * larger sequence of the same generation (BC2), so an older open's late push can never replace a newer one.
	 */
	bind(session: ManagedSession, live: () => boolean): { secret: string; sequence: number; identity: Omit<ManagedCallIdentity, "inputId" | "toolCallId" | "logicalCallId" | "activationId"> } {
		const raw = randomBytes(32), incarnation = randomUUID();
		this.byConv.set(session.convId, { session, incarnation, secret: createSecretKey(raw), live, nonces: new Set() });
		return { secret: raw.toString("hex"), sequence: ++this.sequence, identity: { ...session, sessionIncarnation: incarnation, gatewayGeneration: this.generation } };
	}
	/** True while `incarnation` is the conversation's latest bind. */
	isCurrent(convId: string, incarnation: string): boolean { return this.byConv.get(convId)?.incarnation === incarnation; }
	/** True while `incarnation` is the latest bind and its open is still live (the same connection generation and session handle). */
	isLive(convId: string, incarnation: string): boolean { return this.isCurrent(convId, incarnation) && this.byConv.get(convId)!.live(); }
	retire(convId: string): void { this.byConv.delete(convId); }
	readonly resolver: ManagedCallBindingResolver = (identity): ManagedCallBinding | null => {
		const record = this.byConv.get(identity.convId);
		if (!record || !record.live() || record.session.role !== "agent" || record.session.agentId === null ||
			identity.logicalCallId !== `agent-tool:${identity.toolCallId}`) return null;
		return {
			identity: { ...record.session, sessionIncarnation: record.incarnation, gatewayGeneration: this.generation,
				inputId: identity.inputId, toolCallId: identity.toolCallId, logicalCallId: identity.logicalCallId, activationId: identity.activationId },
			secret: record.secret,
			claimNonce: (nonce) => {
				if (record.nonces.has(nonce) || record.nonces.size >= 65_536) return false;
				record.nonces.add(nonce);
				return true;
			},
		};
	};
}

const agentToolRefuse = (error: string, status: number) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
const agentToolText = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const agentToolInt = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
/**
 * 294 C3 internal routes. Listener and bearer first, then the signed session identity (shared managed-call verifier).
 * The agent, conversation and session come from the verified identity only; body agent names are never read.
 * Policy ACKs are kept per durable session in memory: a gateway restart means the engine must ACK again.
 */
export class AgentToolInternalApi {
	constructor(private readonly d: {
		readonly store: Store;
		readonly resolver: ManagedCallBindingResolver;
		readonly omoToken: string;
		readonly changed: () => void;
		readonly policy: (view: AgentAccessView, grants: readonly AgentToolGrantRow[], mode: "legacy" | "managed") => unknown;
	}) {}

	static route(pathname: string): boolean { return Object.hasOwn(AGENT_TOOL_INTERNAL_ROUTES, pathname); }


	async handle(req: Request, trusted: boolean): Promise<Response> {
		const denied = maintenanceAuth(req, trusted, this.d.omoToken);
		if (denied) return denied;
		const route = new URL(req.url).pathname;
		const spec = AGENT_TOOL_INTERNAL_ROUTES[route];
		if (!spec) return agentToolRefuse("not_found", 404);
		if (req.method !== spec.method) return agentToolRefuse("method_not_allowed", 405);
		const body = new Uint8Array(await req.arrayBuffer());
		if (body.byteLength > 64 * 1024) return agentToolRefuse("tool_request_too_large", 413);
		let call: VerifiedManagedCall;
		try {
			let proof: unknown;
			try { proof = JSON.parse(Buffer.from(req.headers.get("x-zigmini-managed-call") ?? "", "base64").toString("utf8")); }
			catch { throw new ManagedCallError("invalid_proof"); }
			call = verifyManagedCall({ method: spec.method, route, operation: spec.operation, body, proof }, this.d.resolver);
		} catch (error) {
			if (error instanceof ManagedCallError) return agentToolRefuse(error.code, error.code === "invalid_proof" ? 401 : 403);
			throw error;
		}
		if (call.role !== "agent" || call.agentId === null) return agentToolRefuse("agent_role_required", 403);
		let input: Record<string, unknown> = {};
		if (spec.method === "POST") {
			const parsed: unknown = (() => { try { return JSON.parse(new TextDecoder().decode(body)); } catch { return null; } })();
			if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return agentToolRefuse("tool_request_invalid", 400);
			input = parsed as Record<string, unknown>;
		}
		try {
			return Response.json(this.run(route, call, call.agentId, input), { headers: { "Cache-Control": "no-store" } });
		} catch (error) {
			if (error instanceof AgentToolPermissionError) return agentToolRefuse(error.code, error.status);
			if (error instanceof CollaborationStoreError) return agentToolRefuse(error.code, error.status);
			throw error;
		}
	}

	private owned(agentId: string, invocationId: unknown): string {
		if (!agentToolText(invocationId)) throw new AgentToolPermissionError("tool_request_invalid");
		const invocation = this.d.store.toolPermissions.invocation(invocationId);
		if (!invocation || invocation.agentId !== agentId) throw new AgentToolPermissionError("invocation_not_found");
		return invocationId;
	}

	private policyOf(agentId: string): { revision: number; policy: unknown } {
		const { view, grants, mode } = this.d.store.toolPermissions.policyGrants(agentId);
		// The store's revision is the engine's revision, from 0 (no change yet), on both sides.
		return { revision: view.policyRevision, policy: this.d.policy(view, grants, mode) };
	}

	private run(route: string, call: VerifiedManagedCall, agentId: string, input: Record<string, unknown>): unknown {
		const ledger = this.d.store.toolPermissions;
		switch (route) {
			case "/internal/agent-tools/request": {
				if (!agentToolText(input.operation) || typeof input.toolKey !== "object" || input.toolKey === null) {
					throw new AgentToolPermissionError("tool_request_invalid");
				}
				// Q-07: a call signed with a collaboration activation must name its request (and only such a call may).
				const activationId = call.activationId, collaborationRequestId = input.collaborationRequestId;
				if ((activationId !== null) !== agentToolText(collaborationRequestId)) throw new AgentToolPermissionError("tool_request_invalid");
				// A tool an agent may never hold (not provided by the engine, never grantable, a role tool) makes no card.
				const excluded = policyExclusion(input.toolKey as AgentToolRequestInput["toolKey"]);
				if (excluded !== null) throw new AgentToolPermissionError("tool_not_grantable");
				const card = {
					agentId, convId: call.convId,
					// The engine held this call under agent-op:<toolCallId>; delivery executes exactly that operation.
					durableSessionId: call.durableSessionId, logicalCallId: agentToolOperationId(call.toolCallId), sourceToolCallId: call.toolCallId,
					toolKey: input.toolKey as AgentToolRequestInput["toolKey"], operation: input.operation, args: input.args ?? null, scope: input.scope ?? null,
				};
				let request: AgentToolRequestRecord;
				// A collaboration card's original input is its execution's input (the Store reads it from the bound activation) and the
				// card is linked to that request in the same transaction (the request then waits for the owner).
				if (activationId !== null && agentToolText(collaborationRequestId)) request = this.d.store.createCollaborationToolRequest({ ...card, originKind: "agent_collaboration", collaborationRequestId, activationId });
				else {
					// C3/BC10: an owner card's original input is the signed native input of the call's turn (the bridge signs it from the
					// session tree), never the body or the latest owner message. It must be this conversation's owner input (Hub.prompt sent
					// it with that id) or one of its continuations; any other input (a peer execution's, a cancelled activation's, none) makes
					// no card. Delivery checks the same input against the engine's own record before anything starts.
					const originInputSeq = ledger.inputSeqOf(call.convId, call.inputId);
					if (originInputSeq === null) throw new AgentToolPermissionError("tool_request_origin_unknown");
					request = this.d.store.createAgentToolRequest({ ...card, originInputSeq, originClientInputId: call.inputId, originKind: "user", collaborationRequestId: null, activationId: null });
				}
				this.d.changed();
				return { state: "permission_pending", requestId: request.id, decisionId: request.decisionId };
			}
			case "/internal/agent-tools/reserve":
				if (!agentToolInt(input.executorGeneration)) throw new AgentToolPermissionError("tool_request_invalid");
				return ledger.reserve(this.owned(agentId, input.invocationId), input.executorGeneration);
			case "/internal/agent-tools/start": {
				if (!agentToolInt(input.executorGeneration)) throw new AgentToolPermissionError("tool_request_invalid");
				// The ledger checks the persisted ACK of the current revision in the start transaction (C5).
				return ledger.start(this.owned(agentId, input.invocationId), input.executorGeneration, { durableSessionId: call.durableSessionId });
			}
			case "/internal/agent-tools/result": {
				const state = input.state;
				if (!agentToolInt(input.executorGeneration) || !agentToolText(input.resultRef) ||
					(state !== "succeeded" && state !== "failed" && state !== "outcome_unknown")) throw new AgentToolPermissionError("tool_request_invalid");
				return ledger.result(this.owned(agentId, input.invocationId), input.executorGeneration, { state, resultRef: input.resultRef });
			}
			case "/internal/agent-tools/policy": {
				// The engine matches by name; `operations` lets an adapter (zgw_aside) refuse an operation the grant does not name.
				const { view, grants } = ledger.policyGrants(agentId);
				return { ...(this.policyOf(agentId).policy as object), operations: grantedOperations(view, grants) };
			}
		}
		throw new AgentToolPermissionError("tool_request_invalid");
	}
}
