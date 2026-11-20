import { afterEach, expect, test } from "bun:test";
import { createSecretKey, randomBytes } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as bridge from "../../host/omo-bridge/agent-tool-permissions.ts";
import * as delivery from "../../src/agent/tool-delivery.ts";

const resume = { ...bridge, ...delivery };
import * as decisions from "../../src/decisions.ts";
import * as store from "../../src/store.ts";
import * as tools from "../../src/agent/tool-permissions.ts";
import { managedCallBodyDigest, managedCallSignature, type ManagedCallIdentity } from "../../src/agent/managed-call.ts";
import { AgentToolBindings, AgentToolInternalApi, Hub } from "../../src/hub.ts";
import { DialogGate } from "../../src/approvals.ts";
import { OmoClient } from "../../src/omo/client.ts";
import { AgentFileStore } from "../../src/agent/files.ts";
import { startSessionRpc } from "../fixtures/agent-session.ts";
import { OWNER, TOOL_KEY, world } from "./agent-tool-permissions.guards.ts";
import { T03_INPUT, withHeldInspection } from "../fixtures/agent-isolation-t03-held.ts";

// 294 item 5 production wiring: owner answer -> delivery trigger, Hub session bind, persisted policy ACK, full policy read.
const modules = { store, decisions, tools };
const ORIGIN = "http://127.0.0.1:8700";
const TOKEN = "t".repeat(32);
const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

function ledgerWorld() {
	const t = world(modules);
	cleanups.push(t.cleanup);
	return t;
}
const answerBody = (t: ReturnType<typeof world>, decisionId: string, digest: string, choice: "allow" | "deny" = "allow", submissionId = crypto.randomUUID()) =>
	JSON.stringify({ expectedRevision: t.store.getDecision(decisionId)!.revision, submissionId, mode: "answer", response: { toolGrant: { choice, proposalDigest: digest } } });
const post = (t: ReturnType<typeof world>, decisionId: string, body: string) =>
	t.service.handleHttp(new Request(`${ORIGIN}/api/decisions/${decisionId}/answer`, { method: "POST", body }));

test("an owner allow through the decision HTTP path triggers delivery once with the new execution", async () => {
	const t = ledgerWorld();
	const granted: string[] = [];
	t.service.useToolPrincipal(() => OWNER);
	t.service.useToolGranted((invocationId) => { granted.push(invocationId); });
	const req = t.request();
	const body = answerBody(t, req.decisionId, req.proposalDigest);
	expect((await post(t, req.decisionId, body)).status).toBe(200);
	const invocation = t.store.toolPermissions.invocationByRequest(req.id)!;
	expect(granted).toEqual([invocation.id]);
	// The same submission replayed returns the stored receipt and does not deliver again.
	expect((await post(t, req.decisionId, body)).status).toBe(200);
	expect(granted).toEqual([invocation.id]);
});

test("deny and cancel never trigger delivery", async () => {
	const t = ledgerWorld();
	const granted: string[] = [];
	t.service.useToolPrincipal(() => OWNER);
	t.service.useToolGranted((invocationId) => { granted.push(invocationId); });
	const denied = t.request();
	expect((await post(t, denied.decisionId, answerBody(t, denied.decisionId, denied.proposalDigest, "deny"))).status).toBe(200);
	const cancelled = t.request();
	expect((await post(t, cancelled.decisionId, JSON.stringify({ expectedRevision: 1, submissionId: crypto.randomUUID(), mode: "answer", response: { cancelled: true } }))).status).toBe(200);
	expect(granted).toEqual([]);
});

test("a policy ACK survives a gateway restart: a new API over the reopened store starts without a new ACK", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-agent-tool-ack-"));
	cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
	let s = new store.Store(dir);
	s.createConversation("agent-conv", "agent");
	const request = s.createAgentToolRequest({ agentId: "agent-a", convId: "agent-conv", originInputSeq: 1, originKind: "user", durableSessionId: "durable-1",
		logicalCallId: "call-1", sourceToolCallId: "tc-1", toolKey: TOOL_KEY, operation: "read", args: { path: "a.md" }, scope: { paths: ["a.md"] } });
	const answered = s.answerAgentToolDecision(request.decisionId, { expectedRevision: 1, submissionId: crypto.randomUUID(), mode: "answer",
		response: { toolGrant: { choice: "allow", proposalDigest: request.proposalDigest } } }, OWNER);
	const revision = s.toolPermissions.policyGrants("agent-a").view.policyRevision;
	expect(s.toolPermissions.ackPolicy("durable-1", "agent-a", revision)).toEqual({ revision });
	s.close();
	s = new store.Store(dir);
	cleanups.push(() => s.close());
	expect(s.toolPermissions.appliedRevision("durable-1", "agent-a")).toBe(revision);
	const invocationId = answered.result!.invocationId!;
	s.toolPermissions.reserve(invocationId, 1);
	expect(s.toolPermissions.start(invocationId, 1, { durableSessionId: "durable-1" })).toEqual({ state: "started" });
});

