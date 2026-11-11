import { createHash, createHmac, timingSafeEqual, type KeyObject } from "node:crypto";

/** Authenticated call identity, not a file grant, owner credential or action authority. */
export interface ManagedCallIdentity {
	readonly role: "main" | "agent";
	readonly agentId: string | null;
	readonly convId: string;
	readonly convEpoch: number;
	readonly lifecycleEpoch: number;
	readonly sessionPath: string;
	readonly durableSessionId: string;
	readonly sessionIncarnation: string;
	readonly gatewayGeneration: string;
	readonly inputId: string;
	readonly toolCallId: string;
	readonly logicalCallId: string;
	readonly activationId: string | null;
}

export interface ManagedCallRequest {
	readonly method: string;
	/** Exact origin-form request target, including the query string. */
	readonly route: string;
	readonly operation: string;
	/** Exact transmitted bytes, not a reparsed JSON object. */
	readonly body: Uint8Array;
}

export interface ManagedCallProof {
	readonly version: 1;
	readonly identity: ManagedCallIdentity;
	readonly nonce: string;
	readonly bodySha256: string;
	readonly mac: string;
}

export interface ManagedCallBinding {
	readonly identity: ManagedCallIdentity;
	/** Provisioned only through the gateway-controlled native bind/handshake. */
	readonly secret: KeyObject;
	/** Atomic, synchronous claim. Retain claims until this native binding is retired. */
	claimNonce(nonce: string): boolean;
}

/**
 * Resolve a CURRENT Hub/native binding and its stored logical-call mapping.
 * The argument is an untrusted selector, never a binding to copy back.
 * Returning null rejects retired/foreign instances or an unproven post-rotation mapping.
 * Resolve and claim must not yield; retirement must serialize on the same owner.
 */
export type ManagedCallBindingResolver = (identity: ManagedCallIdentity) => ManagedCallBinding | null;

const verified = Symbol("VerifiedManagedCall");
export interface VerifiedManagedCall extends ManagedCallIdentity, ManagedCallRequest {
	readonly [verified]: true;
	readonly nonce: string;
	readonly bodySha256: string;
}

export class ManagedCallError extends Error {
	constructor(readonly code: "invalid_proof" | "binding_mismatch" | "invalid_mac" | "nonce_reused" | "native_context_mismatch") {
		super(code);
		this.name = "ManagedCallError";
	}
}

const IDENTITY_KEYS = [
	"role", "agentId", "convId", "convEpoch", "lifecycleEpoch", "sessionPath", "durableSessionId",
	"sessionIncarnation", "gatewayGeneration", "inputId", "toolCallId", "logicalCallId", "activationId",
] as const;
const HEX256 = /^[a-f0-9]{64}$/;
const record = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0;
const epoch = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Parse once at the wire boundary; retain no caller-owned identity object. */
export function parseManagedCallIdentity(value: unknown): ManagedCallIdentity {
	if (!record(value) || Object.keys(value).length !== IDENTITY_KEYS.length ||
		!IDENTITY_KEYS.every(key => Object.hasOwn(value, key))) throw new ManagedCallError("invalid_proof");
	const { role, agentId, convId, convEpoch, lifecycleEpoch, sessionPath, durableSessionId,
		sessionIncarnation, gatewayGeneration, inputId, toolCallId, logicalCallId, activationId } = value;
	if (!(agentId === null || text(agentId))) throw new ManagedCallError("invalid_proof");
	switch (role) {
		case "main": if (agentId !== null) throw new ManagedCallError("invalid_proof"); break;
		case "agent": if (agentId === null) throw new ManagedCallError("invalid_proof"); break;
		default: throw new ManagedCallError("invalid_proof");
	}
	if (!text(convId) || !epoch(convEpoch) || !epoch(lifecycleEpoch) || !text(sessionPath) ||
		!text(durableSessionId) || !text(sessionIncarnation) || !text(gatewayGeneration) ||
		!text(inputId) || !text(toolCallId) || !text(logicalCallId) ||
		!(activationId === null || text(activationId))) throw new ManagedCallError("invalid_proof");
	return Object.freeze({ role, agentId, convId, convEpoch, lifecycleEpoch, sessionPath, durableSessionId,
		sessionIncarnation, gatewayGeneration, inputId, toolCallId, logicalCallId, activationId });
}

export function sameManagedCallIdentity(left: ManagedCallIdentity, right: ManagedCallIdentity): boolean {
	return IDENTITY_KEYS.every(key => left[key] === right[key]);
}

export function managedCallBodyDigest(body: Uint8Array): string {
	return createHash("sha256").update(body).digest("hex");
}

/** One canonical signing implementation, shared by bridge and gateway. */
export function managedCallSignature(
	binding: Pick<ManagedCallBinding, "identity" | "secret">,
	request: ManagedCallRequest,
	content: Pick<ManagedCallProof, "nonce" | "bodySha256">,
): string {
	if (!/^[A-Z]+$/.test(request.method) || !request.route.startsWith("/") || request.route.startsWith("//") ||
		/[\r\n#]/.test(request.route) || !text(request.operation) ||
		!HEX256.test(content.nonce) || !HEX256.test(content.bodySha256)) throw new ManagedCallError("invalid_proof");
	if (binding.secret.type !== "secret" || binding.secret.symmetricKeySize !== 32) throw new ManagedCallError("invalid_proof");
	const message = JSON.stringify(["zigmini.managed-call", 1, IDENTITY_KEYS.map(key => binding.identity[key]),
		request.method, request.route, request.operation, content.bodySha256, content.nonce]);
	return createHmac("sha256", binding.secret).update(message).digest("hex");
}

/**
 * Synchronous authentication and one-use claim. The result is a snapshot only:
 * consumers still recheck binding/revisions at their final commit/content release.
 */
export function verifyManagedCall(
	request: ManagedCallRequest & { readonly proof: unknown },
	bindingResolver: ManagedCallBindingResolver,
): VerifiedManagedCall {
	const proof = request.proof;
	if (!record(proof) || Object.keys(proof).length !== 5 || proof.version !== 1 ||
		typeof proof.nonce !== "string" || !HEX256.test(proof.nonce) ||
		typeof proof.bodySha256 !== "string" || !HEX256.test(proof.bodySha256) ||
		typeof proof.mac !== "string" || !HEX256.test(proof.mac)) throw new ManagedCallError("invalid_proof");
	const identity = parseManagedCallIdentity(proof.identity);
	const binding = bindingResolver(identity);
	if (binding === null || !sameManagedCallIdentity(identity, binding.identity)) throw new ManagedCallError("binding_mismatch");
	const bodySha256 = managedCallBodyDigest(request.body);
	if (bodySha256 !== proof.bodySha256) throw new ManagedCallError("invalid_mac");
	const content = { nonce: proof.nonce, bodySha256 };
	const mac = managedCallSignature(binding, request, content);
	if (!timingSafeEqual(Buffer.from(mac, "hex"), Buffer.from(proof.mac, "hex"))) throw new ManagedCallError("invalid_mac");
	if (!binding.claimNonce(proof.nonce)) throw new ManagedCallError("nonce_reused");
	return Object.freeze({ ...identity, method: request.method, route: request.route, operation: request.operation,
		body: Uint8Array.from(request.body), nonce: proof.nonce, bodySha256, [verified]: true as const });
}
