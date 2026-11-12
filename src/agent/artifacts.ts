import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { MEDIA_MAX_BYTES } from "../media.ts";
import type { Store } from "../store.ts";
import { AgentContentError, AgentContentFiles, sourceName } from "./file-core.ts";
import type { ArtifactSecurityHold } from "../security-allow.ts";
import { CollaborationStoreError, collaborationNever, type AgentArtifact, type AgentArtifactStage, type CollaborationBinding, type CollaborationGate } from "./collaboration-types.ts";

export interface ArtifactBytes {
	readonly bytes: Uint8Array;
	readonly name: string;
	readonly mediaType: string;
}
export interface MaterializedArtifact {
	readonly artifactId: string;
	readonly requestId: string;
	readonly path: string;
	readonly name: string;
	readonly sha256: string;
	readonly bytes: number;
	readonly origin: "collaboration-copy";
}
type ArtifactRead = { readonly requestId: string; readonly artifactId: string; readonly readOperationId: string };

function digest(bytes: Uint8Array): string { return createHash("sha256").update(bytes).digest("hex"); }

/** A byte provider consumes a claimed server stage, never a model-supplied grant or host path. */
export type StageBytes = (stage: AgentArtifactStage) => Promise<ArtifactBytes>;

/** Store owns authority and lineage. This service owns immutable bytes, not a second grant ledger. */
export class AgentArtifacts {
	constructor(private readonly files: AgentContentFiles, private readonly store: Store, private readonly gate: CollaborationGate) {}

	private artifact(id: string): AgentArtifact {
		const artifact = this.store.agentArtifact(id);
		if (!artifact) throw new CollaborationStoreError("artifact_not_found", 404);
		if (artifact.state === "trashed") throw new CollaborationStoreError("artifact_revoked", 410);
		return artifact;
	}

	private checkBytes(artifact: Pick<AgentArtifact, "bytes" | "sha256">, bytes: Uint8Array): void {
		if (bytes.byteLength !== artifact.bytes || digest(bytes) !== artifact.sha256) throw new CollaborationStoreError("artifact_digest_conflict");
	}

	private pathStage(stage: AgentArtifactStage): void {
		switch (stage.source.kind) {
			case "attachment": case "artifact": return;
			case "agent_path": break;
			default: return collaborationNever(stage.source);
		}
		const parts = stage.source.path.split(/[\\/]/);
		if (parts.some(part => part === ".." || part === ".collaboration" || part === ".file-trash" || part === ".trash") ||
			stage.source.path.includes("\0")) throw new CollaborationStoreError("managed_artifact_path", 403);
		if (stage.sourceBinding.agentId !== null && (parts[0] !== "source" && parts[0] !== "outputs")) throw new CollaborationStoreError("agent_path_forbidden", 403);
	}

	/**
	 * The caller supplies the real trusted transport/export port. Absent providers are errors in the caller,
	 * not a successful placeholder here. Claim precedes all provider IO; seal rechecks the same grant and epochs.
	 */
	async stage(transferId: string, provide: StageBytes): Promise<AgentArtifact> {
		const saved = this.store.agentStage(transferId);
		if (!saved) throw new CollaborationStoreError("stage_not_found", 404);
		this.pathStage(saved);
		if (saved.state === "staged" && saved.artifactId !== null) return this.artifact(saved.artifactId);
		const stage = this.store.claimAgentStage(transferId, saved.revision, this.gate);
		try {
			let supplied: ArtifactBytes;
			let expected: string;
			let expectedBytes: number | undefined;
			switch (stage.source.kind) {
				case "agent_path":
					supplied = await provide(stage);
					expected = stage.source.sha256;
					break;
				case "attachment":
					supplied = await provide(stage);
					expected = stage.source.origin.originalSha256;
					expectedBytes = stage.source.origin.bytes;
					break;
				case "artifact": {
					const original = this.artifact(stage.source.artifactId);
					expected = stage.source.sha256;
					supplied = { bytes: this.readGranted({ requestId: stage.source.requestId, artifactId: original.id, readOperationId: randomUUID() }, stage.sourceBinding),
						name: original.originalName, mediaType: original.mediaType };
					break;
				}
				default: return collaborationNever(stage.source);
			}
			const bytes = Buffer.from(supplied.bytes);
			if (digest(bytes) !== expected || (expectedBytes !== undefined && bytes.byteLength !== expectedBytes)) throw new CollaborationStoreError("artifact_digest_conflict");
			const sealed = this.seal([{ ...supplied, bytes }])[0];
			if (!sealed) throw new CollaborationStoreError("artifact_missing");
			return this.store.sealAgentStage({ transferId, expectedRevision: stage.revision, ...sealed }, this.gate);
		} catch (error) {
			// A provider or publication may have crossed an external IO boundary. Never replay it as ready.
			const current = this.store.agentStage(transferId);
			if (current?.state === "staging") this.store.markAgentStageUnknown(transferId, current.revision);
			throw error;
		}
	}

	private seal(input: readonly ArtifactBytes[]) {
		if (input.length > 10 || input.reduce((sum, file) => sum + file.bytes.byteLength, 0) > 100 * 1024 * 1024) throw new CollaborationStoreError("result_too_large", 413);
		// Validate the complete operation before creating its first file.
		const batch = input.map(file => {
			if (file.bytes.byteLength > MEDIA_MAX_BYTES) throw new CollaborationStoreError("result_too_large", 413);
			return { ...file, name: sourceName(file.name), bytes: Buffer.from(file.bytes) };
		});
		return batch.map(file => {
			const sealed = this.files.publish({ directory: [".collaboration", "artifacts"], name: randomUUID(), bytes: file.bytes, immutable: true, exact: true });
			const readback = this.files.read([".collaboration", "artifacts", sealed.name]);
			this.checkBytes(sealed, readback);
			return { sha256: sealed.sha256, bytes: sealed.bytes, name: file.name, mediaType: file.mediaType, sealedName: sealed.name };
		});
	}

