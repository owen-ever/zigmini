import { createSecretKey, randomBytes, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Hub } from "../hub.ts";
import type { Store } from "../store.ts";
import { CollaborationStoreError, collaborationDigest, type CollaborationBinding } from "./collaboration-types.ts";
import { parseManagedCallIdentity, sameManagedCallIdentity, verifyManagedCall,
	type ManagedCallIdentity, type ManagedCallRequest } from "./managed-call.ts";

export const collaborationRecord = (value: unknown): value is Record<string, unknown> =>
	value !== null && typeof value === "object" && !Array.isArray(value);
export const collaborationText = (value: unknown): value is string => typeof value === "string" && value.length > 0;
export type CollaborationLifecycle = {
	readonly bind: (conv: string, inputId: string) => Promise<void>;
	readonly retire: (conv?: string) => void;
};
type Session = {
	readonly lease: NonNullable<ReturnType<Hub["collaborationSession"]>>;
	readonly identity: ManagedCallIdentity;
	readonly binding: CollaborationBinding;
	readonly secret: ReturnType<typeof createSecretKey>;
	readonly nonces: Set<string>;
};
const reject: (code: string) => never = code => { throw new CollaborationStoreError(code, 403); };

/** Gateway-owned secrets and nonce claims share the same lifetime as the actual Hub session lease. */
export class CollaborationSessions {
	private readonly sessions = new Map<string, Session>();
	constructor(private readonly hub: Hub, private readonly store: Store) {}
	retire(conv?: string): void {
		if (conv === undefined) this.sessions.clear();
		else this.sessions.delete(conv);
	}
	assertCurrent(session: Session): void {
		if (this.sessions.get(session.binding.convId) !== session || !session.lease.current() ||
			!isDeepStrictEqual(this.store.agentBinding(session.binding.convId), session.binding)) reject("binding_mismatch");
	}
	async bind(conv: string, inputId: string): Promise<void> {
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
			inputId, activationId: null, sessionPath: lease.sessionPath, durableSessionId: lease.durableId,
			gatewayGeneration: lease.generation, definitionSha: runtime.definitionSha, ownerInputRevision: lease.ownerInputRevision,
		});
		const identity = parseManagedCallIdentity({
			role: lease.agentId === null ? "main" : "agent", agentId: lease.agentId, convId: conv,
			convEpoch: lease.convEpoch, lifecycleEpoch: binding.lifecycleEpoch,
			sessionPath: lease.sessionPath, durableSessionId: lease.durableId, sessionIncarnation: lease.incarnation,
			gatewayGeneration: lease.generation, inputId, activationId: null, toolCallId: "binding", logicalCallId: "binding",
		});
		const bytes = randomBytes(32);
		const session: Session = { lease, identity, binding, secret: createSecretKey(bytes), nonces: new Set() };
		const bound = await lease.rpc("extension_request", { name: "zgw.agent_collaboration_bind",
			data: { identity, binding, secret: bytes.toString("hex"), requestId: null, rootId: null, inputEvidence: "client_entry" } });
		bytes.fill(0);
		if (!lease.current() || !collaborationRecord(bound) || !this.matchesBase(bound, identity)) reject("native_binding_unavailable");
		this.store.recordAgentBinding(binding);
		this.sessions.set(conv, session);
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
			session.lease.rpc("get_state"), session.lease.rpc("get_entries"),
		]);
		this.assertCurrent(session);
		if (!this.listed(listed, session.lease) || !collaborationRecord(native) ||
			!this.matchesBase(native, session.identity) || native.consumed !== true ||
			!collaborationRecord(state) || state.sessionId !== session.identity.durableSessionId ||
			state.sessionFile !== session.identity.sessionPath) return reject("native_binding_mismatch");
		// Follow the actual active branch to the last consumed input. Tool names/ordinals come from native entries.
		if (!collaborationRecord(transcript) || !Array.isArray(transcript.entries) || !collaborationText(transcript.leafId)) return reject("native_invocation_missing");
		const entries = new Map(transcript.entries.filter(collaborationRecord).filter(e => collaborationText(e.id)).map(e => [e.id, e]));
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
		return { verified, binding: session.binding, operationKey, operationId, assertCurrent: () => this.assertCurrent(session) };
	}
}