test("start with an ACK requirement refuses a missing or stale ACK before any state change", () => {
	const t = ledgerWorld();
	const req = t.request();
	const answered = t.store.answerAgentToolDecision(req.decisionId, JSON.parse(answerBody(t, req.decisionId, req.proposalDigest)), OWNER);
	const id = answered.result!.invocationId!;
	t.store.toolPermissions.reserve(id, 1);
	expect(() => t.store.toolPermissions.start(id, 1, { durableSessionId: "durable-1" })).toThrow("policy_conflict");
	const revision = t.store.toolPermissions.policyGrants("agent-a").view.policyRevision;
	expect(() => t.store.toolPermissions.ackPolicy("durable-1", "agent-a", revision - 1)).toThrow("policy_conflict");
	expect(t.store.toolPermissions.invocation(id)!.state).toBe("reserved");
	t.store.toolPermissions.ackPolicy("durable-1", "agent-a", revision);
	expect(t.store.toolPermissions.start(id, 1, { durableSessionId: "durable-1" })).toEqual({ state: "started" });
});

test("the policy read is complete: 60 active grants are all pushed, none truncated", () => {
	const t = ledgerWorld();
	for (let i = 0; i < 60; i++) {
		const req = t.request({ toolKey: { ...TOOL_KEY, originalName: `tool_${i}` }, scope: { paths: [`p${i}/`] } });
		t.store.answerAgentToolDecision(req.decisionId, JSON.parse(answerBody(t, req.decisionId, req.proposalDigest)), OWNER);
	}
	const { view, grants } = t.store.toolPermissions.policyGrants("agent-a");
	expect(grants).toHaveLength(60);
	expect(resume.enginePolicy(view, grants).grants).toHaveLength(60);
});

test("the delivery target names the operation, conversation and session, and ready invocations are listed per conversation", () => {
	const t = ledgerWorld();
	const req = t.request();
	const answered = t.store.answerAgentToolDecision(req.decisionId, JSON.parse(answerBody(t, req.decisionId, req.proposalDigest)), OWNER);
	const id = answered.result!.invocationId!;
	expect(t.store.toolPermissions.deliveryTarget(id)).toEqual({ invocationId: id, operationId: "call-1", agentId: "agent-a", convId: "agent-conv",
		durableSessionId: "durable-1", collaboration: false,
		binding: { toolCallId: "tc-1", toolName: TOOL_KEY.originalName, args: { path: "notes/a.md" }, durableSessionId: "durable-1", originClientInputId: null } });
	expect(t.store.toolPermissions.readyInvocations("agent-conv")).toEqual([id]);
	expect(t.store.toolPermissions.readyInvocations("other")).toEqual([]);
});

test("the production deliverer runs a granted call through the engine, persists the ACK, and skips collaboration", async () => {
	const t = ledgerWorld();
	const engineCalls: string[] = [];
	const command = async (type: string, params: Record<string, unknown>) => {
		engineCalls.push(type);
		if (type === "zgw.agent_tool_policy") return { revision: (params.policy as { revision: number }).revision };
		if (type === "zgw.agent_tool_execute") return { executed: true, state: "succeeded", result: { content: [] } };
		if (type === "zgw.agent_tool_resume") return { accepted: true, duplicate: false };
		return {};
	};
	// Agent isolation todo 3: the engine's held call is the card's call from the card's native input (t03 inspection).
	const deliverer = resume.createAgentToolDeliverer({ ledger: t.store.toolPermissions, engine: () => withHeldInspection(command, () => t.store), generation: 5 });
	const req = t.request({ originClientInputId: T03_INPUT });
	const id = t.store.answerAgentToolDecision(req.decisionId, JSON.parse(answerBody(t, req.decisionId, req.proposalDigest)), OWNER).result!.invocationId!;
	expect((await deliverer.deliver(id)).state).toBe("resumed");
	expect(engineCalls.filter((type) => type === "zgw.agent_tool_execute")).toHaveLength(1);
	expect(t.store.toolPermissions.appliedRevision("durable-1", "agent-a")).toBe(t.store.toolPermissions.policyGrants("agent-a").view.policyRevision);
	const collab = t.request({ originKind: "agent_collaboration", collaborationRequestId: "c-1", activationId: "a-1" });
	const collabId = t.store.answerAgentToolDecision(collab.decisionId, JSON.parse(answerBody(t, collab.decisionId, collab.proposalDigest)), OWNER).result!.invocationId!;
	expect(await deliverer.deliver(collabId)).toEqual({ state: "collaboration_owned" });
	expect(engineCalls.filter((type) => type === "zgw.agent_tool_execute")).toHaveLength(1);
	expect(t.store.toolPermissions.invocation(collabId)!.state).toBe("ready");
});

