import { expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { rejects } from "node:assert/strict";
import { loadEngineSdk } from "../../src/engine/index.ts";
import { verifyManagedCall, parseManagedCallIdentity } from "../../src/agent/managed-call.ts";
import { registerAgentCollaboration, type CollaborationTool } from "../../host/omo-bridge/agent-collaboration.ts";
import { CollaborationSnapshots, type NativeFileSdk } from "../../host/omo-bridge/agent-collaboration-files.ts";
import { AgentContentFiles } from "../../src/agent/file-core.ts";
import type { CollaborationGate } from "../../src/agent/collaboration-types.ts";
import { apiWorld } from "./agent-collaboration-api.ts";
import type { Guard } from "./mutation.ts";

/** Transport integration, not a claim that the T6 dispatcher ran: actual SDK/policy/core/multipart/proof. */
export async function peerPathStage(root: string) {
	const sdk = await loadEngineSdk<NativeFileSdk>(), tools = new Map<string, CollaborationTool>();
	const cwd = join(root, "agent/knowledge"), requestId = randomUUID(), inputId = randomUUID(), durable = randomUUID();
	const output = join(root, ".collaboration/work/agent/1", requestId, "outputs");
	mkdirSync(cwd, { recursive: true }); mkdirSync(output, { recursive: true });
	const bytes = Buffer.from("PRIVATE_OUTPUT_292\r\n");
	writeFileSync(join(output, "answer.txt"), bytes);
	const entries = [
		{ id: "owner-entry", parentId: null, type: "message", message: { role: "user", clientInputId: inputId } },
		{ id: "tool-entry", parentId: "owner-entry", type: "message", message: { role: "assistant",
			content: [{ type: "toolCall", id: "stage-call", name: "zgw_agent_files" }] } },
	];
	const manager = { getSessionId: () => durable, getSessionFile: () => join(root, "native.jsonl"),
		getEntries: () => entries, getLeafId: () => "tool-entry" };
	const ctx = { sessionManager: manager, cwd };
	const nonces = new Set<string>();
	let control: ReturnType<typeof registerAgentCollaboration>;
	let uploads = 0;
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
		if (!control) throw new TypeError("control_missing");
		const capture = control.capture(), body = new Uint8Array(await req.arrayBuffer());
		const identity = parseManagedCallIdentity({ ...capture.identity, toolCallId: "stage-call",
			logicalCallId: JSON.stringify([durable, "tool-entry", 0]) });
		verifyManagedCall({ method: req.method, route: new URL(req.url).pathname, operation: "files.stage", body,
			proof: JSON.parse(req.headers.get("x-zgw-managed-proof") ?? "null") }, () => ({
			identity, secret: capture.secret, claimNonce(nonce) {
				if (nonces.has(nonce)) return false;
				nonces.add(nonce); return true;
			},
		}));
		const form = await new Request(req.url, { method: "POST", headers: req.headers, body: Buffer.from(body) }).formData();
		const file = form.get("file");
		if (!(file instanceof File)) throw new TypeError("upload_missing");
		const received = Buffer.from(await file.arrayBuffer());
		expect(received).toEqual(bytes); uploads++;
		// This is a transport byte receipt, not a fabricated artifact/grant/request success.
		return Response.json({ bytes: received.length, sha256: createHash("sha256").update(received).digest("hex") });
	} });
	const api = { sessionKind: "interactive", sessionContext: { zgw_role: "agent", zgw_agent: "agent" },
		rpc: { handle() {} }, registerTool(tool: CollaborationTool) { tools.set(tool.name, tool); } };
	control = registerAgentCollaboration(api, async call => {
		const response = await fetch(new URL(call.route, server.url), { method: call.method, body: Buffer.from(call.body),
			headers: { "content-type": call.contentType ?? "", "x-zgw-managed-proof": JSON.stringify(call.proof) } });
		expect(response.status).toBe(200);
		return response.json();
	});
	if (!control) throw new TypeError("control_missing");
	try {
		control.start(ctx); control.applied({ definitionSha: "a".repeat(64), fingerprint: "b".repeat(64) });
		const binding = { convId: "agent-conv", agentId: "agent", lifecycleEpoch: 1, inputId, activationId: requestId,
			sessionPath: manager.getSessionFile(), durableSessionId: durable, gatewayGeneration: "fixture-generation",
			definitionSha: "a".repeat(64), ownerInputRevision: 1 };
		const reservationId = randomUUID();
		const identity = { role: "agent", convId: binding.convId, agentId: binding.agentId, lifecycleEpoch: 1,
			inputId, activationId: requestId, sessionPath: binding.sessionPath, durableSessionId: durable,
			gatewayGeneration: binding.gatewayGeneration, convEpoch: 1, sessionIncarnation: "fixture-incarnation",
			toolCallId: "binding", logicalCallId: "binding" };
		control.bind({ identity, binding, requestId, rootId: requestId, reservationId,
			secret: randomBytes(32).toString("hex"), inputEvidence: "client_entry" });
		control.reservation({ action: "arm", reservationId, identity });
		control.input({ inputId: `${durable}:37` });
		let lockOwned = true, policyCalls = 0;
		new CollaborationSnapshots({ root, control, queue: sdk.withFileMutationQueue,
			assertKnowledgeLock() { if (!lockOwned) throw new TypeError("foreign_lock"); } }).install(api, { sdk, cwd,
			policy: async ({ canonicalPath }) => {
				policyCalls++;
				return canonicalPath.startsWith(`${cwd}/`) ? { allow: true } : { allow: false, reason: "agent_path_outside_knowledge" };
			} });
		const tool = tools.get("zgw_agent_files");
		if (!tool) throw new TypeError("tool_missing");
		await tool.execute("stage-call", { operation: "stage", agentId: "target", path: "outputs/answer.txt" }, undefined, undefined, ctx);
		expect(policyCalls).toBe(1); expect(uploads).toBe(1);
		lockOwned = false;
		await rejects(tool.execute("stage-call", { operation: "stage", agentId: "target", path: "outputs/answer.txt" }, undefined, undefined, ctx), /foreign_lock/);
		return { uploads, policyCalls, sha256: createHash("sha256").update(bytes).digest("hex") };
	} finally { server.stop(true); }
}

