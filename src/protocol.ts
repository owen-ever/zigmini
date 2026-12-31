import type { Text } from "./server-text.ts";

export const PROTOCOL_VERSION = 1;

/**
 * The `error` message a refused `conversation.rotate` gets when a turn or an open wait holds the session (hub `turn_running`).
 * The sender picks the language with say(); a reader compares with isTextOf() so both languages are recognized.
 */
export const ROTATION_HELD_MESSAGE: Text = {
	en: "The same session is kept because some work is in progress or not yet confirmed.",
	ko: "진행 중이거나 확인되지 않은 작업이 있어 같은 세션을 유지합니다.",
};

/** Work 6f7ef2d9: the `error` code a forced new session of an agent conversation gets; only main has it. */
export const FORCE_AGENT_UNSUPPORTED = "force_agent_unsupported";
export const FORCE_AGENT_REFUSED: Text = {
	en: "An agent conversation cannot be forced to a new session. Use New session.",
	ko: "에이전트 대화는 강제 새 세션을 쓸 수 없습니다. 새 세션을 쓰세요.",
};

/** Work 6f7ef2d9: one background owner a forced new session carries over or stops. */
export interface ForcePreviewItem {
	readonly id: string;
	readonly label?: string;
	readonly startedAt?: string;
}

export const FORCE_BLOCKER_KINDS = [
	"main_turn", "dialog", "question", "goal", "todo", "children", "eval_cells", "terminals", "tool_calls", "in_process_children", "other",
] as const;
export type ForceBlockerKind = (typeof FORCE_BLOCKER_KINDS)[number];
/** Error code of a plain `conversation.rotate` that the engine-side checks held (a held turn keeps the code `turn_running`). */
export const ROTATION_HELD_CODE = "rotation_held";

/** Work 6f7ef2d9: the `conversation.force.preview` answer, shown in the confirm card before a forced new session. */
export interface ForcePreview {
	readonly available: boolean;
	readonly reason: "agent" | "engine_not_ready" | "maintenance" | null;
	readonly scheduled: { readonly requestedAt: string; readonly waitUntil: string | null } | null;
	/** The forced new session waits for the running turn, then for open dialogs and questions. */
	readonly turnRunning: boolean;
	readonly dialogs: number;
	readonly questions: number;
	/**
	 * Why a plain New session is held right now, in FORCE_BLOCKER_KINDS order; empty means it goes through. The New session
	 * button shows the confirm card only when this is not empty (operator decision 2026-12-18, one button).
	 */
	readonly blockers: readonly ForceBlockerKind[];
	/** The longest wait for background work in `cut` before the old session closes. */
	readonly waitMs: number;
	readonly carry: {
		readonly works: number;
		readonly decisions: number;
		readonly goal: { readonly objective: string; readonly status: string } | null;
		readonly todos: readonly { readonly phase: string; readonly content: string; readonly status: string }[];
		/** Category children in their own process: they keep running and are reconnected to the new session. */
		readonly children: readonly ForcePreviewItem[];
	};
	/** What ends when the old session closes. */
	readonly cut: {
		readonly cells: readonly ForcePreviewItem[];
		readonly terminals: readonly ForcePreviewItem[];
		readonly monitors: readonly ForcePreviewItem[];
		readonly tools: readonly { readonly id: string; readonly name: string; readonly args: string }[];
		readonly inProcess: readonly ForcePreviewItem[];
		readonly other: readonly ForcePreviewItem[];
	};
	readonly unknown: readonly string[];
}

/** Work 6f7ef2d9: the live `session.force` event of a scheduled forced new session (never stored). */
export interface SessionForceData {
	readonly state: "scheduled" | "waiting" | "done" | "failed";
	readonly requestedAt: string;
	readonly waitUntil?: string;
	readonly waiting?: readonly string[];
	readonly message?: string;
}

export type Channel = "web" | "app" | "home" | "hud" | "discord" | "gateway";
export type Trust = "owner" | "owner-voice" | "unknown" | "delegated";

export interface Source {
	channel: Channel;
	adapter: string;
	device?: string;
}

import type { AttachmentMetadata } from "./attachments/types.ts";

export interface MessageReference {
	readonly seq: number;
	readonly role: "user" | "assistant";
	readonly text: string;
	readonly images?: readonly string[];
	/** Immutable metadata copied from the referenced message; a new Send still gets its own grant. */
	readonly attachments?: readonly AttachmentMetadata[];
}

