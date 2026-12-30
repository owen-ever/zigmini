import type {
	ArtifactReviewInfo, DecisionAnswerRequest, DecisionCountersInfo, DecisionInfo, DecisionResponse,
	DecisionsPageData, DecisionUpdatedData,
} from "../src/protocol.ts";
import type { ArtifactReviewSummary } from "../src/security-allow.ts";

type AnswerMode = DecisionAnswerRequest["mode"];
type Answer = DecisionResponse | { readonly cancelled: true };
type DraftReference = {
	readonly revision: number;
	readonly mode: AnswerMode;
	readonly response: Answer | null;
};
type Draft = DraftReference & { readonly submissionId: string };

/** Mutable state owned by the browser's inbox reducer. */
export interface Inbox {
	readonly details: Map<string, DecisionInfo>;
	items: Map<string, DecisionInfo>;
	readonly revisions: Map<string, number>;
	counters: DecisionCountersInfo | null;
	counterEpoch: number;
	nextCursor: string | null;
	loaded: boolean;
	readonly inflight: Map<string, "ws" | "http">;
	readonly decisionIdsByAction: Map<string, string>;
	readonly drafts: Map<string, Draft>;
	readonly references: Map<string, DraftReference>;
	readonly reviewRequired: Set<string>;
	touched: Set<string> | null;
	readonly detailLoads: Map<string, number>;
	detailGeneration: number;
	readonly detailFailures: Set<string>;
}

type UpdateResult = { readonly changed: boolean; readonly removed: boolean };
type DetailResult = {
	readonly accepted: boolean;
	readonly changed: boolean;
	readonly reason: "stale" | "mismatch" | null;
};
type ComposeResult =
	| { readonly ok: true; readonly response: DecisionResponse }
	| { readonly ok: false; readonly reason: "incomplete" | "unsupported"; readonly questionId?: string };

/** HTTP bodies are inspected structurally, not parsed into full DecisionInfo values. */
type ResponseRecord = Readonly<Record<string, unknown>>;
type AnswerResult =
	| { readonly kind: "accepted"; readonly decision: { readonly id: string } }
	| { readonly kind: "conflict" | "rejected"; readonly decision: object | null; readonly error: string | null }
	| { readonly kind: "gone"; readonly error: string | null }
	| { readonly kind: "unavailable"; readonly status: number; readonly error: string | null };

