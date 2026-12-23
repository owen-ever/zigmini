import { createHash } from "node:crypto";
import type { Database } from "bun:sqlite";

export type AgentRequestState = "queued" | "running" | "waiting_peer" | "waiting_owner" | "result_preparing" |
	"completed" | "failed" | "interrupted" | "cancel_requested" | "cancelled" | "unresolved_delivery" | "version_conflict";
export type AgentDelivery = "queued" | "attempted" | "acknowledged" | "consumed" | "rejected" | "unknown";
export type AgentStageState = "awaiting_transfer_authority" | "ready" | "staging" | "staged" | "denied" | "cancelled" | "invalidated" | "unknown";
export interface CollaborationBinding {
	readonly convId: string;
	readonly agentId: string | null;
	readonly lifecycleEpoch: number;
	readonly inputId: string;
	readonly activationId: string | null;
	readonly sessionPath: string;
	readonly durableSessionId: string;
	readonly gatewayGeneration: string;
	readonly definitionSha: string;
	readonly ownerInputRevision: number;
	readonly readContinuationId?: string;
	/** Todo 23: the owner-answered stage this input continues (writable, unlike a read continuation); it keeps that stage usable across its own bind. */
	readonly stageContinuationId?: string;
}
export interface CollaborationTarget {
	readonly agentId: string;
	readonly convId: string;
	readonly lifecycleEpoch: number;
}
export interface AgentAccessView {
	readonly agentId: string;
	readonly lifecycleEpoch: number;
	readonly accessState: "open" | "blocked";
	readonly authorityEpoch: number;
	readonly policyRevision: number;
}
/** Synchronous providers run under the Store writer transaction, never across HTTP/helper waits. */
export type CollaborationGate = {
	readonly assertAccess: (tx: Database, source: CollaborationBinding, target: CollaborationTarget) => undefined;
	readonly assertSelectedExportEligible?: (tx: Database, receipt: AttachmentOrigin) => undefined;
	readonly assertTransferAuthority?: (tx: Database, stage: AgentArtifactStage) => undefined;
} & (
	| { readonly mode: "standalone" }
	| { readonly mode: "authority"; readonly access: (tx: Database, agentId: string) => AgentAccessView;
		readonly permissionOutcome?: (tx: Database, decisionId: string) => CollaborationPermissionOutcome | null }
);
export interface AgentRequestInput {
	readonly toolCallId: string;
	readonly targetAgentId: string;
	readonly kind: "task" | "question";
	readonly text: string;
	readonly files: readonly string[];
	readonly retryOf?: string;
}
export interface AgentRequest {
	readonly id: string;
	readonly rootId: string;
	readonly parentId: string | null;
	readonly requesterConv: string;
	readonly requesterAgent: string | null;
	readonly targetConv: string;
	readonly targetAgent: string;
	readonly requesterLifecycleEpoch: number;
	readonly targetLifecycleEpoch: number;
	readonly requesterAuthorityEpoch?: number;
	readonly recipientAuthorityEpoch?: number;
	readonly kind: AgentRequestInput["kind"];
	readonly payload: AgentRequestInput;
	readonly payloadSha: string;
	readonly submissionKey: string;
	readonly fingerprint: string;
	readonly state: AgentRequestState;
	readonly revision: number;
	readonly createdAt: string;
	readonly resultId: string | null;
	readonly cancelReason: string | null;
}
export interface AgentActivation {
	readonly id: string;
	readonly requestId: string;
	readonly direction: "request" | "reply" | "owner_answer";
	readonly ordinal: number;
	readonly inputId: string;
	readonly inputSeq: number;
	readonly targetConv: string;
	readonly binding: CollaborationBinding | null;
	readonly state: AgentDelivery;
	readonly revision: number;
	readonly consumedEntry: string | null;
	readonly quiesced: boolean;
}
export interface AgentReceipt {
	readonly requestId: string;
	readonly state: AgentRequestState;
	readonly revision: number;
}
/** A cancel receipt also reports the state of every descendant request after the cancel. */
export interface AgentCancelReceipt extends AgentReceipt {
	readonly children: readonly AgentReceipt[];
}
export interface AgentResultInput {
	readonly requestId: string;
	readonly expectedRevision: number;
	readonly toolCallId: string;
	readonly outcome: "completed" | "failed";
	readonly text: string;
	readonly artifacts: readonly string[];
}
export interface AgentResult {
	readonly id: string;
	readonly requestId: string;
	readonly activationId: string;
	readonly submissionKey: string;
	readonly payloadSha: string;
	readonly text: string;
	readonly outcome: "completed" | "failed";
	readonly manifest: readonly AgentArtifact[];
	readonly committedAt: string;
}
export interface AttachmentOrigin {
	readonly attachmentId: string;
	readonly sourceGrantId: string;
	readonly sourceGrantRevision: number;
	readonly originMessageSeq: number;
	readonly sourceConvId: string;
	readonly sourceRecipientId: string;
	readonly sourceConvEpoch: number;
	readonly sourceRecipientEpoch: number;
	readonly originalSha256: string;
	readonly bytes: number;
	readonly format: string;
	readonly name: string;
}
export type TransferAuthority =
	| { readonly kind: "owner_decision"; readonly decisionId: string; readonly decisionRevision: number; readonly submissionId: string; readonly scopeDigest: string; readonly transferId: string }
	| { readonly kind: "tool_policy"; readonly authorityId: string; readonly revision: number; readonly policyRevision: number; readonly authorityEpoch: number; readonly scopeDigest: string; readonly actionTicketId?: string };