test("an agent session opened by the Hub is bound for /internal/agent-tools and a signed call is accepted", async () => {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-tool-bind-")));
	const s = new store.Store(join(home, "data"));
	const files = new AgentFileStore({ ZIGMINI_HOME: home });
	const rpc = startSessionRpc();
	const bindings = new AgentToolBindings();
	const ready: string[] = [];
	const hub = new Hub(s, new DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: join(home, "work"), sessionDir: join(home, "sessions"), permissionPreset: "read-only", sttLanguage: "ko", agents: files,
			agentTools: { bindings, ready: (conv) => ready.push(conv) } }, () => {});
	const opened = Promise.withResolvers<void>();
	const client = new OmoClient(rpc.url, "fixture", { onEvent: (event) => hub.onEvent(event),
		onStatus(status) { if (status === "ready") void hub.onOmoStatus(status).then(() => opened.resolve(), opened.reject); } });
	hub.attachOmo(client);
	client.start();
	cleanups.push(async () => { client.stop(); await hub.onOmoStatus("disconnected"); rpc.stop(); s.close(); rmSync(home, { recursive: true, force: true }); });
	await Promise.race([opened.promise, new Promise((_, reject) => setTimeout(() => reject(new Error("timeout:omo_ready")), 10_000))]);
	const id = files.create("---\nname: Coach\ndescription: Practice\n---\nROLE_FIXTURE\n");
	const conv = hub.createConversation("Coach", id);
	await hub.commands(conv.id);
	const bind = rpc.calls.find((call) => call.type === "extension_request" && call.name === "zgw.agent_tool_bind");
	expect(bind).toBeDefined();
	const data = bind!.data as { secret: string; identity: Omit<ManagedCallIdentity, "inputId" | "toolCallId" | "logicalCallId" | "activationId"> };
	expect(data.identity).toMatchObject({ role: "agent", agentId: id, convId: conv.id });
	expect(ready).toEqual([conv.id]);
	const api = new AgentToolInternalApi({ store: s, resolver: bindings.resolver, omoToken: TOKEN, changed: () => {}, policy: resume.enginePolicy });
	const identity: ManagedCallIdentity = { ...data.identity, inputId: "input-1", toolCallId: "tc-1", logicalCallId: resume.agentToolCall("tc-1"), activationId: null };
	const body = new Uint8Array();
	const content = { nonce: randomBytes(32).toString("hex"), bodySha256: managedCallBodyDigest(body) };
	const mac = managedCallSignature({ identity, secret: createSecretKey(Buffer.from(data.secret, "hex")) },
		{ method: "GET", route: resume.AGENT_TOOL_ROUTES.policy, operation: "agent_tool.policy", body }, content);
	const response = await api.handle(new Request(`${ORIGIN}${resume.AGENT_TOOL_ROUTES.policy}`, { headers: { authorization: `Bearer ${TOKEN}`,
		"x-zigmini-managed-call": Buffer.from(JSON.stringify({ version: 1, identity, ...content, mac })).toString("base64") } }), true);
	expect(response.status).toBe(200);
});

test("B1 live: under a read-only gateway the Hub opens a managed agent's session full-access and a legacy agent's with the gateway preset", async () => {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-tool-preset-")));
	const s = new store.Store(join(home, "data"));
	const files = new AgentFileStore({ ZIGMINI_HOME: home });
	const rpc = startSessionRpc();
	const hub = new Hub(s, new DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: join(home, "work"), sessionDir: join(home, "sessions"), permissionPreset: "read-only", sttLanguage: "ko", agents: files,
			agentTools: { bindings: new AgentToolBindings(), ready: () => {} } }, () => {});
	const opened = Promise.withResolvers<void>();
	const client = new OmoClient(rpc.url, "fixture", { onEvent: (event) => hub.onEvent(event),
		onStatus(status) { if (status === "ready") void hub.onOmoStatus(status).then(() => opened.resolve(), opened.reject); } });
	hub.attachOmo(client);
	client.start();
	cleanups.push(async () => { client.stop(); await hub.onOmoStatus("disconnected"); rpc.stop(); s.close(); rmSync(home, { recursive: true, force: true }); });
	await Promise.race([opened.promise, new Promise((_, reject) => setTimeout(() => reject(new Error("timeout:omo_ready")), 10_000))]);
	const presetOf = (convId: string) => (rpc.calls.find((call) => call.type === "open_session" &&
		(call.context as { zgw_conv?: string } | undefined)?.zgw_conv === convId) as { permissionPreset?: unknown } | undefined)?.permissionPreset;
	const managed = files.create("---\nname: Managed\ndescription: New\n---\nROLE_FIXTURE\n");
	s.toolPermissions.startManaged(managed);
	const managedConv = hub.createConversation("Managed", managed);
	await hub.commands(managedConv.id);
	const legacy = files.create("---\nname: Legacy\ndescription: Old\n---\nROLE_FIXTURE\n");
	const legacyConv = hub.createConversation("Legacy", legacy);
	await hub.commands(legacyConv.id);
	expect([presetOf(managedConv.id), presetOf(legacyConv.id)]).toEqual(["full-access", "read-only"]);
	// The managed session's adapter is told that the agent authority governs it (it then asks external_directory itself).
	const authorityOf = (convId: string) => (rpc.calls.find((call) => call.type === "open_session" &&
		(call.context as { zgw_conv?: string } | undefined)?.zgw_conv === convId)?.context as { zgw_tool_authority?: unknown } | undefined)?.zgw_tool_authority;
	expect([authorityOf(managedConv.id), authorityOf(legacyConv.id)]).toEqual(["managed", undefined]);
});