	/** T4's coherent snapshot consumer supplies bytes; this method never reads a mutable outputs path. */
	prepareResult(input: { readonly requestId: string; readonly expectedRevision: number; readonly files: readonly ArtifactBytes[] }, binding: CollaborationBinding): readonly AgentArtifact[] {
		if (!isDeepStrictEqual(this.store.agentBinding(binding.convId), binding)) throw new CollaborationStoreError("binding_conflict");
		const files = this.seal(input.files);
		return this.store.prepareAgentResult({ requestId: input.requestId, expectedRevision: input.expectedRevision, files }, binding);
	}

	readGranted(input: ArtifactRead, binding: CollaborationBinding): Buffer {
		const artifact = this.artifact(input.artifactId);
		const reader = this.store.beginAgentArtifactRead(input, binding, this.gate);
		try {
			const bytes = this.files.read([".collaboration", "artifacts", artifact.sealedName]);
			this.checkBytes(artifact, bytes);
			this.store.claimAgentArtifactReadRelease(reader.readId, binding, this.gate);
			return bytes;
		} finally {
			this.store.settleAgentArtifactReader(reader.readId, { helperStopped: true, leaseReleased: true });
		}
	}

	/** `decide` sees the verified bytes before any release; a decision that does not release claims nothing. */
	async readReviewed<T>(input: ArtifactRead, binding: CollaborationBinding,
		decide: (artifact: AgentArtifact, bytes: Buffer, readId: string) => Promise<{ readonly release: boolean; readonly value: T }>): Promise<T> {
		const artifact = this.artifact(input.artifactId);
		const reader = this.store.beginAgentArtifactRead(input, binding, this.gate);
		try {
			const bytes = this.files.read([".collaboration", "artifacts", artifact.sealedName]);
			this.checkBytes(artifact, bytes);
			const decision = await decide(artifact, bytes, reader.readId);
			if (decision.release) this.store.claimAgentArtifactReadRelease(reader.readId, binding, this.gate);
			return decision.value;
		} finally {
			this.store.settleAgentArtifactReader(reader.readId, { helperStopped: true, leaseReleased: true });
		}
	}

	/** The owner-allowed continuation releases exactly the reviewed representation, once. */
	async releaseHeld<T>(hold: ArtifactSecurityHold, binding: CollaborationBinding,
		present: (artifact: AgentArtifact, bytes: Buffer) => Promise<{ readonly sha256: string; readonly value: T }>): Promise<T> {
		const artifact = this.artifact(hold.resourceRef.artifactId);
		const bytes = this.files.read([".collaboration", "artifacts", artifact.sealedName]);
		this.checkBytes(artifact, bytes);
		const shown = await present(artifact, bytes);
		if (artifact.sha256 !== hold.resourceRef.originalSha256 || shown.sha256 !== hold.representation.sha256) throw new CollaborationStoreError("artifact_review_stale");
		this.store.claimArtifactRelease({ holdId: hold.id, expectedRevision: hold.revision, representation: hold.representation }, binding, this.gate);
		const claimed = this.store.artifactSecurityHold(hold.id);
		if (!claimed?.continuation.targetBinding) throw new CollaborationStoreError("artifact_delivery_conflict");
		this.store.recordArtifactDelivery({ holdId: hold.id, dispatchReceiptId: claimed.continuation.dispatchReceiptId,
			releaseReceiptId: claimed.continuation.releaseReceiptId, state: "released" }, claimed.continuation.targetBinding);
		return shown.value;
	}

	/** Only committed ordinary copies enter knowledge. Scoped files remain outside lists and clone inputs. */
	importSource(input: ArtifactRead, binding: CollaborationBinding): MaterializedArtifact | null {
		const artifact = this.artifact(input.artifactId);
		if (artifact.requestId !== input.requestId || artifact.state !== "committed") throw new CollaborationStoreError("artifact_unbound");
		if (artifact.storageClass === "scoped_document") return null;
		if (binding.agentId === null) throw new CollaborationStoreError("source_recipient_required", 403);
		const bytes = this.readGranted(input, binding);
		const saved = this.files.publish({ directory: [binding.agentId, "knowledge", "source"],
			name: `${input.requestId.slice(0, 8)}--${artifact.originalName}`, bytes, immutable: false });
		const manifest: MaterializedArtifact = { artifactId: artifact.id, requestId: input.requestId, path: `source/${saved.name}`,
			name: saved.name, sha256: saved.sha256, bytes: saved.bytes, origin: "collaboration-copy" };
		this.store.appendEvent(binding.convId, "agent.collaboration.materialized", { ...manifest, fileIdentity: saved.fileIdentity });
		return manifest;
	}

	trash(artifactId: string): AgentArtifact {
		const tombstone = this.store.trashAgentArtifact(artifactId);
		try {
			this.files.trash(tombstone.sealedName);
		} catch (error) {
			// A retry after the physical rename must match the original immutable bytes in Trash.
			if (!(error instanceof AgentContentError) || error.errno !== 2) throw error;
			this.checkBytes(tombstone, this.files.read([".collaboration", "trash", tombstone.sealedName]));
		}
		return tombstone;
	}
}
