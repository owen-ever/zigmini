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

/**
 * Todo 24: one collaboration leftover the operator may move to the product trash (`.collaboration/trash/`). `keep` is why it must
 * stay (a running or unknown owner, a live grant, reader, transfer or hold, a live publish); null means deletable. A sealed file
 * a DB row names is an "artifact" (key = artifact id); "seal" is a sealed file no live row names (a failed DB commit, a crash, or a
 * tombstone whose move did not happen); "pending" a publish's temporary file; "workspace" a request-private work folder; "receipt"
 * a snapshot receipt folder. `identity` is the contentIdentity seen by this scan.
 */
export interface CleanupItem {
	readonly kind: "artifact" | "seal" | "pending" | "workspace" | "receipt";
	readonly key: string;
	readonly parts: readonly string[];
	readonly identity: string;
	readonly bytes: number | null;
	readonly keep: string | null;
}

function text(value: unknown, key: string): string | undefined {
	return typeof value === "object" && value !== null && typeof (value as Record<string, unknown>)[key] === "string" ? (value as Record<string, string>)[key] : undefined;
}

function digest(bytes: Uint8Array): string { return createHash("sha256").update(bytes).digest("hex"); }

/** The manifest of a stored `agent.collaboration.materialized` record (its file identity stays in the record). */
function recordedCopy(data: unknown): MaterializedArtifact {
	const { fileIdentity: _identity, ...manifest } = data as MaterializedArtifact & { readonly fileIdentity: string };
	return manifest;
}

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

	/**
	 * Only committed ordinary copies enter knowledge. Scoped files remain outside lists and clone inputs. G19: one copy per artifact and
	 * receiving conversation. A repeat returns the recorded copy (even one the owner deleted since) and writes nothing; the bytes are read
	 * under the receiver's own grant before the claim, so a refused read claims nothing. A taken name gets the next free number.
	 */
	importSource(input: ArtifactRead, binding: CollaborationBinding): MaterializedArtifact | null {
		const artifact = this.artifact(input.artifactId);
		if (artifact.requestId !== input.requestId || artifact.state !== "committed") throw new CollaborationStoreError("artifact_unbound");
		if (artifact.storageClass === "scoped_document") return null;
		if (binding.agentId === null) throw new CollaborationStoreError("source_recipient_required", 403);
		const prior = this.store.agentMaterialization(binding.convId, artifact.id);
		if (prior.state === "materialized") return recordedCopy(prior.data);
		if (prior.state === "unfinished") return null;
		const bytes = this.readGranted(input, binding);
		if (!this.store.claimAgentMaterialization(binding.convId, artifact.id)) return null;
		const saved = this.files.publish({ directory: [binding.agentId, "knowledge", "source"],
			name: `${input.requestId.slice(0, 8)}--${artifact.originalName}`, bytes, immutable: false });
		const manifest: MaterializedArtifact = { artifactId: artifact.id, requestId: input.requestId, path: `source/${saved.name}`,
			name: saved.name, sha256: saved.sha256, bytes: saved.bytes, origin: "collaboration-copy" };
		this.store.appendEvent(binding.convId, "agent.collaboration.materialized", { ...manifest, fileIdentity: saved.fileIdentity });
		return manifest;
	}

	/**
	 * G19: the result files of a reply the receiving agent's run has consumed, copied once into that agent's knowledge under the
	 * reply's own binding. Main (no knowledge folder) and a reply whose consumption is not proven get nothing. A file the grant, the
	 * descriptor checks or the sealed digest refuse is not copied; its refusal is recorded on the receiving conversation.
	 */
	materializeReply(activationId: string): MaterializedArtifact[] {
		const activation = this.store.getAgentActivation(activationId);
		const binding = activation?.binding;
		if (!activation || !binding || activation.direction !== "reply" || activation.state !== "consumed" || binding.agentId === null) return [];
		const request = this.store.getAgentRequest(activation.requestId);
		const result = request?.resultId ? this.store.agentResult(request.resultId) : null;
		if (!request || !result) return [];
		return result.manifest.flatMap(item => {
			try {
				const copy = this.importSource({ requestId: request.id, artifactId: item.id, readOperationId: `materialize:${activation.id}:${item.id}` }, binding);
				return copy ? [copy] : [];
			} catch (error) {
				if (!(error instanceof CollaborationStoreError) && !(error instanceof AgentContentError)) throw error;
				this.store.appendEvent(binding.convId, "agent.collaboration.materialize_refused", { requestId: request.id, artifactId: item.id, activationId, code: error.code });
				return [];
			}
		});
	}

	private list(parts: readonly string[]) {
		try { return this.files.list(parts); }
		catch (error) { if (error instanceof AgentContentError && error.errno === 2) return []; throw error; }
	}

	/** A receipt file's JSON; undefined when it is missing or unreadable (the receipt is then unknown, never deletable). */
	private receipt(parts: readonly string[]): unknown {
		try { return JSON.parse(this.files.read(parts).toString("utf8")); }
		catch (error) { if (error instanceof SyntaxError || error instanceof AgentContentError) return undefined; throw error; }
	}

	/**
	 * Todo 24 (PV-28): every collaboration leftover with the reason it must stay. Read only: the Store's rules decide a request's or an
	 * artifact's end, a pending file is live while its publish holds the kernel lock, and a sealed file no row names is kept while a
	 * snapshot whose request is not over may still name it. Items of an open request are its normal working files and are not listed.
	 */
	cleanupItems(): CleanupItem[] {
		const items: CleanupItem[] = [];
		const referenced = new Map<string, string | null>();
		let snapshotOpen = false;
		for (const entry of this.list([".collaboration", "snapshots"])) {
			if (entry.kind !== "directory") continue;
			const parts = [".collaboration", "snapshots", entry.name];
			const complete = this.receipt([...parts, "complete.json"]);
			const requestId = text(complete, "requestId") ?? text(this.receipt([...parts, "claim.json"]), "requestId");
			const keep = requestId === undefined ? "receipt_unknown" : this.store.agentRequestKeep(requestId);
			const listed = (complete as { files?: unknown } | null | undefined)?.files;
			const files = Array.isArray(listed) ? listed : null;
			// A claim with no request ID comes from an older bridge, which no longer runs: a replay of it ends as snapshot_unknown and never
			// names a sealed file, so only a claim of a request that is not over may still name one.
			if (files === null) snapshotOpen ||= requestId !== undefined && keep !== null;
			else for (const file of files) { const sealedName = text(file, "sealedName"); if (sealedName !== undefined) referenced.set(sealedName, keep); }
			if (keep !== "request_open") items.push({ kind: "receipt", key: parts.join("/"), parts, identity: entry.identity, bytes: null, keep });
		}
		for (const agent of this.list([".collaboration", "work"])) {
			if (agent.kind !== "directory") continue;
			for (const epoch of this.list([".collaboration", "work", agent.name])) {
				if (epoch.kind !== "directory") continue;
				for (const request of this.list([".collaboration", "work", agent.name, epoch.name])) {
					if (request.kind !== "directory") continue;
					const parts = [".collaboration", "work", agent.name, epoch.name, request.name];
					const keep = this.store.agentRequestKeep(request.name);
					if (keep !== "request_open") items.push({ kind: "workspace", key: parts.join("/"), parts, identity: request.identity, bytes: null, keep });
				}
			}
		}
		const rows = new Map(this.store.agentArtifactCleanupRows().map(row => [row.artifactId, row]));
		const seen = new Set<string>();
		for (const entry of this.list([".collaboration", "artifacts"])) {
			if (entry.kind !== "file") continue;
			const parts = [".collaboration", "artifacts", entry.name], bytes = Number(entry.size);
			if (entry.name.startsWith(".pending-")) {
				items.push({ kind: "pending", key: parts.join("/"), parts, identity: entry.identity, bytes, keep: this.files.locked(parts) ? "publish_active" : null });
				continue;
			}
			const artifact = this.store.agentArtifactBySealedName(entry.name);
			if (artifact && artifact.state !== "trashed") {
				const row = rows.get(artifact.id);
				if (row) { seen.add(row.artifactId); items.push({ kind: "artifact", key: row.artifactId, parts, identity: entry.identity, bytes, keep: row.keep }); }
				continue;
			}
			const keep = artifact ? (bytes === artifact.bytes ? null : "file_changed")
				: referenced.has(entry.name) ? referenced.get(entry.name) ?? null : snapshotOpen ? "snapshot_open" : null;
			if (keep !== "request_open") items.push({ kind: "seal", key: parts.join("/"), parts, identity: entry.identity, bytes, keep });
		}
		for (const row of rows.values()) {
			if (!seen.has(row.artifactId)) items.push({ kind: "artifact", key: row.artifactId, parts: [".collaboration", "artifacts", row.sealedName], identity: "", bytes: row.bytes, keep: row.keep ?? "file_missing" });
		}
		return items;
	}

	/**
	 * Todo 24: moves one operator-selected leftover to `.collaboration/trash/`. It is classified again first, so a reader, grant,
	 * transfer, hold or snapshot that appeared after the scan keeps it, and it must still be the entry the scan described: a replaced
	 * path, or a sealed file whose bytes no longer match its row, is refused. A pending file moves only while this call holds its lock.
	 */
	trashCleanup(key: string, identity: string): void {
		const item = this.cleanupItems().find(candidate => candidate.key === key);
		// An artifact the listing leaves out (an open request or a live grant keeps it) meets the Store's same rule, which refuses it.
		if (!item && this.store.agentArtifact(key)) { this.trash(key, identity); return; }
		if (!item) throw new CollaborationStoreError("no_longer_a_candidate", 409);
		if (item.identity === "" || item.identity !== identity) throw new AgentContentError("file_changed", 409);
		if (item.keep !== null) throw new CollaborationStoreError(item.keep, 409);
		if (item.kind === "artifact") { this.trash(item.key, identity); return; }
		const tombstone = item.kind === "seal" ? this.store.agentArtifactBySealedName(item.parts[2]!) : null;
		if (tombstone) this.checkBytes(tombstone, this.files.read(item.parts));
		const to = item.parts[1] === "artifacts" ? [".collaboration", "trash", ...item.parts.slice(2)] : [".collaboration", "trash", ...item.parts.slice(1)];
		this.files.move({ from: item.parts, to, kind: item.kind === "workspace" || item.kind === "receipt" ? "directory" : "file", expected: identity, unlocked: item.kind === "pending" });
	}

	/**
	 * Explicit Trash of one artifact. Before the tombstone is written the sealed file must still hold the row's bytes, and it moves only
	 * while it is the file `identity` names (todo 24). A retry after the move finds the tombstone and checks the bytes in the trash.
	 */
	trash(artifactId: string, identity: string): AgentArtifact {
		const artifact = this.store.agentArtifact(artifactId);
		if (!artifact) throw new CollaborationStoreError("artifact_not_found", 404);
		if (artifact.state !== "trashed") this.checkBytes(artifact, this.files.read([".collaboration", "artifacts", artifact.sealedName]));
		const tombstone = this.store.trashAgentArtifact(artifactId);
		try {
			this.files.trash(tombstone.sealedName, identity);
		} catch (error) {
			// A retry after the physical rename must match the original immutable bytes in Trash.
			if (!(error instanceof AgentContentError) || error.errno !== 2) throw error;
			this.checkBytes(tombstone, this.files.read([".collaboration", "trash", tombstone.sealedName]));
		}
		return tombstone;
	}
}