export const INBOX_PAGE: 50;
export function createInbox(): Inbox;
export function isUnresolved(decision: DecisionInfo): boolean;
export function askedWork(decision: Pick<DecisionInfo, "workId" | "payload">): string | null;
export function applyDecision(inbox: Inbox, decision: DecisionInfo): UpdateResult;
export function applyDetail(inbox: Inbox, decision: DecisionInfo): UpdateResult;
export function applyUpdate(inbox: Inbox, update: DecisionUpdatedData): UpdateResult;
export function beginPageReset(inbox: Inbox): number;
export function applyPage(
	inbox: Inbox, page: DecisionsPageData,
	options?: { readonly reset?: boolean; readonly counterEpoch?: number },
): void;
export function sortedDecisions(inbox: Inbox): DecisionInfo[];
export function badgeCount(counters: DecisionCountersInfo | null | undefined): number;
export function originalActionId(decision: DecisionInfo): string;
export function decisionById(inbox: Inbox, id: string): DecisionInfo | null;
export function decisionForAction(inbox: Inbox, actionId: string): DecisionInfo | null;
export function decisionForCard(
	inbox: Inbox, action: { readonly actionId: string; readonly decisionId?: string | null },
): DecisionInfo | null;
export function pruneDetails(inbox: Inbox, referencedIds: ReadonlySet<string>): void;
export function actionMatchesDecision(action: ResponseRecord, decision: DecisionInfo): boolean;
export function submitKey(decision: DecisionInfo | null | undefined, actionId: string, inbox?: Inbox): string;
export function beginSubmit(inbox: Inbox, key: string, via: "ws" | "http"): boolean;
export function endSubmit(inbox: Inbox, key: string): boolean;
export function isSubmitting(inbox: Inbox, decision: DecisionInfo): boolean;
export function dropSocketSubmissions(inbox: Inbox): void;
export function endSocketSubmit(inbox: Inbox, decision: DecisionInfo): boolean;
export function endSocketActionSubmit(inbox: Inbox, decision: DecisionInfo | null | undefined, actionId: string): boolean;
export function forgetDecision(inbox: Inbox, id: string): void;
export function beginDetailGeneration(inbox: Inbox, generation: number): boolean;
export function beginDetailLoad(inbox: Inbox, id: string, generation: number): boolean;
export function finishDetailLoad(
	inbox: Inbox, id: string, generation: number, decision: DecisionInfo | null | undefined,
): DetailResult;
export function failDetailLoad(inbox: Inbox, id: string, generation: number): boolean;
export function presentation(decision: DecisionInfo): {
	readonly kind: "terminal" | "submitted" | "live" | "resume" | "permission" | "recheck" | "security" | "artifact-review";
	readonly mode: AnswerMode | null;
	readonly form: boolean;
	readonly recheck: boolean;
	readonly terminal: boolean;
};
export function dismissMode(decision: DecisionInfo): "hide" | "cancel";
export function canDismiss(decision: DecisionInfo): boolean;
export const DISMISS_TEXT: Readonly<Record<"hide" | "cancel", { readonly prompt: string; readonly confirm: string }>>;
export interface QuestionParts {
	readonly header: string;
	readonly text: string;
	readonly hints: string;
}
export function questionParts(q: ResponseRecord): QuestionParts;
export function questionTitle(q: ResponseRecord): string;
export function questionInputLock(q: unknown, given: unknown): { readonly choices: boolean; readonly text: boolean };
export function originalChoices(decision: DecisionInfo): ReadonlyArray<{
	readonly title: string;
	/** Only for a question method: the parts its card draws, with the question text as Markdown. */
	readonly parts?: QuestionParts;
	readonly options: ReadonlyArray<{ readonly label: string; readonly description: string }>;
}>;
export function composeResponse(decision: DecisionInfo, form?: ResponseRecord): ComposeResult;
export function buildRequest(
	inbox: Inbox, decision: DecisionInfo,
	...args:
		| [mode: "answer", response: Answer, newId?: () => string]
		| [mode: "resume", response: DecisionResponse, newId?: () => string]
		| [mode: "request_permission" | "recheck", response: undefined, newId?: () => string]
): DecisionAnswerRequest | null;
export function interpretAnswerResponse(status: number, body: unknown): AnswerResult;
/** 294 C3: the answer of a tool card (grant, action, migration) carries the owner client headers. */
export function ownerAnswerRequired(decision: unknown): boolean;
/** f93e1399: the human tool names, the migration card (C9) and the permission search of the agent editor. */
export const TOOL_MIGRATION_PURPOSE: "agent_tool_migration";
export function toolMigrationPayload(decision: unknown): Record<string, unknown> | null;
export function isToolMigration(decision: unknown): boolean;
export function isToolCard(decision: unknown): boolean;
export function toolCardTitle(decision: unknown): string | null;
export function toolDisplayName(name: unknown): string;
export function toolAbout(name: unknown): string;
export function toolAliases(name: unknown): string[];
export function operationDescription(toolKey: unknown, operation: unknown): string;
export function resourceLabel(resource: unknown): string | null;
export function resourcesText(resources: unknown): string;
export type ToolMigrationChoice = "allow" | "deny";
export interface ToolMigrationItemView {
	readonly id: string;
	readonly label: string;
	readonly tools: string;
	readonly internalNames: string[];
	readonly resources: string;
	readonly source: string;
	readonly recorded: ToolMigrationChoice | null;
	readonly recordedLabel: string;
}
export function toolMigrationChoices(decision: unknown): Record<string, ToolMigrationChoice> | null;
export function toolMigrationView(decision: unknown, options?: { readonly agentName?: (id: string) => string }): {
	readonly title: string;
	readonly note: string;
	readonly rows: { readonly key: string; readonly label: string; readonly value: string }[];
	readonly labels: { readonly tools: string; readonly resources: string; readonly source: string };
	readonly items: ToolMigrationItemView[];
	readonly choices: { readonly choice: ToolMigrationChoice; readonly label: string; readonly cls: string }[];
	readonly submitLabel: string;
	readonly cancelLabel: string;
};
export function composeToolMigrationResponse(decision: unknown, form?: { readonly items?: unknown }):
	| { readonly ok: true; readonly response: { readonly toolMigration: { readonly proposalDigest: string; readonly items: Record<string, ToolMigrationChoice> } } }
	| { readonly ok: false; readonly reason: "incomplete" | "unsupported" };