export type StageSource =
	| { readonly kind: "agent_path"; readonly path: string; readonly sha256: string }
	| { readonly kind: "attachment"; readonly origin: AttachmentOrigin }
	| { readonly kind: "artifact"; readonly requestId: string; readonly artifactId: string; readonly grantId: string; readonly grantRevision: number; readonly sha256: string };
export interface AgentStageInput {
	readonly transferId?: string;
	readonly operationKey: string;
	readonly source: StageSource;
	readonly target: CollaborationTarget;
	readonly ownerPrincipalRef: string;
	readonly authority: TransferAuthority | null;
}
export interface AgentArtifactStage extends AgentStageInput {
	readonly transferId: string;
	readonly payloadSha: string;
	readonly scopeDigest: string;
	readonly sourceBinding: CollaborationBinding;
	readonly sourceAuthorityEpoch?: number;
	readonly targetAuthorityEpoch?: number;
	readonly originRequestId: string | null;
	readonly decisionId: string | null;
	readonly decisionRevision: number | null;
	readonly continuationId: string;
	readonly state: AgentStageState;
	readonly revision: number;
	readonly artifactId: string | null;
	readonly exportReceipt: AttachmentOrigin | null;
	readonly errorCode: string | null;
}
export interface ArtifactProvenance {
	readonly transferId: string | null;
	readonly originAttachment?: AttachmentOrigin;
	readonly sourceArtifactId?: string;
	readonly sourceArtifactGrantRevision?: number;
	readonly parentTransferId?: string;
	readonly transferAuthorityRef: TransferAuthority | null;
	readonly targetAgentId: string;
	readonly targetConvId: string;
	readonly targetLifecycleEpoch: number;
	readonly sourceInputId: string;
	readonly sourceActivationId: string | null;
	readonly requestId: string | null;
	readonly rootId: string | null;
	readonly producedBy?: { readonly requestId: string; readonly activationId: string; readonly producerConv: string };
	readonly inputArtifactIds?: readonly string[];
}
export interface AgentArtifact {
	readonly id: string;
	readonly producerConv: string;
	readonly requestId: string | null;
	readonly resultId?: string;
	readonly sha256: string;
	readonly bytes: number;
	readonly mediaType: string;
	readonly originalName: string;
	readonly sealedName: string;
	readonly state: "staged" | "committed" | "trashed";
	readonly lifecycleEpoch: number;
	readonly storageClass: "source_copy" | "scoped_document";
	readonly stageOperationKey: string;
	readonly stagePayloadSha: string;
	readonly provenance: ArtifactProvenance;
}
export interface ArtifactGrant {
	readonly grantId: string;
	readonly artifactId: string;
	readonly granteeConv: string;
	readonly requestId: string;
	readonly permission: "read" | "transfer";
	readonly revoked: boolean;
	readonly revision: number;
	readonly granteeLifecycleEpoch: number;
	readonly recipientAuthorityEpoch?: number;
}
export interface CollaborationPermissionOutcome {
	readonly decisionId: string;
	readonly decisionRevision: number;
	readonly outcome: "allowed" | "denied" | "cancelled";
	readonly logicalOperationId: string;
	readonly continuationId: string;
	readonly collaborationRequestId: string;
	readonly blockedActivationId: string;
	readonly originInputSeq: number;
	readonly lifecycleEpoch: number;
	readonly authorityEpoch: number;
	readonly policyRevision: number;
}
export type CollaborationIntent =
	| { readonly origin: "agent_collaboration"; readonly requestId: string; readonly activationId: string; readonly direction: AgentActivation["direction"]; readonly messageSeq: number }
	| { readonly origin: "collaboration_stage"; readonly transferId: string; readonly continuationId: string; readonly decisionRevision: number }
	| { readonly origin: "agent_tool_permission"; readonly outcome: CollaborationPermissionOutcome }
	| { readonly origin: "collaboration_artifact_read"; readonly holdId: string; readonly readOperationId: string; readonly continuationId: string; readonly reviewedScopeDigest: string };