/** Measured across one native response turn, including its model calls around tools. */
export interface TurnStats {
	readonly tokensPerSecond?: number;
	/** Sum of assistant/model processing intervals, not tool or total wall time. */
	readonly modelDurationMs?: number;
	/** Missing cache usage is unknown, not zero. */
	readonly cacheHitPercent?: number;
}

export interface MessageStatsData {
	readonly itemId: string;
	readonly messageSeq: number;
	readonly turnId: string;
	readonly stats: TurnStats;
}

export interface Envelope<T extends string = string, D = unknown> {
	v: typeof PROTOCOL_VERSION;
	id: string;
	ts: string;
	conv: string;
	type: T;
	data: D;
	/** Position in the conversation's stored event log; absent for events that are not stored (deltas). */
	seq?: number;
}

export interface ConversationInfo {
	id: string;
	title: string;
	threadId: string | null;
	createdAt: string;
	readonly agentId: string | null;
}

export interface ConversationActivity {
	main: boolean;
	works: number;
	state: "busy" | "idle" | "unknown";
	rev: number;
}

export interface ActionAnswerData {
	actionId: string;
	expectedRevision?: number;
	submissionId?: string;
	value?: string;
	confirmed?: boolean;
	cancel?: boolean;
	/** ask_user_question answer: question id -> chosen option labels and/or free text. */
	answers?: Record<string, { selected: string[]; text?: string }>;
	comment?: string;
}

export type DecisionResponse =
	| { readonly value: string; readonly confirmed?: never; readonly answers?: never; readonly comment?: never; readonly cancelled?: never }
	| { readonly confirmed: boolean; readonly value?: never; readonly answers?: never; readonly comment?: never; readonly cancelled?: never }
	| { readonly answers: Readonly<Record<string, { readonly selected: readonly string[]; readonly text?: string }>>; readonly comment?: string; readonly value?: never; readonly confirmed?: never; readonly cancelled?: never };

export type DecisionAnswerRequest = { readonly expectedRevision: number; readonly submissionId: string } & (
	| { readonly mode: "answer"; readonly response: DecisionResponse | { readonly cancelled: true } }
	| { readonly mode: "resume"; readonly response: DecisionResponse }
	| { readonly mode: "request_permission" | "recheck"; readonly response?: never; readonly answers?: never; readonly value?: never; readonly confirmed?: never }
);

/**
 * The owner's view of a held collaboration artifact read (payload purpose collaboration_artifact_review): what is needed
 * to allow or deny it through POST /api/agent-collaboration/holds/:holdId, never the content or a flagged value.
 */
export interface ArtifactReviewInfo {
	readonly holdId: string;
	readonly revision: number;
	readonly state: import("./security-allow.ts").ArtifactSecurityHold["state"];
	readonly resumeState: import("./security-allow.ts").ArtifactSecurityHold["continuation"]["state"];
	/** The agent whose read is held; null when the main conversation reads. */
	readonly agentId: string | null;
	readonly requestId: string;
	readonly artifactId: string;
	readonly fileName: string;
	readonly view: "raw" | "text" | "pages";
	/** Pages: first and last page number; text and raw: scalar/byte offsets. */
	readonly range: { readonly start: number; readonly end: number };
	/** null for a hold written before summaries were recorded. */
	readonly summary: import("./security-allow.ts").ArtifactReviewSummary | null;
}

/** HTTP/event DTOs are separate from storage records; payload retains the existing action-card structure. */
export interface DecisionInfo {
	readonly security?: import("./security-allow.ts").HeldState;
	readonly artifactReview?: ArtifactReviewInfo;
	readonly id: string;
	readonly revision: number;
	readonly ownerConv: string;
	readonly scope: string;
	readonly workId: string | null;
	readonly sourceSessionPath: string | null;
	readonly sourceRequestId: string;
	readonly sourceCommandSeq: number | null;
	readonly legacyActionId: string | null;
	readonly method: "select" | "confirm" | "input" | "editor" | "question" | "unknown";
	readonly permission: boolean;
	readonly required: boolean;
	readonly payload: unknown;
	readonly bindingState: "live" | "expired" | "closed" | "unknown";
	readonly deadlineAt: number | null;
	readonly status: "pending" | "submitted" | "delivered" | "needs_review" | "closed";
	readonly submissionId: string | null;
	readonly submissionRevision: number | null;
	readonly submissionMode: "answer" | "resume" | null;
	readonly answer: unknown;
	readonly commandId: string | null;
	readonly answerRoute: "live_response" | "follow_up_command" | "collaboration_stage" | null;
	readonly supersededBy: string | null;
	readonly reason: string | null;
	readonly createdAt: string;
	readonly updatedAt: string;
	readonly work: { readonly id: string; readonly title: string; readonly status: string; readonly statusReason: string | null } | null;
	readonly allowedActions: readonly DecisionAnswerRequest["mode"][];
}

