import { createSecretKey, randomBytes, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Hub } from "../hub.ts";
import type { Store } from "../store.ts";
import type { ArtifactSecurityHold } from "../security-allow.ts";
import { OmoCommandError } from "../omo/client.ts";
import { readBackward } from "../omo/session-entries.ts";
import { CollaborationStoreError, collaborationDigest, type CollaborationBinding, type AgentRequest, type CollaborationGate, type CollaborationPermissionOutcome, type AgentActivation } from "./collaboration-types.ts";
import { parseManagedCallIdentity, sameManagedCallIdentity, verifyManagedCall,
	type ManagedCallIdentity, type ManagedCallRequest } from "./managed-call.ts";

export const collaborationRecord = (value: unknown): value is Record<string, unknown> =>
	value !== null && typeof value === "object" && !Array.isArray(value);
export const collaborationText = (value: unknown): value is string => typeof value === "string" && value.length > 0;
export type CollaborationLifecycle = {
	readonly bind: (conv: string, inputId: string, dispatch?: CollaborationDispatch) => Promise<void>;
	readonly gate: (request?: AgentRequest) => CollaborationGate;
	/** Null when the outcome ended a parked request instead of continuing it (Q1). */
	readonly permission: (outcome: CollaborationPermissionOutcome) => AgentActivation | null;
	/** Todo 23 (Q2): allocates an owner-answered stage's one continuation; null until its outcome is final and its asking turn settled. */
	readonly stage: (transferId: string) => { readonly conv: string; readonly activation: AgentActivation | null } | null;
	/** Supplied only by the actual registered document/owner adapter; absence is not authority. */
	readonly artifactRead: (hold: ArtifactSecurityHold) => CollaborationGate;
	/** G19: copies the result files of a consumed reply into the receiving agent's knowledge, once (AgentArtifacts.materializeReply). */
	readonly materialize: (activationId: string) => void;
	/** With `inputs`, only a session bound for one of those inputs is retired (a newer input's session stays). */
	readonly retire: (conv?: string, inputs?: ReadonlySet<string>) => void;
};
export type CollaborationDispatch = {
	readonly activationId: string | null;
	readonly requestId: string | null;
	readonly rootId: string | null;
	readonly read?: { readonly continuationId: string; readonly arguments: ArtifactSecurityHold["readArguments"] };
	readonly stage?: { readonly continuationId: string };
	readonly claim: (binding: CollaborationBinding) => void;
};
type Session = {
	readonly lease: NonNullable<ReturnType<Hub["collaborationSession"]>>;
	readonly identity: ManagedCallIdentity;
	readonly binding: CollaborationBinding;
	readonly requestId: string | null;
	readonly rootId: string | null;
	readonly secret: ReturnType<typeof createSecretKey>;
	readonly nonces: Set<string>;
};

const reject: (code: string) => never = code => { throw new CollaborationStoreError(code, 403); };

/**
 * Bug 714: the entries from the newest page's leaf back to the last user message on its branch, read in pages from the end.
 * A call check needs only that stretch, so a history over the engine's one-answer bound is never asked for whole. Null when
 * the lease ended during the read or the session reported no leaf.
 */
export async function collaborationBranch(lease: Pick<Session["lease"], "rpc" | "sessionId" | "current">): Promise<{ leafId: string; entries: Map<string, Record<string, unknown>> } | null> {
	const entries = new Map<string, Record<string, unknown>>();
	let leafId: string | null | undefined;
	const read = await readBackward<unknown>({ command: <T>(type: string, params?: Record<string, unknown>) => lease.rpc(type, params) as Promise<T> },
		lease.sessionId, (page, leaf) => {
			if (leafId === undefined) leafId = leaf;
			for (const entry of page) if (collaborationRecord(entry) && collaborationText(entry.id)) entries.set(entry.id, entry);
			// A parent that is not read yet is on an older page; the walk is whole once it meets a user message or the first entry.
			const seen = new Set<string>();
			for (let cursor: unknown = leafId; collaborationText(cursor) && !seen.has(cursor);) {
				seen.add(cursor);
				const entry = entries.get(cursor);
				if (!entry) return false;
				if (entry.type === "message" && collaborationRecord(entry.message) && entry.message.role === "user") return true;
				cursor = entry.parentId;
			}
			return true;
		}, lease.current, Number.MAX_SAFE_INTEGER);
	return read === null || !collaborationText(leafId) ? null : { leafId, entries };
}

