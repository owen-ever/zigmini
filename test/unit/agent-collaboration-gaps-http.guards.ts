import { expect } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { apiWorld } from "../fixtures/agent-collaboration-api.ts";
import type { Guard } from "../fixtures/mutation.ts";
import type { CollaborationBinding, CollaborationGate } from "../../src/agent/collaboration-types.ts";

/**
 * Q-12 and Q-20 through the real HTTP handlers: AgentApi.handle (/api/agents), AgentCollaboration.handle (the managed
 * agent wire) and handleOwner (/api/agent-collaboration), plus the housekeeping clean route that main.ts wires to
 * AgentCollaboration.cleanupRows/trashCleanup. Every module comes from `src` so the mutation watcher can swap a copy in.
 */
export async function load(src: string) {
	const api: typeof import("../../src/agent/collaboration.ts") = await import(join(src, "agent/collaboration.ts"));
	const hub: typeof import("../../src/hub.ts") = await import(join(src, "hub.ts"));
	const store: typeof import("../../src/store.ts") = await import(join(src, "store.ts"));
	const files: typeof import("../../src/agent/files.ts") = await import(join(src, "agent/files.ts"));
	const agents: typeof import("../../src/agent/api.ts") = await import(join(src, "agent/api.ts"));
	const artifacts: typeof import("../../src/agent/artifacts.ts") = await import(join(src, "agent/artifacts.ts"));
	const core: typeof import("../../src/agent/file-core.ts") = await import(join(src, "agent/file-core.ts"));
	const engine: typeof import("../../src/housekeeping/engine.ts") = await import(join(src, "housekeeping/engine.ts"));
	const registry: typeof import("../../src/housekeeping/registry.ts") = await import(join(src, "housekeeping/registry.ts"));
	const housekeeping: typeof import("../../src/housekeeping/api.ts") = await import(join(src, "housekeeping/api.ts"));
	const collector: typeof import("../../src/housekeeping/collectors/agent-collaboration.ts") = await import(join(src, "housekeeping/collectors/agent-collaboration.ts"));
	const audit: typeof import("../../src/housekeeping/audit.ts") = await import(join(src, "housekeeping/audit.ts"));
	return { ...api, Hub: hub.Hub, Store: store.Store, AgentFileStore: files.AgentFileStore, AgentApi: agents.AgentApi,
		AgentArtifacts: artifacts.AgentArtifacts, AgentContentFiles: core.AgentContentFiles, createHousekeeping: engine.createHousekeeping,
		bind: registry.bind, handleHousekeeping: housekeeping.handleHousekeeping, agentCollaborationCleanup: collector.agentCollaborationCleanup,
		createAudit: audit.createAudit };
}
type Modules = Awaited<ReturnType<typeof load>>;
type World = Awaited<ReturnType<typeof apiWorld>>;

const OWNER = () => ({ ownerRef: "fixture-owner" });
const json = (body: unknown) => ({ body: JSON.stringify(body), headers: { "content-type": "application/json" } });

/** The /api/agents surface over the same Store, Hub and agent files as the managed wire. */
function agentsHttp(m: Modules, w: World) {
	const api = new m.AgentApi(w.files, w.store, w.hub);
	return (method: string, path: string, body?: unknown) =>
		api.handle(new Request(`http://localhost${path}`, { method, ...(body === undefined ? {} : json(body)) }), true);
}

/** POST /api/housekeeping/clean with only the collaboration collector, wired as main.ts wires it. */
function housekeepingHttp(m: Modules, w: World) {
	const deps = { list: () => w.ingress.cleanupRows(), cleanup: async (key: string, identity: string) => w.ingress.trashCleanup(key, identity) };
	const audit = m.createAudit(join(w.root, "housekeeping-audit.jsonl"));
	const housekeeping = m.createHousekeeping({ collectors: [m.bind(m.agentCollaborationCleanup, deps)], audit, now: Date.now });
	return async (artifactId: string) => {
		const response = await m.handleHousekeeping(new Request("http://localhost/api/housekeeping/clean",
			{ method: "POST", ...json({ ids: [`agent-collaboration:${artifactId}`] }) }), { housekeeping, kind: "npm", audit, collectors: ["agent-collaboration"] });
		if (!response) throw new TypeError("housekeeping_route_missing");
		return response;
	};
}

