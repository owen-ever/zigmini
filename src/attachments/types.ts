import type { Database } from "bun:sqlite";

export type AttachmentFormat = "html" | "md" | "txt" | "pdf";
export type AttachmentReadMode = "text" | "native-document" | "pages" | "ocr";
export type AttachmentState = "snapshotting" | "sealed" | "preparing" | "ready" | "bound" | "discarded" | "error" | "revoked";
export type AttachmentEncoding = "utf-8" | "utf-16le" | "utf-16be" | "euc-kr" | "cp949";
export interface AttachmentRecipient {
	readonly kind: "main" | "agent";
	readonly id: string;
	readonly epoch: number;
}
export interface AttachmentScope {
	readonly ownerPrincipal: string;
	readonly draftId: string;
	readonly convId: string;
	readonly convEpoch: number;
	readonly recipient: AttachmentRecipient;
}
export interface AttachmentManifest {
	readonly attachmentId: string;
	readonly expectedRevision: number;
	readonly preparationRevision: number;
	readonly originalSha256: string;
	readonly representationSha256: string;
}
/** Frozen attachmentAdmission DTO; full existing message data is a separate argument. */
export interface AttachmentAdmission extends AttachmentScope {
	readonly submissionId: string;
	readonly requestDigest: string;
	readonly inspectedTextSha256: string;
	readonly text: string;
	readonly attachments: readonly AttachmentManifest[];
}
export interface AttachmentMetadata {
	readonly id: string;
	readonly grantId: string;
	readonly name: string;
	readonly format: AttachmentFormat;
	readonly bytes: number;
	readonly sha256: string;
	readonly readMode: AttachmentReadMode;
	readonly pageCount?: number;
	/** Client frames only. Read from this grant's row when sent; never stored in the message. */
	readonly grantRevoked?: boolean;
}
export interface AttachmentAccepted {
	readonly convId: string;
	readonly submissionId: string;
	readonly messageSeq: number;
	readonly pendingDispatchSeq: number;
	readonly attachments: readonly AttachmentMetadata[];
}
export interface AttachmentCAS {
	readonly expectedRevision: number;
	readonly jobGeneration: string;
}
export interface AttachmentJob {
	readonly attachmentId: string;
	readonly state: AttachmentState;
	readonly revision: number;
	readonly jobGeneration: string;
	readonly preparationRevision: number;
}
export interface AttachmentPreparation {
	readonly originalSha256: string;
	readonly preparationRevision: number;
	readonly representationSha256: string;
	readonly inspectedTextSha256: string;
	readonly readMode: AttachmentReadMode;
	readonly pageCount?: number;
}
export interface AttachmentSelection {
	readonly scope: AttachmentScope;
	readonly operationId: string;
	readonly entryIdentity: Readonly<Record<string, unknown>>;
	readonly sourceIdentity: Readonly<Record<string, unknown>>;
	readonly name: string;
	readonly format: AttachmentFormat;
	readonly bytes: number;
	readonly jobGeneration: string;
}
/** Structurally compatible with confirmed 292 AttachmentOrigin, not an authority token. */
export interface SelectedAttachmentExport {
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
export interface AttachmentCurrent {
	readonly convEpoch: number;
	readonly recipient: AttachmentRecipient;
	readonly ownerActive: boolean;
	/** An agent recipient's 294 access view (src/agent/tool-permissions.ts access); omitted for main, which has no 294 authority. */
	readonly authority?: { readonly epoch: number; readonly accessState: "open" | "blocked"; readonly policyRevision: number };
}
/** Trusted internal adapters, never model/client DTOs. All calls are synchronous on the writer connection.
 * current reads the existing lifecycle/identity ledger; no attachment-owned lifecycle counter exists.
 * original checks the sealed descriptor bytes, not source_identity_json or the original host pathname.
 * inspect enforces the existing text security guard against the exact admission + preparation digests.
 */
export interface AttachmentGate {
	readonly current: (tx: Database, scope: AttachmentScope) => AttachmentCurrent;
	readonly original: (tx: Database, attachmentId: string) => { readonly bytes: number; readonly sha256: string } | null;
	readonly inspect: (tx: Database, admission: AttachmentAdmission, preparations: readonly AttachmentPreparation[]) => undefined;
}
export type AttachmentErrorCode =
	| "invalid_attachment_input" | "attachment_not_found" | "attachment_scope_mismatch" | "attachment_owner_inactive"
	| "attachment_cas_conflict" | "attachment_not_ready" | "attachment_already_bound" | "attachment_manifest_conflict"
	| "attachment_original_unavailable" | "operation_conflict" | "submission_conflict" | "request_digest_mismatch"
	| "staging_quota_exceeded" | "too_many_attachments" | "attachment_reference_unavailable" | "attachment_revoked"
	| "attachment_busy" | "attachment_tombstoned" | "attachment_provider_invalid" | "attachment_transaction_required"
	| "agent_access_blocked" | "authority_epoch_mismatch";
export class AttachmentStoreError extends Error {
	constructor(readonly code: AttachmentErrorCode, readonly status = 409) { super(code); this.name = "AttachmentStoreError"; }
}