/** Gateway-owned secrets and nonce claims share the same lifetime as the actual Hub session lease. */
export class CollaborationSessions {
	private readonly sessions = new Map<string, Session>();
	constructor(private readonly hub: Pick<Hub, "collaborationSession">, private readonly store: Store) {}
	retire(conv?: string, inputs?: ReadonlySet<string>): void {
		if (conv !== undefined && inputs !== undefined && !inputs.has(this.sessions.get(conv)?.binding.inputId ?? "")) return;
		if (conv === undefined) this.sessions.clear();
		else this.sessions.delete(conv);
	}
	assertCurrent(session: Session): void {
		if (this.sessions.get(session.binding.convId) !== session || !session.lease.current() ||
			!isDeepStrictEqual(this.store.agentBinding(session.binding.convId), session.binding)) reject("binding_mismatch");
	}
	async bind(conv: string, inputId: string, dispatch?: CollaborationDispatch): Promise<void> {
		this.retire(conv);
		const lease = this.hub.collaborationSession(conv);
		if (!lease) throw new CollaborationStoreError("collaboration_session_unavailable", 503);
		const [state, runtime, listed] = await Promise.all([
			lease.rpc("get_state"), lease.rpc("extension_request", { name: "zgw.agent_collaboration_runtime" }),
			lease.rpc("list_sessions", { include_all: true, include_workers: true }),
		]);
		if (!lease.current() || !collaborationRecord(state) || state.sessionId !== lease.durableId ||
			state.sessionFile !== lease.sessionPath || !collaborationRecord(runtime) ||
			!collaborationText(runtime.definitionSha) || !collaborationText(runtime.fingerprint) ||
			!this.listed(listed, lease)) reject("native_binding_unavailable");
		const binding: CollaborationBinding = Object.freeze({
			convId: conv, agentId: lease.agentId, lifecycleEpoch: lease.agentId === null ? 1 : this.store.ensureAgentLifecycle(lease.agentId),
			inputId, activationId: dispatch?.activationId ?? null, sessionPath: lease.sessionPath, durableSessionId: lease.durableId,
			gatewayGeneration: lease.generation, definitionSha: runtime.definitionSha, ownerInputRevision: lease.ownerInputRevision,
			...(dispatch?.read ? { readContinuationId: dispatch.read.continuationId } : {}),
			...(dispatch?.stage ? { stageContinuationId: dispatch.stage.continuationId } : {}),
		});
		const identity = parseManagedCallIdentity({
			role: lease.agentId === null ? "main" : "agent", agentId: lease.agentId, convId: conv,
			convEpoch: lease.convEpoch, lifecycleEpoch: binding.lifecycleEpoch,
			sessionPath: lease.sessionPath, durableSessionId: lease.durableId, sessionIncarnation: lease.incarnation,
			gatewayGeneration: lease.generation, inputId, activationId: binding.activationId, toolCallId: "binding", logicalCallId: "binding",
		});
		const bytes = randomBytes(32);
		const session: Session = { lease, identity, binding, requestId: dispatch?.requestId ?? null, rootId: dispatch?.rootId ?? null,
			secret: createSecretKey(bytes), nonces: new Set() };
		const reservationId = dispatch ? randomUUID() : undefined;
		let reserved = false;
		try {
			const bound = await lease.rpc("extension_request", { name: "zgw.agent_collaboration_bind",
				data: { identity, binding, secret: bytes.toString("hex"), requestId: session.requestId, rootId: session.rootId, inputEvidence: "client_entry",
					...(reservationId ? { reservationId } : {}), ...(dispatch?.read ? { read: { operation: "read", ...dispatch.read.arguments } } : {}) } })
				.catch((error: unknown) => {
					// The runtime applied another definition after the handshake read: a definite refusal, never unknown delivery.
					if (error instanceof OmoCommandError && error.code === "version_conflict") throw new CollaborationStoreError("version_conflict", 409);
					throw error;
				});
			reserved = reservationId !== undefined;
			if (!lease.current() || !collaborationRecord(bound) || !this.matchesBase(bound, identity)) reject("native_binding_unavailable");
			if (dispatch) dispatch.claim(binding);
			else this.store.recordAgentBinding(binding);
			if (reservationId) {
				const armed = await lease.rpc("extension_request", { name: "zgw.agent_collaboration_reservation",
					data: { action: "arm", reservationId, identity } });
				if (!lease.current() || !collaborationRecord(armed) || armed.inputId !== inputId || armed.state !== "armed") reject("native_binding_unavailable");
			}
			this.sessions.set(conv, session);
		} catch (error) {
			// A callback can throw after committing. Query Store evidence rather than trusting callback completion.
			const activation = binding.activationId === null ? null : this.store.getAgentActivation(binding.activationId);
			const read = binding.readContinuationId === undefined ? null : this.store.nextArtifactReadInput(conv)?.hold;
			const unclaimed = activation ? activation.state === "queued" && activation.binding === null && activation.inputId === inputId :
				binding.stageContinuationId !== undefined ? this.store.nextStageInput(conv)?.stage.continuationId === binding.stageContinuationId :
				read?.continuation.id === binding.readContinuationId && read?.continuation.state === "queued" &&
					read.continuation.targetBinding === null && read.continuation.dispatchReceiptId === null;
			if (reservationId && reserved && unclaimed) {
				const released = await lease.rpc("extension_request", { name: "zgw.agent_collaboration_reservation",
					data: { action: "release", reservationId, identity } });
				if (!collaborationRecord(released) || released.inputId !== inputId || released.state !== "released") reject("native_binding_unavailable");
			}
			throw error;
		} finally { bytes.fill(0); }
	}
	private listed(value: unknown, lease: Session["lease"]): boolean {
		return collaborationRecord(value) && Array.isArray(value.sessions) && value.sessions.some((row: unknown) =>
			collaborationRecord(row) && row.sessionId === lease.sessionId && row.sessionPath === lease.sessionPath && row.status === "open");
	}
	private matchesBase(value: Record<string, unknown>, identity: ManagedCallIdentity): boolean {
		return Object.entries(identity).every(([key, field]) => value[key] === field);
	}
	async authenticate(request: ManagedCallRequest & { readonly proof: unknown; readonly logicalPayload: unknown }) {
		if (!collaborationRecord(request.proof)) return reject("invalid_proof");
		const selector = parseManagedCallIdentity(request.proof.identity);
		const session = this.sessions.get(selector.convId);
		if (!session) return reject("binding_mismatch");
		this.assertCurrent(session);
		const [listed, native, state, transcript] = await Promise.all([
			session.lease.rpc("list_sessions", { include_all: true, include_workers: true }),
			session.lease.rpc("extension_request", { name: "zgw.agent_collaboration_identity" }),
			session.lease.rpc("get_state"), collaborationBranch(session.lease),
		]);
		this.assertCurrent(session);
		if (!this.listed(listed, session.lease) || !collaborationRecord(native) ||
			!this.matchesBase(native, session.identity) || native.consumed !== true ||
			!collaborationRecord(state) || state.sessionId !== session.identity.durableSessionId ||
			state.sessionFile !== session.identity.sessionPath) return reject("native_binding_mismatch");
		// Follow the actual active branch to the last consumed input. Tool names/ordinals come from native entries.
		if (!transcript) return reject("native_invocation_missing");
		const entries = transcript.entries;
		const seen = new Set<string>();
		let cursor: unknown = transcript.leafId, logical: string | undefined, anchored = false;
		while (collaborationText(cursor) && !seen.has(cursor)) {
			seen.add(cursor);
			const entry = entries.get(cursor);
			if (!entry || !collaborationText(entry.id)) break;
			const message = entry.message;
			if (entry.type === "message" && collaborationRecord(message)) {
				if (message.role === "user") {
					anchored = message.clientInputId === session.identity.inputId && native.inputEntryId === entry.id;
					break;
				}
				if (message.role === "assistant" && Array.isArray(message.content)) {
					const ordinal = message.content.findIndex((part: unknown) => collaborationRecord(part) &&
						part.type === "toolCall" && part.id === selector.toolCallId &&
						part.name === `zgw_agent_${request.operation.split(".")[0]}`);
					if (ordinal >= 0 && logical === undefined) logical = JSON.stringify([session.identity.durableSessionId, entry.id, ordinal]);
				}
			}
			cursor = entry.parentId;
		}
		if (!anchored || !logical) return reject("native_invocation_missing");
		const identity = parseManagedCallIdentity({ ...session.identity, toolCallId: selector.toolCallId, logicalCallId: logical });
		const verified = verifyManagedCall(request, candidate => {
			this.assertCurrent(session);
			if (!sameManagedCallIdentity(candidate, identity)) return null;
			return { identity, secret: session.secret, claimNonce: nonce => {
				this.assertCurrent(session);
				if (session.nonces.has(nonce)) return false;
				session.nonces.add(nonce); return true;
			} };
		});
		// Preserve the accepted native submission key. A rotated alias is unknown, never a fresh execution.
		const operationKey = JSON.stringify([identity.durableSessionId, identity.toolCallId, request.operation]);
		const payloadSha = collaborationDigest(request.logicalPayload);
		const mappings = this.store.eventsAfter(identity.convId, 0).filter(event => event.type === "agent.collaboration.call" && collaborationRecord(event.data));
		const prior = mappings.find(event => collaborationRecord(event.data) && event.data.logicalCallId === logical && event.data.operation === request.operation);
		const wire = mappings.find(event => collaborationRecord(event.data) && event.data.operationKey === operationKey);
		if (wire && (!collaborationRecord(wire.data) || wire.data.logicalCallId !== logical)) throw new CollaborationStoreError("logical_call_unknown");
		if (prior && collaborationRecord(prior.data) && prior.data.payloadSha !== payloadSha) throw new CollaborationStoreError("submission_conflict");
		if (prior && (!collaborationRecord(prior.data) || prior.data.operationKey !== operationKey ||
			prior.data.inputId !== identity.inputId || prior.data.incarnation !== identity.sessionIncarnation)) {
			throw new CollaborationStoreError("logical_call_unknown");
		}
		let operationId: string;
		if (prior) {
			if (!collaborationRecord(prior.data) || !collaborationText(prior.data.operationId)) throw new CollaborationStoreError("logical_call_unknown");
			operationId = prior.data.operationId;
		} else operationId = randomUUID();
		if (!prior) this.store.appendEvent(identity.convId, "agent.collaboration.call", {
			logicalCallId: logical, operation: request.operation, operationKey, operationId, payloadSha, inputId: identity.inputId, incarnation: identity.sessionIncarnation,
		});
		return { verified, binding: session.binding, requestId: session.requestId, rootId: session.rootId,
			operationKey, operationId, assertCurrent: () => this.assertCurrent(session) };
	}
}