/** Stops the bound main conversation's session through the Hub's real rotation. */
async function rotate(w: World) {
	await w.hub.onEvent({ type: "agent_end", sessionId: w.sessionId, messages: [] });
	let closed = false;
	w.native((type, params) => {
		if (type === "extension_request" && String(params.name).startsWith("zgw.continuity_readiness")) return { version: 1, status: "ready", sessionId: w.durable, sessionPath: w.sessionPath };
		if (type === "get_state" && !closed) return { sessionId: w.durable, sessionFile: w.sessionPath, isStreaming: false, isCompacting: false,
			isBashRunning: false, pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "high", pendingQuestions: [] };
		if (type === "close_session") { closed = true; return {}; }
		if (type === "list_sessions" && closed) return { sessions: [] };
		return undefined;
	});
	await w.hub.rotateSession(w.conv, "manual");
}

const permissive: CollaborationGate = { mode: "standalone", assertAccess: () => undefined };

/**
 * Q-20 world: main stages INPUT_292 and sends it to the target by request "q20-native"; the target's actual activation
 * is claimed and consumed and its knowledge receives the source copy. Nothing is released yet.
 */
async function sharedSnapshot(m: Modules) {
	const w = await apiWorld(m, "main", "started", { owner: OWNER });
	await w.installFiles();
	writeFileSync(join(w.root, "brief.txt"), "INPUT_292");
	const staged = await w.execute("files", { operation: "stage", agentId: w.target, path: "brief.txt" });
	const artifact: { artifactId: string; sha256: string } = await staged.json();
	const accepted = await w.execute("request", { agentId: w.target, kind: "task", text: "use the brief", files: [artifact.artifactId] }, "q20-native");
	expect(accepted.status).toBe(202);
	const { requestId }: { requestId: string } = await accepted.json();
	const queued = w.store.agentActivations(requestId).find(a => a.direction === "request");
	if (!queued || queued.state !== "queued") throw new TypeError(`fixture_activation_not_queued:${queued?.state}`);
	const request = w.store.getAgentRequest(requestId);
	if (!request) throw new TypeError("fixture_request_missing");
	const binding: CollaborationBinding = { convId: w.targetConv, agentId: w.target, lifecycleEpoch: w.store.ensureAgentLifecycle(w.target),
		inputId: queued.inputId, activationId: queued.id, sessionPath: w.store.getConversation(w.targetConv)?.threadId ?? join(w.root, "target.jsonl"),
		durableSessionId: "durable-target", gatewayGeneration: "fixture", definitionSha: "a".repeat(64), ownerInputRevision: 0 };
	w.store.recordAgentBinding(binding);
	const claimed = w.store.claimAgentActivation({ activationId: queued.id, expectedRevision: queued.revision, requestRevision: request.revision }, binding, permissive);
	w.store.recordAgentActivationEvidence({ activationId: claimed.id, expectedRevision: claimed.revision, state: "consumed", consumedEntry: `entry:${claimed.id}` }, binding);
	using core = new m.AgentContentFiles(w.files.root);
	const copy = new m.AgentArtifacts(core, w.store, permissive).importSource({ requestId, artifactId: artifact.artifactId, readOperationId: "copy" }, binding);
	if (!copy) throw new TypeError("fixture_copy_missing");
	const sealed = w.store.agentArtifact(artifact.artifactId)?.sealedName;
	if (!sealed) throw new TypeError("fixture_artifact_missing");
	return { w, requestId, artifact, binding, copy, sealed };
}
type Shared = Awaited<ReturnType<typeof sharedSnapshot>>;

