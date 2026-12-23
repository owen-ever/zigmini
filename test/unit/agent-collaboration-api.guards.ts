import { expect } from "bun:test";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { rejects } from "node:assert/strict";
import { apiWorld } from "../fixtures/agent-collaboration-api.ts";
import { FILE_GUARDS } from "../fixtures/agent-collaboration-api-peer.ts";
import type { Guard } from "../fixtures/mutation.ts";
export async function load(src: string) {
	const api: typeof import("../../src/agent/collaboration.ts") = await import(join(src, "agent/collaboration.ts"));
	const hub: typeof import("../../src/hub.ts") = await import(join(src, "hub.ts"));
	const store: typeof import("../../src/store.ts") = await import(join(src, "store.ts"));
	const files: typeof import("../../src/agent/files.ts") = await import(join(src, "agent/files.ts"));
	return { ...api, Hub: hub.Hub, Store: store.Store, AgentFileStore: files.AgentFileStore };
}
type Modules = Awaited<ReturnType<typeof load>>;
export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "fresh nonce reuses native logical request without changing submission key", async run(m) {
		// Given: the actual registration and a live Hub-owned binding.
		const w = await apiWorld(m);
		try {
			// When: the same native tool call is retried.
			const first = await w.request("native-1"), second = await w.request("native-1");
			// Then: one durable operation, with a fresh nonce on the wire.
			expect(first.status).toBe(202); expect(second.status).toBe(200);
			expect(w.store.listAgentRequests(w.conv).requests.length).toBe(1);
			expect(w.calls[0]?.proof.nonce).not.toBe(w.calls[1]?.proof.nonce);
		} finally { await w.close(); }
	} },
	{ name: "one use nonce rejects exact replay", async run(m) {
		const w = await apiWorld(m);
		try {
			await w.request();
			const call = w.calls[0];
			if (!call) throw new TypeError("call_missing");
			const replay = await w.ingress.handle(new Request(`http://localhost${call.route}`, { method: "POST",
				body: Buffer.from(call.body), headers: { authorization: ["Bearer", "unit-token"].join(" "), "x-zgw-managed-proof": JSON.stringify(call.proof) } }), true);
			expect(replay.status).toBe(403);
			expect(await replay.json()).toEqual({ error: "nonce_reused" });
		} finally { await w.close(); }
	} },
	...(["bearer", "origin", "body", "proof", "parent"] as const).map(kind => ({
		name: `wire rejects ${kind} tampering`,
		async run(m: Modules) {
			const w = await apiWorld(m);
			try {
				w.intercept(req => {
					const headers = new Headers(req.headers);
					if (kind === "bearer") headers.set("authorization", "Bearer wrong");
					if (kind === "origin") headers.set("origin", "http://localhost");
					if (kind === "proof") {
						const proof = JSON.parse(headers.get("x-zgw-managed-proof") ?? "{}");
						proof.identity.gatewayGeneration = "foreign"; headers.set("x-zgw-managed-proof", JSON.stringify(proof));
					}
					if (kind === "parent") return new Request(req.url, { method: "POST", headers,
						body: JSON.stringify({ operation: "request", payload: { agentId: w.target, kind: "question", text: "x", parentId: "foreign" } }) });
					if (kind === "body") {
						const original = w.calls.at(-1);
						if (!original) throw new TypeError("call_missing");
						const envelope = JSON.parse(Buffer.from(original.body).toString());
						envelope.payload.text = "tampered";
						return new Request(req, { headers, body: JSON.stringify(envelope) });
					}
					return new Request(req, { headers });
				});
				const response = await w.request();
				expect(response.status).toBe(kind === "bearer" ? 401 : kind === "parent" ? 400 : 403);
				expect(w.store.listAgentRequests(w.conv).requests).toEqual([]);
			} finally { await w.close(); }
		},
	})),
	{ name: "untrusted listener cannot consume a valid proof", async run(m) {
		const w = await apiWorld(m);
		try {
			const response = await w.ingress.handle(new Request("http://localhost/internal/agent-collaboration", { method: "POST" }), false);
			expect(response.status).toBe(404);
			expect((await w.request()).status).toBe(202);
		} finally { await w.close(); }
	} },
	{ name: "native retirement prevents proof from becoming authority", async run(m) {
		const w = await apiWorld(m);
		try {
			w.retireNative();
			expect((await w.request()).status).toBe(403);
			expect(w.store.listAgentRequests(w.conv).requests).toEqual([]);
		} finally { await w.close(); }
	} },
	{ name: "native consumed receipt must match the exact client entry", async run(m) {
		const w = await apiWorld(m);
		try {
			w.reportEntry("foreign-entry");
			expect((await w.request()).status).toBe(403);
			expect(w.store.listAgentRequests(w.conv).requests).toEqual([]);
		} finally { await w.close(); }
	} },
	{ name: "logical operation cannot change payload after a policy denial", async run(m) {
		const w = await apiWorld(m, "agent");
		try {
			if (!w.actor) throw new TypeError("actor_missing");
			w.files.save(w.actor, w.definition());
			expect((await w.request("fixed-call")).status).toBe(409);
			w.files.save(w.actor, w.definition([w.target]));
			const changed = await w.execute("request", { agentId: w.target, kind: "question", text: "changed operation" }, "fixed-call");
			expect(changed.status).toBe(409);
			expect(await changed.json()).toEqual({ error: "submission_conflict" });
			expect(w.store.listAgentRequests(w.conv).requests).toEqual([]);
		} finally { await w.close(); }
	} },
	{ name: "native wire key cannot map to a different logical call", async run(m) {
		const w = await apiWorld(m);
		try {
			expect((await w.request("reused-native-id")).status).toBe(202);
			w.repeatNativeCall("reused-native-id");
			const changed = await w.request("reused-native-id");
			expect(changed.status).toBe(409);
			expect(await changed.json()).toEqual({ error: "logical_call_unknown" });
			expect(w.store.listAgentRequests(w.conv).requests.length).toBe(1);
		} finally { await w.close(); }
	} },
	{ name: "owner steer during evidence acquisition fences commit", async run(m) {
		const w = await apiWorld(m);
		try {
			const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
			w.barrier(async () => { entered.resolve(); await release.promise; });
			const pending = w.request();
			await entered.promise;
			w.store.acceptMainUser(w.conv, { text: "new owner input", src: { channel: "web", adapter: "unit" }, trust: "owner" });
			release.resolve();
			expect((await pending).status).toBe(403);
			expect(w.store.listAgentRequests(w.conv).requests).toEqual([]);
		} finally { await w.close(); }
	} },
	{ name: "directed target revocation is enforced at admission", async run(m) {
		const w = await apiWorld(m, "agent");
		try {
			if (!w.actor) throw new TypeError("actor_missing");
			w.files.save(w.actor, w.definition());
			expect((await w.request()).status).toBe(409);
			expect(w.store.listAgentRequests(w.conv).requests).toEqual([]);
		} finally { await w.close(); }
	} },
	{ name: "foreign request is not exposed by participant lookup", async run(m) {
		const w = await apiWorld(m);
		try {
			expect((await w.execute("requests", { requestId: "missing" })).status).toBe(404);
		} finally { await w.close(); }
	} },
	{ name: "existing foreign participant request returns forbidden rather than not found", async run(m) {
		const w = await apiWorld(m);
		try {
			const foreign = await w.foreignRequest();
			expect(w.store.getAgentRequest(foreign.requestId)).not.toBeNull();
			expect((await w.execute("requests", { requestId: foreign.requestId })).status).toBe(403);
		} finally { await w.close(); }
	} },
	...(["queued", "handled"] as const).map(admission => ({
		name: `${admission} input cannot authenticate without its consumed user entry`, async run(m: Modules) {
			const w = await apiWorld(m, "main", admission);
			try {
				await rejects(w.request(), /native_invocation_missing|native_input_mismatch/);
				expect(w.calls).toEqual([]);
			} finally { await w.close(); }
		},
	})),
	{ name: "interleaved client entry cannot inherit another input capability", async run(m) {
		const w = await apiWorld(m);
		try {
			w.interleaveInput();
			await rejects(w.request(), /native_input_mismatch/);
			expect(w.calls).toEqual([]);
		} finally { await w.close(); }
	} },
	...(["settle", "revoke"] as const).map(retire => ({
		name: `${retire} rejects late client binding and execute`, async run(m: Modules) {
			const w = await apiWorld(m);
			try {
				w.control[retire]();
				expect(() => w.rebind()).toThrow("binding_conflict");
				await rejects(w.request(), /binding_missing/);
				expect(w.calls).toEqual([]);
			} finally { await w.close(); }
		},
	})),
	{ name: "native reader uploads exact bytes and admission alone creates recipient grant", async run(m) {
		const w = await apiWorld(m);
		try {
			// Given: actual SDK read and actual bounded descriptor bytes, not a stage-success fixture.
			await w.installFiles();
			const bytes = Buffer.from("INPUT_292\r\n"), sha = createHash("sha256").update(bytes).digest("hex");
			writeFileSync(join(w.root, "brief.txt"), bytes);
			// When: the registered stage posts multipart, then a separate registered request binds it.
			const staged = await w.execute("files", { operation: "stage", agentId: w.target, path: "brief.txt" });
			expect(staged.status).toBe(202);
			const receipt = await staged.json();
			expect(receipt.sha256).toBe(sha); expect(receipt.bytes).toBe(bytes.length);
			expect(w.store.agentArtifact(receipt.artifactId)?.state).toBe("staged");
			expect(w.store.listAgentRequests(w.conv).requests).toEqual([]);
			const accepted = await w.execute("request", { agentId: w.target, kind: "task", text: "use selected", files: [receipt.artifactId] });
			const request = await accepted.json();
			// Then: one exact target read grant, no producer read grant or implicit request during stage.
			expect(accepted.status).toBe(202);
			expect(w.store.agentArtifactGrant(receipt.artifactId, w.targetConv, request.requestId)?.permission).toBe("read");
			expect(w.store.agentArtifactGrant(receipt.artifactId, w.conv, request.requestId)).toBeNull();
		} finally { await w.close(); }
	} },
	{ name: "native read policy denial prevents upload", async run(m) {
		const w = await apiWorld(m);
		try {
			await w.installFiles(async () => ({ allow: false, reason: "fixture_read_denied" }));
			writeFileSync(join(w.root, "private.txt"), "PRIVATE");
			await rejects(w.execute("files", { operation: "stage", agentId: w.target, path: "private.txt" }), /fixture_read_denied/);
			expect(w.calls).toEqual([]);
		} finally { await w.close(); }
	} },
	{ name: "request participant cannot read another participant grant", async run(m) {
		const w = await apiWorld(m);
		try {
			await w.installFiles();
			writeFileSync(join(w.root, "grant.txt"), "GRANTED_TO_TARGET");
			const staged = await w.execute("files", { operation: "stage", agentId: w.target, path: "grant.txt" });
			const artifact = await staged.json();
			const accepted = await w.execute("request", { agentId: w.target, kind: "task", text: "explicit transfer", files: [artifact.artifactId] });
			const request = await accepted.json();
			expect(w.store.agentArtifactGrant(artifact.artifactId, w.targetConv, request.requestId)).not.toBeNull();
			const denied = await w.execute("files", { operation: "read", requestId: request.requestId, artifactId: artifact.artifactId });
			expect(denied.status).toBe(403);
			expect(await denied.json()).toEqual({ error: "artifact_forbidden" });
			expect(w.store.eventsAfter(w.conv, 0, -1).filter(e => e.type === "agent.collaboration.release")).toEqual([]);
		} finally { await w.close(); }
	} },
	...FILE_GUARDS,
	...["MEMORY.md", "notes/private.md", "../foreign/source.txt", ".collaboration/artifacts/private"].map(path => ({
		name: `agent stage refuses ${path} before filesystem access`, async run(m: Modules) {
		const w = await apiWorld(m, "agent");
		try {
			await w.installFiles();
			await rejects(w.execute("files", { operation: "stage", agentId: w.target, path }), /path_forbidden/);
			expect(w.calls).toEqual([]);
		} finally { await w.close(); }
	} })),
	{ name: "absent attachment export is fail closed without fake stage rows", async run(m) {
		const w = await apiWorld(m);
		try {
			const response = await w.execute("files", { operation: "stage", agentId: w.target, attachmentId: "selected" });
			expect(response.status).toBe(503);
			expect(await response.json()).toEqual({ error: "capability_unavailable", capability: "attachment_export_metadata" });
			expect(w.store.listAgentRequests(w.conv).requests).toEqual([]);
		} finally { await w.close(); }
	} },
];
