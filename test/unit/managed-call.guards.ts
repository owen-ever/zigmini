import { expect } from "bun:test";
import { createSecretKey, randomBytes } from "node:crypto";
import { join } from "node:path";
import type * as Gateway from "../../src/agent/managed-call.ts";
import type * as Bridge from "../../host/omo-bridge/managed-call.ts";
import type { Guard } from "../fixtures/mutation.ts";

type Modules = { readonly gateway: typeof Gateway; readonly bridge: typeof Bridge };
export async function load(src: string, root: string): Promise<Modules> {
	return { gateway: await import(join(src, "agent/managed-call.ts")),
		bridge: await import(join(root, "host/omo-bridge/managed-call.ts")) };
}

export function fixture(m: Modules) {
	const identity: Gateway.ManagedCallIdentity = {
		role: "agent", agentId: "agent-a", convId: "conv-a", convEpoch: 2, lifecycleEpoch: 3,
		sessionPath: "/fixture/session.jsonl", durableSessionId: "session-a", sessionIncarnation: "instance-a",
		gatewayGeneration: "generation-a", inputId: "input-a", toolCallId: "call-a", logicalCallId: "logical-a", activationId: "activation-a",
	};
	const secret = createSecretKey(randomBytes(32));
	const manager = { getSessionId: () => identity.durableSessionId, getSessionFile: () => identity.sessionPath };
	const abort = new AbortController();
	const state: { current: Gateway.ManagedCallIdentity | null } = { current: identity };
	const seen = new Set<string>();
	const binding: Gateway.ManagedCallBinding = { identity, secret, claimNonce(nonce) {
		if (seen.has(nonce)) return false;
		seen.add(nonce);
		return true;
	} };
	const context: Bridge.ManagedCallContext = { native: { sessionManager: manager, signal: abort.signal },
		nativeInstance: manager, identity, secret, currentIdentity: () => state.current };
	const request = { method: "POST", route: "/internal/agent-collaboration?view=text", operation: "files.stage",
		body: new TextEncoder().encode('{"path":"source/brief.txt"}'), nonce: "a".repeat(64) };
	const resolver: Gateway.ManagedCallBindingResolver = () => state.current === null ? null : { ...binding, identity: state.current };
	const proof = () => m.bridge.buildManagedCallProof(context, request);
	return { identity, secret, manager, abort, state, seen, binding, context, request, resolver, proof };
}

