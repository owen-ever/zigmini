import type { KeyObject } from "node:crypto";
import {
	ManagedCallError, managedCallBodyDigest, managedCallSignature, parseManagedCallIdentity, sameManagedCallIdentity,
	type ManagedCallIdentity, type ManagedCallProof, type ManagedCallRequest,
} from "../../src/agent/managed-call.ts";

/** Structural SDK port; getters on the real native context enforce runner retirement. */
export interface ManagedNativeContext {
	readonly sessionManager: {
		getSessionId(): string;
		getSessionFile(): string | undefined;
	};
	readonly signal?: AbortSignal;
}

/**
 * Private adapter state, NEVER tool parameters, sessionContext metadata or log data.
 * The trusted bind pins the native manager object and execution identity. Input/tool/
 * logical-call IDs come from the host's actual invocation and operation ledger.
 * Provisioning/Hub identity RPC and retirement wiring are owned by the consumer.
 */
export interface ManagedCallContext {
	readonly native: ManagedNativeContext;
	readonly nativeInstance: ManagedNativeContext["sessionManager"];
	readonly identity: ManagedCallIdentity;
	readonly secret: KeyObject;
	/** Current trusted execution identity; null after retirement/cancel/settle. */
	currentIdentity(): ManagedCallIdentity | null;
}

export function buildManagedCallProof(
	context: ManagedCallContext,
	request: ManagedCallRequest & { readonly nonce: string },
): ManagedCallProof {
	// Access the guarded native getter on EVERY call, including retries.
	const manager = context.native.sessionManager;
	const identity = parseManagedCallIdentity(context.identity);
	if (manager !== context.nativeInstance || manager.getSessionId() !== identity.durableSessionId ||
		manager.getSessionFile() !== identity.sessionPath || context.native.signal?.aborted)
		throw new ManagedCallError("native_context_mismatch");
	const current = context.currentIdentity();
	if (current === null || !sameManagedCallIdentity(identity, current)) throw new ManagedCallError("binding_mismatch");
	const content = { nonce: request.nonce, bodySha256: managedCallBodyDigest(request.body) };
	const mac = managedCallSignature({ identity, secret: context.secret }, request, content);
	return Object.freeze({ version: 1, identity, ...content, mac });
}
