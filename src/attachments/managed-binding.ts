import { createSecretKey, randomBytes, randomUUID, type KeyObject } from "node:crypto";
import {
	sameManagedCallIdentity, type ManagedCallBinding, type ManagedCallBindingResolver, type ManagedCallIdentity,
	type VerifiedManagedCall,
} from "../agent/managed-call.ts";
import type { StoredEvent } from "../store.ts";

export interface ManagedSession {
	readonly role: "main" | "agent";
	readonly agentId: string | null;
	readonly convId: string;
	readonly convEpoch: number;
	readonly lifecycleEpoch: number;
	readonly sessionPath: string;
	readonly durableSessionId: string;
}
interface Live {
	readonly session: ManagedSession;
	readonly incarnation: string;
	readonly secret: KeyObject;
	readonly live: () => boolean;
	readonly nonces: Set<string>;
	inputId: string | null;
	inputSeq: number | null;
}
interface InputLedger {
	getEvent(seq: number): StoredEvent | null;
	mainInputConsumed(input: StoredEvent): boolean;
}
const NONCE_LIMIT = 65_536;
export const attachmentReadCall = (toolCallId: string) => `attachment-read:${toolCallId}`;
export const attachmentDocumentCall = (toolCallId: string) => `attachment-document:${toolCallId}`;

/**
 * Gateway custody of per-session secrets and call nonces. Each bind rotates the secret, so a
 * reconnect, rotation or gateway restart can never reuse an earlier incarnation's proof.
 */
export class ManagedBindings {
	readonly generation = randomUUID();
	private readonly byConv = new Map<string, Live>();
	constructor(private readonly inputs: InputLedger) {}

	bind(session: ManagedSession, live: () => boolean): { secret: string; identity: Omit<ManagedCallIdentity, "inputId" | "toolCallId" | "logicalCallId"> } {
		const raw = randomBytes(32), incarnation = randomUUID();
		this.byConv.set(session.convId, { session, incarnation, secret: createSecretKey(raw), live, nonces: new Set(), inputId: null, inputSeq: null });
		return { secret: raw.toString("hex"), identity: { ...session, sessionIncarnation: incarnation, gatewayGeneration: this.generation, activationId: null } };
	}
	setInput(convId: string, incarnation: string, inputId: string, inputSeq: number): void {
		const record = this.byConv.get(convId);
		if (record?.incarnation !== incarnation) return;
		record.inputId = inputId;
		record.inputSeq = inputSeq;
	}
	retire(convId: string): void { this.byConv.delete(convId); }

	private expected(record: Live, identity: ManagedCallIdentity): ManagedCallIdentity | null {
		const document = identity.logicalCallId === attachmentDocumentCall(identity.toolCallId);
		if (!record.live() || record.inputId === null || record.inputSeq === null || identity.inputId !== record.inputId ||
			(!document && identity.logicalCallId !== attachmentReadCall(identity.toolCallId))) return null;
		const input = this.inputs.getEvent(record.inputSeq);
		// The engine resolves a document before the consumed event reaches the gateway; the input is still this session's admitted one.
		if (input === null || (!document && !this.inputs.mainInputConsumed(input))) return null;
		return { ...record.session, sessionIncarnation: record.incarnation, gatewayGeneration: this.generation,
			inputId: record.inputId, toolCallId: identity.toolCallId, logicalCallId: identity.logicalCallId, activationId: null };
	}
	readonly resolver: ManagedCallBindingResolver = (identity): ManagedCallBinding | null => {
		const record = this.byConv.get(identity.convId);
		if (!record) return null;
		const expected = this.expected(record, identity);
		if (!expected) return null;
		return { identity: expected, secret: record.secret, claimNonce: nonce => {
			if (record.nonces.has(nonce) || record.nonces.size >= NONCE_LIMIT) return false;
			record.nonces.add(nonce);
			return true;
		} };
	};
	/** Final check before content release: a newer input or rebind makes this call stale. */
	isCurrent(call: VerifiedManagedCall): boolean {
		const record = this.byConv.get(call.convId);
		const expected = record && this.expected(record, call);
		return !!expected && sameManagedCallIdentity(expected, call);
	}
}