const rejected = (m: Modules, run: () => unknown, code: ConstructorParameters<typeof Gateway.ManagedCallError>[0]) =>
	expect(run).toThrow(new m.gateway.ManagedCallError(code));

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "accepts trusted agent call without exposing secret or granting authority", run(m) {
		// Given a trusted current binding, when verified, then only the bound identity is returned.
		const f = fixture(m);
		const result = m.gateway.verifyManagedCall({ ...f.request, proof: f.proof() }, f.resolver);
		expect(result).toMatchObject({ ...f.identity, operation: "files.stage" });
		expect("secret" in result || "grant" in result || "authority" in result).toBe(false);
		expect(f.seen.size).toBe(1);
		expect(Object.isFrozen(result)).toBe(true);
	} },
	{ name: "accepts main identity with no agent", run(m) {
		// Given main binding, when called, then main is not promoted into an agent.
		const f = fixture(m);
		const identity = { ...f.identity, role: "main", agentId: null } as const;
		const context = { ...f.context, identity, currentIdentity: () => identity };
		const proof = m.bridge.buildManagedCallProof(context, f.request);
		expect(m.gateway.verifyManagedCall({ ...f.request, proof }, () => ({ ...f.binding, identity })))
			.toMatchObject({ role: "main", agentId: null });
	} },
	...(["method", "route", "operation"] as const).map(field => ({
		name: `rejects tampered ${field}`,
		run(m: Modules) {
			// Given a signed request, when purpose/target/method changes, then authentication fails.
			const f = fixture(m);
			const changed = { method: "PUT", route: "/internal/attachments?view=pages", operation: "files.read" };
			rejected(m, () => m.gateway.verifyManagedCall({ ...f.request, [field]: changed[field], proof: f.proof() }, f.resolver), "invalid_mac");
			expect(f.seen.size).toBe(0);
		},
	})),
	{ name: "rejects tampered bytes including JSON whitespace", run(m) {
		// Given signed bytes, when semantically equal JSON is reserialized, then the wire digest differs.
		const f = fixture(m);
		rejected(m, () => m.gateway.verifyManagedCall({ ...f.request, body: new TextEncoder().encode('{ "path":"source/brief.txt"}'),
			proof: f.proof() }, f.resolver), "invalid_mac");
	} },
	{ name: "rejects another session secret", run(m) {
		// Given the exact identity but a foreign key, when verified, then HMAC fails.
		const f = fixture(m);
		rejected(m, () => m.gateway.verifyManagedCall({ ...f.request, proof: f.proof() },
			() => ({ ...f.binding, secret: createSecretKey(randomBytes(32)) })), "invalid_mac");
		expect(f.seen.size).toBe(0);
	} },
	...(["nonce", "mac"] as const).map(field => ({
		name: `rejects modified proof ${field} without consuming a nonce`,
		run(m: Modules) {
			// Given a valid proof, when a signed transport field changes, then reject before nonce claim.
			const f = fixture(m), proof = f.proof();
			const changed = field === "nonce" ? "b".repeat(64) : `${proof.mac[0] === "0" ? "1" : "0"}${proof.mac.slice(1)}`;
			rejected(m, () => m.gateway.verifyManagedCall({ ...f.request, proof: { ...proof, [field]: changed } }, f.resolver), "invalid_mac");
			expect(f.seen.size).toBe(0);
		},
	})),
	{ name: "rejects consumed nonce while fresh retry preserves logical operation", run(m) {
		// Given one consumed wire call, when replayed, then only a fresh transport nonce can authenticate.
		const f = fixture(m), proof = f.proof();
		const first = m.gateway.verifyManagedCall({ ...f.request, proof }, f.resolver);
		rejected(m, () => m.gateway.verifyManagedCall({ ...f.request, proof }, f.resolver), "nonce_reused");
		const retry = m.bridge.buildManagedCallProof(f.context, { ...f.request, nonce: "b".repeat(64) });
		expect(m.gateway.verifyManagedCall({ ...f.request, proof: retry }, f.resolver).logicalCallId).toBe(first.logicalCallId);
	} },
	{ name: "rejects retired gateway binding", run(m) {
		// Given a proof before retirement, when current binding is removed, then it cannot authenticate.
		const f = fixture(m), proof = f.proof();
		f.state.current = null;
		rejected(m, () => m.gateway.verifyManagedCall({ ...f.request, proof }, f.resolver), "binding_mismatch");
	} },
	...Object.entries({
		agentId: "agent-b", convId: "conv-b", convEpoch: 9, lifecycleEpoch: 9, sessionPath: "/fixture/other.jsonl",
		durableSessionId: "session-b", sessionIncarnation: "instance-b", gatewayGeneration: "generation-b",
		inputId: "input-b", toolCallId: "call-b", logicalCallId: "logical-b", activationId: "activation-b",
	}).map(([field, value]) => ({
		name: `rejects changed trusted ${field}`,
		run(m: Modules) {
			// Given an old valid proof, when one trusted binding component changes, then reject without a claim.
			const f = fixture(m), proof = f.proof();
			f.state.current = { ...f.identity, [field]: value };
			rejected(m, () => m.gateway.verifyManagedCall({ ...f.request, proof }, f.resolver), "binding_mismatch");
			expect(f.seen.size).toBe(0);
		},
	})),
	{ name: "rejects forged proof identity even when resolver now matches it", run(m) {
		// Given a proof from another input, when payload identity is rewritten, then the MAC still binds it.
		const f = fixture(m), proof = f.proof();
		f.state.current = { ...f.identity, inputId: "input-b" };
		rejected(m, () => m.gateway.verifyManagedCall({ ...f.request, proof: { ...proof, identity: f.state.current } }, f.resolver), "invalid_mac");
	} },
	{ name: "rejects role substitution and unsupported native roles", run(m) {
		// Given an agent proof, when the claimed role changes, then no managed authority is conferred.
		const f = fixture(m), proof = f.proof();
		for (const role of ["work", "task", "cli", "speech", "main"]) {
			rejected(m, () => m.gateway.verifyManagedCall({ ...f.request, proof: { ...proof, identity: { ...f.identity, role } } }, f.resolver), "invalid_proof");
		}
	} },
	{ name: "rejects bearer alone malformed proof and unknown identity fields", run(m) {
		// Given no authentic proof, when any malformed envelope arrives, then parsing fails before resolution.
		const f = fixture(m), proof = f.proof();
		for (const value of [null, { authorization: ["Bearer", "synthetic"].join(" ") }, { ...proof, version: 2 }, { ...proof, mac: "0" },
			{ ...proof, nonce: "" }, { ...proof, bodySha256: "x".repeat(64) }, { ...proof, identity: { ...f.identity, authority: true } },
			{ ...proof, identity: { ...f.identity, lifecycleEpoch: -1 } }, { ...proof, identity: { ...f.identity, inputId: "" } }]) {
			rejected(m, () => m.gateway.verifyManagedCall({ ...f.request, proof: value }, f.resolver), "invalid_proof");
		}
	} },
	{ name: "rejects foreign native instance with matching persisted IDs", run(m) {
		// Given another manager with identical IDs, when building, then object identity prevents impersonation.
		const f = fixture(m);
		rejected(m, () => m.bridge.buildManagedCallProof({ ...f.context, native: { sessionManager: { ...f.manager } } }, f.request), "native_context_mismatch");
	} },
	{ name: "rejects native session path and durable ID changes", run(m) {
		// Given bound native manager, when its underlying session changes, then an old snapshot cannot sign.
		const f = fixture(m);
		f.manager.getSessionId = () => "other-session";
		rejected(m, () => f.proof(), "native_context_mismatch");
		f.manager.getSessionId = () => f.identity.durableSessionId;
		f.manager.getSessionFile = () => "/fixture/other.jsonl";
		rejected(m, () => f.proof(), "native_context_mismatch");
	} },
	{ name: "rejects aborted native invocation", run(m) {
		// Given an aborted real invocation signal, when building, then it cannot sign another call.
		const f = fixture(m);
		f.abort.abort();
		rejected(m, () => f.proof(), "native_context_mismatch");
	} },
	{ name: "rejects retired bridge identity even with live native manager", run(m) {
		// Given a superseded input, when the old context signs, then the current identity fence rejects it.
		const f = fixture(m);
		f.state.current = { ...f.identity, inputId: "next-input" };
		rejected(m, () => f.proof(), "binding_mismatch");
		f.state.current = null;
		rejected(m, () => f.proof(), "binding_mismatch");
	} },
	{ name: "preserves guarded native retirement errors", run(m) {
		// Given the SDK's retired getter, when accessed, then no proof is generated.
		const f = fixture(m);
		const retired = new Error("native_instance_retired");
		const native = { get sessionManager(): Bridge.ManagedNativeContext["sessionManager"] { throw retired; } };
		expect(() => m.bridge.buildManagedCallProof({ ...f.context, native }, f.request)).toThrow(retired);
	} },
	{ name: "claims one nonce under concurrent delivery", async run(m) {
		// Given two subscribed deliveries behind one barrier, when released, then exactly one claim wins.
		const f = fixture(m), proof = f.proof(), barrier = Promise.withResolvers<void>();
		const calls = [1, 2].map(async () => { await barrier.promise; return m.gateway.verifyManagedCall({ ...f.request, proof }, f.resolver); });
		const done = Promise.allSettled(calls);
		barrier.resolve();
		const results = await done;
		expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
		expect(results.filter(result => result.status === "rejected").map(result => result.reason.code)).toEqual(["nonce_reused"]);
	} },
];