export class CollaborationStoreError extends Error {
	constructor(readonly code: string, readonly status: 400 | 403 | 404 | 409 | 410 | 413 | 503 = 409) { super(code); }
}
export function collaborationDigest(value: unknown): string {
	// All callers provide named internal DTOs; recursively sort keys without semantic text normalization.
	const canonical = (input: unknown): unknown => {
		if (Array.isArray(input)) return input.map(canonical);
		if (typeof input !== "object" || input === null) return input;
		return Object.fromEntries(Object.entries(input).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
	};
	return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}
/**
 * Final request states, defined once: nothing re-runs them automatically and no later transition rewrites them.
 * unresolved_delivery is not final: only an evidence recheck resolves it, and it is never retried automatically.
 */
export const AGENT_REQUEST_FINAL_STATES = ["completed", "failed", "cancelled", "interrupted", "version_conflict"] as const satisfies readonly AgentRequestState[];
/** The final states as a SQL list literal for `state IN ...` / `state NOT IN ...`, including the partial unique index. */
export const AGENT_REQUEST_FINAL_SQL = `(${AGENT_REQUEST_FINAL_STATES.map(state => `'${state}'`).join(",")})`;
/** Every other state: the request still owes something. Named one by one, so SQLite looks each up in an index and skips the finished ones. */
const AGENT_REQUEST_OPEN_STATES: Readonly<Record<Exclude<AgentRequestState, (typeof AGENT_REQUEST_FINAL_STATES)[number]>, true>> = {
	queued: true, running: true, waiting_peer: true, waiting_owner: true, result_preparing: true, cancel_requested: true, unresolved_delivery: true,
};
export const AGENT_REQUEST_OPEN_SQL = `(${Object.keys(AGENT_REQUEST_OPEN_STATES).map(state => `'${state}'`).join(",")})`;
/** Definite authority refusals of a collaboration input before dispatch or of its result at the final publish: the request ends (never retried, never unknown). */
export const COLLABORATION_DEFINITE_REFUSALS: ReadonlySet<string> = new Set(["target_forbidden", "lifecycle_conflict", "agent_access_blocked",
	"authority_epoch_mismatch", "collaboration_security_review_required", "version_conflict", "permission_outcome_conflict"]);
export function agentRequestTerminal(state: AgentRequestState): boolean {
	return (AGENT_REQUEST_FINAL_STATES as readonly AgentRequestState[]).includes(state);
}
/** A final original that only an explicit main/operator retryOf may follow with a new request; completed is never retried. */
export function agentRequestRetryable(state: AgentRequestState): boolean {
	return agentRequestTerminal(state) && state !== "completed";
}
export function collaborationNever(value: never): never {
	throw new CollaborationStoreError("invalid_variant", 400);
}
export function collaborationStageDecision(decision: { readonly payload: unknown }): boolean {
	const payload = decision.payload;
	return typeof payload === "object" && payload !== null && "purpose" in payload && payload.purpose === "collaboration_attachment_transfer";
}