export const FILE_GUARDS: readonly Guard<Parameters<typeof apiWorld>[0]>[] = [
	{ name: "private peer stage preserves logical policy and foreign lock", async run(m) {
		const w = await apiWorld(m);
		try { expect((await peerPathStage(w.root)).uploads).toBe(1); }
		finally { await w.close(); }
	} },
	{ name: "raw retry keeps a single stored release operation", async run(m) {
		const w = await apiWorld(m, "agent");
		try {
			// Given: a real committed Store grant and immutable bytes for the authenticated recipient.
			const recipient = w.store.agentBinding(w.conv);
			if (!w.actor || !recipient) throw new TypeError("recipient_missing");
			const sender = w.files.create(w.definition([w.actor]));
			const sourceConv = w.store.createConversation(randomUUID(), "Source fixture", sender);
			const source = { ...recipient, convId: sourceConv.id, agentId: sender, sessionPath: join(w.root, "source.jsonl"),
				durableSessionId: randomUUID(), inputId: randomUUID(), lifecycleEpoch: w.store.ensureAgentLifecycle(sender) };
			w.store.setThread(source.convId, source.sessionPath); w.store.recordAgentBinding(source);
			const gate: CollaborationGate = { mode: "standalone", assertAccess(_tx, actor, target) {
				if (actor.convId !== source.convId || target.convId !== w.conv) throw new TypeError("fixture_scope_mismatch");
				return undefined;
			} };
			using core = new AgentContentFiles(w.files.root);
			const bytes = Buffer.from("EXACT_GRANTED_BYTES");
			const sealed = core.publish({ directory: [".collaboration", "artifacts"], name: randomUUID(), bytes, immutable: true, exact: true });
			const stage = w.store.beginAgentStage({ operationKey: randomUUID(), source: { kind: "agent_path", path: "source/input.txt", sha256: sealed.sha256 },
				target: { agentId: w.actor, convId: w.conv, lifecycleEpoch: recipient.lifecycleEpoch }, ownerPrincipalRef: "", authority: null }, source, gate);
			const claimed = w.store.claimAgentStage(stage.transferId, stage.revision, gate);
			const artifact = w.store.sealAgentStage({ transferId: stage.transferId, expectedRevision: claimed.revision, sha256: sealed.sha256,
				bytes: sealed.bytes, mediaType: "text/plain", name: "input.txt", sealedName: sealed.name }, gate);
			const request = w.store.acceptAgentRequest({ toolCallId: randomUUID(), targetAgentId: w.actor, kind: "question", text: "selected bytes", files: [artifact.id] }, source, gate);
			const args = { operation: "read", requestId: request.requestId, artifactId: artifact.id };
			const first = await w.execute("files", args, "fixed-read");
			expect(first.status).toBe(200); expect(Buffer.from(await first.arrayBuffer())).toEqual(bytes);
			// When: a fresh nonce retries that exact native/logical operation.
			const retry = await w.execute("files", args, "fixed-read");
			// Then: the existing release is not silently replaced with a new one.
			expect(retry.status).toBe(409);
			expect(await retry.json()).toEqual({ error: "read_already_started" });
			expect(w.store.eventsAfter(w.conv, 0, -1).filter(e => e.type === "agent.collaboration.release").length).toBe(1);
		} finally { await w.close(); }
	} },
];