export function toolMigrationOutcome(decision: unknown): "allowed" | "denied" | "cancelled" | null;
export function toolMigrationOutcomeText(decision: unknown): string | null;
export interface ToolCatalogRow {
	readonly toolName: string;
	readonly operations: string[];
	readonly tool: string;
	readonly about: string;
	readonly granted: boolean;
}
export function searchToolCatalog(catalog: unknown, query: unknown): ToolCatalogRow[];
export function noteConflict(inbox: Inbox, decision: DecisionInfo, latest: DecisionInfo | null | undefined): void;
export function reference(inbox: Inbox, decision: DecisionInfo): DraftReference | null;
export function isReviewRequired(inbox: Inbox, id: string): boolean;
export function confirmLatest(inbox: Inbox, id: string): boolean;
export function clearReference(inbox: Inbox, id: string): void;
export function speechTextForTurn(
	turn: ResponseRecord | null | undefined,
	lastText: string | null | undefined,
	textAt: (seq: number) => string | null | undefined,
): string | null;
export function waitReason(decision: DecisionInfo): string;
export function sourceContext(payload: unknown): { seq: number; role: "user" | "assistant"; text: string }[];
export const STATUS_LABELS: Readonly<Record<"pending" | "needs_review" | "submitted", string>>;
export const BINDING_LABELS: Readonly<Record<DecisionInfo["bindingState"], string>>;
export const WORK_STATUS_LABELS: Readonly<Record<
	"submitted" | "running" | "waiting" | "waiting_input" | "completed" | "failed" | "cancelled" | "unknown", string
>>;
export const ROUTE_LABELS: Readonly<Record<NonNullable<DecisionInfo["answerRoute"]>, string>>;

/** Artifact review holds (agent-collaboration-292 owner gap): the owner card of a held files.read and its owner calls. */
export const ARTIFACT_REVIEW_PURPOSE: "collaboration_artifact_review";
export const ARTIFACT_HOLDS_PATH: "/api/agent-collaboration/holds";
type ReviewChoice = "allow" | "deny";
export function artifactReview(decision: Partial<DecisionInfo> | null | undefined): ArtifactReviewInfo | null;
export function isArtifactReview(decision: Partial<DecisionInfo> | null | undefined): boolean;
export function reviewFindingsText(summary: ArtifactReviewSummary | null | undefined): string;
export function reviewUnscannedText(summary: ArtifactReviewSummary | null | undefined): string | null;
export function reviewOutcomeText(review: { readonly state: string; readonly resumeState?: string | null }): string | null;
export function artifactReviewView(decision: DecisionInfo, options?: { readonly agentName?: (id: string) => string; readonly mainName?: string }): {
	readonly holdId: string;
	readonly revision: number;
	readonly state: ArtifactReviewInfo["state"];
	readonly resumeState: ArtifactReviewInfo["resumeState"];
	readonly title: string;
	readonly chip: string | null;
	readonly rows: ReadonlyArray<{ readonly key: "agent" | "file" | "part" | "findings"; readonly label: string; readonly value: string }>;
	readonly warning: string | null;
	readonly question: string | null;
	readonly outcome: string | null;
	readonly pending: boolean;
	readonly choices: ReadonlyArray<{ readonly choice: ReviewChoice; readonly label: string; readonly cls: "ok" | "danger" }>;
} | null;
export function artifactReviewRequest(decision: DecisionInfo, choice: ReviewChoice, newId?: () => string): {
	readonly method: "POST"; readonly path: string; readonly headers: Readonly<Record<string, string>>; readonly body: string;
} | null;
export function artifactReviewOutcome(status: number, body: unknown): {
	readonly ok: boolean;
	readonly kind: "allowed" | "denied" | "cancelled" | "network" | "unavailable" | "owner" | "gone" | "conflict" | "failed";
	readonly revision: number | null;
	readonly resumeState: string | null;
	readonly line: string | null;
};