export interface DecisionCountersInfo {
	readonly pending: number;
	readonly submitted: number;
	readonly needsReview: number;
	readonly unresolved: number;
	readonly required: number;
}

export interface DecisionsPageData {
	readonly decisions: readonly DecisionInfo[];
	readonly counters: DecisionCountersInfo;
	readonly nextCursor: string | null;
}

export interface DecisionUpdatedData {
	readonly decision: DecisionInfo;
	readonly counters: DecisionCountersInfo;
}

export type NotificationMode = "inbox-only" | "all-replies";
export interface NotificationSettings {
	readonly mode: NotificationMode;
}
export interface ReplyNotification {
	readonly id: string;
	readonly conv: string;
	readonly title: string;
	readonly text: string;
	readonly workId?: string;
}

/**
 * Web onboarding todo 8 (improvement 423): a live event (conv "*") naming every provider with an account that must sign in again.
 * Each event replaces the one notice and an empty list clears it; state.snapshot carries the current one as accountsAttention.
 * Never a token, an e-mail address or an organization name.
 */
export const ACCOUNTS_ATTENTION = "accounts.attention";
export interface AccountsAttentionData {
	readonly providers: readonly { readonly id: string; readonly name: string; readonly state: "needs_attention" }[];
}

/**
 * Bug 966: a live event (conv "*") without data: an account came, went or changed its place in the settings. A client that shows the
 * accounts or their usage reads them again (GET /api/usage, the accounts routes); the numbers are in those answers.
 */
export const ACCOUNTS_UPDATED = "accounts.updated";

/**
 * Bug 717: what became of an `input.text` the client numbered (`submissionId`). The gateway answers it as `input.receipt` to the socket
 * it came from, before the engine is asked for anything. "done": a command that stores no message; "held": the security check's card has it.
 */
export type TextReceipt = { readonly state: "stored"; readonly messageSeq: number } | { readonly state: "done" | "held" };

export type ClientMessage =
	| { type: "hello"; data: { client: string; version: string; capabilities?: { hostFileAttachments?: unknown; sendModes?: unknown; textReceipts?: unknown } } }
	| { type: "client.presence"; data: { visible: boolean } }
	| { type: "history.get"; conv: string; before?: number; after?: number; limit?: number }
	| { type: "conversation.create"; data: { title: string } }
	// mode (work 013ff0d3): Ultra send or Swarm send; a plain send has no mode key. Hub checks the value (src/message-references.ts sendMode).
	| { type: "input.text"; conv: string; data: { text: string; images?: string[]; references?: number[]; submissionId?: string; attachments?: string[]; mode?: unknown } }
	| { type: "input.action"; conv: string; data: ActionAnswerData }
	| { type: "input.interrupt"; conv: string; data: Record<string, never> }
	// open: open the agent conversation's next session right after the rotation; any other present value is refused.
	// force (work 6f7ef2d9): schedule a forced new session of main; never together with open.
	| { type: "conversation.rotate"; conv: string; open?: true; force?: true }
	| { type: "conversation.force.preview"; conv: string }
	| { type: "reminder.ack"; data: { id: string } }
	| { type: "question.notification.ack"; data: { id: string } }
	| { type: "reply.notification.ack"; data: { id: string } };

/** 294 C3: compatibility marker a new client sends with tool permission requests. It is not a credential. */
export const AGENT_TOOL_FEATURE = "agent-tool-permissions-v1";

/** 294 C3: the only answer body a tool purpose decision accepts (besides { cancelled: true }). */
export interface AgentToolGrantResponse {
	readonly toolGrant: { readonly choice: "allow" | "deny"; readonly proposalDigest: string };
}