/** Ends the request (cancel, settle, cancel) through the wire; the target's read grant stays live. */
async function endRequest(s: Shared) {
	const { w, requestId } = s;
	const first = w.store.getAgentRequest(requestId);
	if (!first) throw new TypeError("fixture_request_missing");
	expect((await w.execute("cancel", { requestId, expectedRevision: first.revision, reason: "q20" })).status).toBe(200);
	const activation = s.binding.activationId === null ? null : w.store.getAgentActivation(s.binding.activationId);
	if (!activation) throw new TypeError("fixture_activation_missing");
	w.store.settleAgentActivation({ activationId: activation.id, expectedRevision: activation.revision, settlementId: `settled:${activation.id}`, ownedInFlight: 0, reconciled: true }, s.binding);
	const second = w.store.getAgentRequest(requestId);
	if (!second) throw new TypeError("fixture_request_missing");
	const ended = await w.execute("cancel", { requestId, expectedRevision: second.revision, reason: "q20" });
	expect(ended.status).toBe(200);
	expect((await ended.json()).state).toBe("cancelled");
}

/** Releases the target's grant (owner revoke) and moves the snapshot to the Trash through the housekeeping clean route. */
async function releaseAndTrash(m: Modules, s: Shared) {
	await endRequest(s);
	const { w, requestId, artifact } = s;
	const grant = w.store.agentArtifactGrant(artifact.artifactId, w.targetConv, requestId);
	if (!grant) throw new TypeError("fixture_grant_missing");
	w.store.revokeAgentArtifactGrant({ requestId, artifactId: artifact.artifactId, grantId: grant.grantId, expectedRevision: grant.revision,
		operationId: "revoke", ownerPrincipalRef: "fixture-owner", granteeConv: w.targetConv });
	const cleaned = await housekeepingHttp(m, w)(artifact.artifactId);
	expect(cleaned.status).toBe(200);
	const result = await cleaned.json();
	expect(result.cleaned.map((c: { id: string }) => c.id)).toEqual([`agent-collaboration:${artifact.artifactId}`]);
	expect(result.failed).toEqual([]);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "Q-12 HTTP rename keeps the agent ID, its conversation and an earlier request target", async run(m) {
		// Given: a request already addressed to the target agent.
		const w = await apiWorld(m);
		try {
			const http = agentsHttp(m, w);
			const earlier: { requestId: string } = await (await w.request("before-rename")).json();
			const detail = await (await http("GET", `/api/agents/${w.target}`)).json();
			// When: the owner renames the agent through PUT /api/agents/:id.
			const renamed = await http("PUT", `/api/agents/${w.target}`, { source: String(detail.source).replace("name: Fixture", "name: Renamed") });
			// Then: same ID and conversation, the list shows only that ID, and the request still targets it.
			expect(renamed.status).toBe(200);
			const body = await renamed.json();
			expect([body.id, body.name, body.convId]).toEqual([w.target, "Renamed", w.targetConv]);
			const listed = (await (await http("GET", "/api/agents")).json()).filter((a: { name: string }) => a.name === "Renamed" || a.name === "Fixture");
			expect(listed.map((a: { id: string; name: string }) => [a.id, a.name])).toEqual([[w.target, "Renamed"]]);
			expect(w.store.getAgentRequest(earlier.requestId)?.targetConv).toBe(w.targetConv);
			const after = await w.request("after-rename");
			expect(after.status).toBe(202);
			expect(w.store.getAgentRequest((await after.json()).requestId)?.targetConv).toBe(w.targetConv);
		} finally { await w.close(); }
	} },
	{ name: "Q-12 HTTP clone creates a new agent ID with no requests", async run(m) {
		// Given: the target agent with an open collaboration request.
		const w = await apiWorld(m);
		try {
			const http = agentsHttp(m, w);
			const open: { requestId: string } = await (await w.request("before-clone")).json();
			// When: the owner clones it through POST /api/agents/:id/clone.
			const cloned = await http("POST", `/api/agents/${w.target}/clone`);
			// Then: a new eight-hex ID and conversation that owe no collaboration work.
			expect(cloned.status).toBe(200);
			const body = await cloned.json();
			expect(body.id).toMatch(/^[a-f0-9]{8}$/);
			expect(body.id).not.toBe(w.target);
			expect(body.convId).not.toBe(w.targetConv);
			expect(w.store.listAgentRequests(body.convId).requests).toEqual([]);
			expect(w.store.agentCollaborationBusy(body.convId)).toBe(false);
			expect(w.store.getAgentRequest(open.requestId)?.targetConv).toBe(w.targetConv);
		} finally { await w.close(); }
	} },
	{ name: "Q-12 HTTP delete with an open collaboration request answers 409 agent_collaboration_busy", async run(m) {
		// Given: an open request to the target and an idle clone of it.
		const w = await apiWorld(m);
		try {
			const http = agentsHttp(m, w);
			const idle = await (await http("POST", `/api/agents/${w.target}/clone`)).json();
			expect((await w.request("open")).status).toBe(202);
			// When: the owner deletes the busy agent through POST /api/agents/:id/delete.
			const busy = await http("POST", `/api/agents/${w.target}/delete`, { name: "Fixture" });
			// Then: 409 with the collaboration code; the agent stays; the idle clone deletes normally.
			expect(busy.status).toBe(409);
			expect(await busy.json()).toEqual({ error: "agent_collaboration_busy" });
			expect((await http("GET", `/api/agents/${w.target}`)).status).toBe(200);
			const deleted = await http("POST", `/api/agents/${idle.id}/delete`, { name: idle.name });
			expect(deleted.status).toBe(200);
			expect(String((await deleted.json()).entry)).toStartWith(`${idle.id}-`);
		} finally { await w.close(); }
	} },
	{ name: "Q-12 HTTP restore keeps the agent ID and starts a new lifecycle epoch", async run(m) {
		// Given: the idle target agent deleted through the HTTP route.
		const w = await apiWorld(m);
		try {
			const http = agentsHttp(m, w);
			const epoch = w.store.ensureAgentLifecycle(w.target);
			const deleted = await http("POST", `/api/agents/${w.target}/delete`, { name: "Fixture" });
			expect(deleted.status).toBe(200);
			const { entry }: { entry: string } = await deleted.json();
			// When: the owner restores it through POST /api/agents/trash/:entry/restore.
			const restored = await http("POST", `/api/agents/trash/${encodeURIComponent(entry)}/restore`, {});
			// Then: the same ID and conversation come back under the next lifecycle epoch.
			expect(restored.status).toBe(200);
			const body = await restored.json();
			expect([body.id, body.convId]).toEqual([w.target, w.targetConv]);
			expect(w.store.ensureAgentLifecycle(w.target)).toBe(epoch + 1);
		} finally { await w.close(); }
	} },
	{ name: "Q-12 a late frame from the old binding after rotation answers HTTP 403 binding_mismatch", async run(m) {
		// Given: a live binding that admitted one request.
		const w = await apiWorld(m);
		try {
			expect((await w.request("before-rotation")).status).toBe(202);
			// When: the Hub rotates the session and the old native session still sends a frame.
			await rotate(w);
			expect(w.store.getConversation(w.conv)?.threadId).not.toBe(w.sessionPath);
			const late = await w.request("after-rotation");
			// Then: the gateway refuses the frame and records no request.
			expect(late.status).toBe(403);
			expect(await late.json()).toEqual({ error: "binding_mismatch" });
			expect(w.store.listAgentRequests(w.conv).requests.length).toBe(1);
		} finally { await w.close(); }
	} },
	{ name: "Q-20 cleanup of a snapshot that a live grant keeps refuses with 409 artifact_busy and moves nothing", async run(m) {
		// Given: the request has ended but the target's read grant is still live.
		const s = await sharedSnapshot(m);
		try {
			await endRequest(s);
			const { w, artifact } = s;
			expect(w.store.agentArtifactGrant(artifact.artifactId, w.targetConv, s.requestId)?.revoked).toBe(false);
			// When: the operator selects it in housekeeping, and the Trash move is asked for directly.
			const cleaned = await housekeepingHttp(m, w)(artifact.artifactId);
			let refused: unknown;
			const sealed = new m.AgentContentFiles(w.files.root).list([".collaboration", "artifacts"]).find((entry) => entry.name === s.sealed)?.identity ?? "";
			try { w.ingress.trashCleanup(artifact.artifactId, sealed); } catch (error) { refused = error; }
			// Then: housekeeping does not offer it, the move is refused with 409, and the bytes stay committed.
			expect(cleaned.status).toBe(200);
			expect(await cleaned.json()).toEqual({ cleaned: [], failed: [], kept: [], missing: [`agent-collaboration:${artifact.artifactId}`] });
			expect(refused).toMatchObject({ code: "artifact_busy", status: 409 });
			expect(w.store.agentArtifact(artifact.artifactId)?.state).toBe("committed");
			expect(existsSync(join(w.files.root, ".collaboration", "artifacts", s.sealed))).toBe(true);
		} finally { await s.w.close(); }
	} },
	{ name: "Q-20 after release and Trash every artifact read answers HTTP 410 and the tombstone keeps its digest", async run(m) {
		// Given: the grant released and the snapshot moved to the Trash.
		const s = await sharedSnapshot(m);
		try {
			await releaseAndTrash(m, s);
			const { w, artifact, requestId } = s;
			// When: the owner and the recipient's agent page read it again.
			const owner = await w.ingress.handleOwner(new Request(`http://localhost/api/agent-collaboration/artifacts/${artifact.artifactId}`), true);
			const page = await agentsHttp(m, w)("GET", `/api/agents/${w.target}/files/download?artifactId=${artifact.artifactId}&requestId=${requestId}`);
			// Then: both answer 410 artifact_revoked, and the tombstone keeps ID, request and digest.
			expect([owner.status, await owner.json()]).toEqual([410, { error: "artifact_revoked" }]);
			expect([page.status, await page.json()]).toEqual([410, { error: "artifact_revoked" }]);
			expect(w.store.agentArtifact(artifact.artifactId)).toMatchObject({ id: artifact.artifactId, requestId, sha256: artifact.sha256, state: "trashed" });
			expect(readFileSync(join(w.files.root, ".collaboration", "trash", s.sealed), "utf8")).toBe("INPUT_292");
			const listed = await w.ingress.handleOwner(new Request(`http://localhost/api/agent-collaboration/requests?conv=${w.conv}`), true);
			expect((await listed.json()).requests.map((r: { requestId: string; files: string[] }) => [r.requestId, r.files])).toEqual([[requestId, [artifact.artifactId]]]);
		} finally { await s.w.close(); }
	} },
	{ name: "Q-20 re-sending the old submission after Trash returns its receipt and starts no new execution", async run(m) {
		// Given: the trashed snapshot and its ended request.
		const s = await sharedSnapshot(m);
		try {
			await releaseAndTrash(m, s);
			const { w, artifact, requestId } = s;
			const activations = w.store.agentActivations(requestId).length;
			// When: the same native tool call is sent again with the same arguments.
			const again = await w.execute("request", { agentId: w.target, kind: "task", text: "use the brief", files: [artifact.artifactId] }, "q20-native");
			// Then: 200 with the original request ID; no request, activation or state change follows.
			expect(again.status).toBe(200);
			expect((await again.json()).requestId).toBe(requestId);
			expect(w.store.listAgentRequests(w.conv).requests.map(r => r.id)).toEqual([requestId]);
			expect(w.store.agentActivations(requestId).length).toBe(activations);
			expect(w.store.getAgentRequest(requestId)?.state).toBe("cancelled");
		} finally { await s.w.close(); }
	} },
	{ name: "Q-20 the source copy the recipient already received survives Trash", async run(m) {
		// Given: the recipient's copy in its knowledge, then the original released and trashed.
		const s = await sharedSnapshot(m);
		try {
			await releaseAndTrash(m, s);
			const { w, copy } = s;
			const http = agentsHttp(m, w);
			// When: the recipient's files are listed and its copy downloaded through /api/agents.
			const tree = await http("GET", `/api/agents/${w.target}/files`);
			const download = await http("GET", `/api/agents/${w.target}/files/download?path=${encodeURIComponent(copy.path)}`);
			// Then: the copy is still listed as a collaboration copy and has the original bytes.
			expect(tree.status).toBe(200);
			expect((await tree.json()).filter((e: { path: string }) => e.path === copy.path).map((e: { origin?: string }) => e.origin)).toEqual(["collaboration-copy"]);
			expect(download.status).toBe(200);
			expect(await download.text()).toBe("INPUT_292");
		} finally { await s.w.close(); }
	} },
];
