import { afterEach, expect, test } from "bun:test";
import { createSecretKey, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as bridge from "../../host/omo-bridge/agent-tool-permissions.ts";
import * as delivery from "../../src/agent/tool-delivery.ts";
import { managedCallBodyDigest, managedCallSignature, type ManagedCallIdentity } from "../../src/agent/managed-call.ts";
import { AgentToolBindings, AgentToolInternalApi } from "../../src/hub.ts";
import { Store } from "../../src/store.ts";
import { GUARDS, KEY } from "./agent-tool-resume.guards.ts";

const resume = { ...bridge, ...delivery };
const modules = { ...resume, src: { store: await import("../../src/store.ts"), decisions: await import("../../src/decisions.ts"), tools: await import("../../src/agent/tool-permissions.ts") } };
for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(modules));

const TOKEN = "t".repeat(32);
const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "gen-1", sessionRef: "web:abc" } as const;
const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); });

function world(role: "agent" | "main" = "agent") {
	const dir = mkdtempSync(join(tmpdir(), "zgw-agent-tool-resume-"));
	const store = new Store(dir);
	store.createConversation("agent-conv", "agent");
	// The request route takes the original input from the signed native input of the call's turn, which Hub.prompt recorded as this
	// conversation's owner input (C3; agent isolation todo 3: message.user, then main.input with that input id).
	const userSeq = store.appendEvent("agent-conv", "message.user", { text: "run it" }).seq;
	store.appendEvent("agent-conv", "main.input", { origin: "user", input_ref: { message_seq: userSeq }, input_id: "input-1", wire_message: "run it", native_identity: true });
	let live = true;
	const bindings = new AgentToolBindings();
	const issued = bindings.bind({ role, agentId: role === "agent" ? "agent-b" : null, convId: "agent-conv", convEpoch: 1, lifecycleEpoch: 1,
		sessionPath: "/sessions/agent.jsonl", durableSessionId: "durable-b" }, () => live);
	const api = new AgentToolInternalApi({ store, resolver: bindings.resolver, omoToken: TOKEN, changed: () => {}, policy: resume.enginePolicy });
	cleanups.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
	let call = 0;
	const send = async (route: keyof typeof resume.AGENT_TOOL_ROUTES, body: unknown, over: { nonce?: string; bearer?: string; toolCallId?: string } = {}) => {
		const path = resume.AGENT_TOOL_ROUTES[route];
		const method = route === "policy" ? "GET" : "POST";
		const bytes = new TextEncoder().encode(method === "GET" ? "" : JSON.stringify(body));
		const toolCallId = over.toolCallId ?? `tc-${++call}`;
		const identity: ManagedCallIdentity = { ...issued.identity, inputId: "input-1", toolCallId, logicalCallId: resume.agentToolCall(toolCallId), activationId: null };
		const content = { nonce: over.nonce ?? randomBytes(32).toString("hex"), bodySha256: managedCallBodyDigest(bytes) };
		const mac = managedCallSignature({ identity, secret: createSecretKey(Buffer.from(issued.secret, "hex")) },
			{ method, route: path, operation: `agent_tool.${route}`, body: bytes }, content);
		const req = new Request(`http://127.0.0.1:8700${path}`, { method, ...(method === "GET" ? {} : { body: bytes }), headers: {
			authorization: `Bearer ${over.bearer ?? TOKEN}`, "x-zigmini-managed-call": Buffer.from(JSON.stringify({ version: 1, identity, ...content, mac })).toString("base64") } });
		const response = await api.handle(req, true);
		return { status: response.status, body: await response.json() as Record<string, unknown> };
	};
	const requestBody = { agentId: "agent-a", originInputSeq: 1, toolKey: KEY, operation: "edit", args: { path: "a.md" }, scope: { paths: ["a.md"] } };
	const grant = async () => {
		const requested = await send("request", requestBody);
		const decisionId = String(requested.body.decisionId);
		const record = store.toolPermissions.requestByDecision(decisionId)!;
		const answered = store.answerAgentToolDecision(decisionId, { expectedRevision: store.getDecision(decisionId)!.revision, submissionId: crypto.randomUUID(),
			mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: record.proposalDigest } } }, OWNER);
		return { requested, invocationId: answered.result!.invocationId!, grantId: answered.result!.grantId! };
	};
	// The Hub records a managed session's two-step ACK (BC2): the install, then the activate of exactly that install.
	const ack = (revision: number) => {
		const acked = { revision, digest: "a".repeat(64), binding: "b".repeat(64) };
		store.toolPermissions.installPolicy("durable-b", "agent-b", acked);
		return store.toolPermissions.activatePolicy("durable-b", "agent-b", acked);
	};
	return { store, send, grant, ack, requestBody, userSeq, retire: () => { live = false; } };
}

test("D2: the request route stores the engine operation of the held call and the trusted original input, never the body's", async () => {
	const w = world();
	const requested = await w.send("request", { ...w.requestBody, originInputSeq: 999 }, { toolCallId: "call_held" });
	expect(requested.status).toBe(200);
	const record = w.store.toolPermissions.requestByDecision(String(requested.body.decisionId))!;
	const db = (w.store as unknown as { db: import("bun:sqlite").Database }).db;
	expect(db.query<{ origin_input_seq: number }, [string]>("SELECT origin_input_seq FROM agent_tool_requests WHERE decision_id = ?")
		.get(String(requested.body.decisionId))?.origin_input_seq).toBe(w.userSeq);
	const answered = w.store.answerAgentToolDecision(String(requested.body.decisionId), { expectedRevision: w.store.getDecision(String(requested.body.decisionId))!.revision,
		submissionId: crypto.randomUUID(), mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: record.proposalDigest } } }, OWNER);
	// The deliverer executes exactly the operation the engine holds (agent-session.js agent-op:<toolCallId>).
	expect(w.store.toolPermissions.deliveryTarget(answered.result!.invocationId!)?.operationId).toBe("agent-op:call_held");
});

test("D2: a conversation without an accepted owner input has no original input and the request is refused", async () => {
	const w = world();
	const dir = mkdtempSync(join(tmpdir(), "zgw-agent-tool-noinput-"));
	const store = new Store(dir);
	cleanups.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
	store.createConversation("agent-conv", "agent");
	const bindings = new AgentToolBindings();
	const issued = bindings.bind({ role: "agent", agentId: "agent-b", convId: "agent-conv", convEpoch: 1, lifecycleEpoch: 1, sessionPath: "/s.jsonl", durableSessionId: "d" }, () => true);
	const api = new AgentToolInternalApi({ store, resolver: bindings.resolver, omoToken: TOKEN, changed: () => {}, policy: resume.enginePolicy });
	const bytes = new TextEncoder().encode(JSON.stringify(w.requestBody));
	const identity: ManagedCallIdentity = { ...issued.identity, inputId: "i", toolCallId: "tc", logicalCallId: resume.agentToolCall("tc"), activationId: null };
	const content = { nonce: randomBytes(32).toString("hex"), bodySha256: managedCallBodyDigest(bytes) };
	const mac = managedCallSignature({ identity, secret: createSecretKey(Buffer.from(issued.secret, "hex")) },
		{ method: "POST", route: resume.AGENT_TOOL_ROUTES.request, operation: "agent_tool.request", body: bytes }, content);
	const response = await api.handle(new Request(`http://127.0.0.1:8700${resume.AGENT_TOOL_ROUTES.request}`, { method: "POST", body: bytes, headers: {
		authorization: `Bearer ${TOKEN}`, "x-zigmini-managed-call": Buffer.from(JSON.stringify({ version: 1, identity, ...content, mac })).toString("base64") } }), true);
	expect(response.status).toBe(409);
	expect(await response.json()).toEqual({ error: "tool_request_origin_unknown" });
});

test("D1: the policy read names each granted tool's operations so zgw_aside can refuse an operation the grant does not name", async () => {
	const w = world();
	await w.grant();
	const policy = await w.send("policy", null);
	expect(policy.status).toBe(200);
	expect(policy.body.operations).toEqual({ edit: ["edit"] });
	expect(policy.body.missing).toBe("hold");
});

test("request binds the agent from the signed identity, never from the body", async () => {
	const w = world();
	const { requested } = await w.grant();
	expect(requested.status).toBe(200);
	expect(requested.body.state).toBe("permission_pending");
	const record = w.store.toolPermissions.requestByDecision(String(requested.body.decisionId))!;
	expect(record.agentId).toBe("agent-b");
	expect(record.convId).toBe("agent-conv");
});

test("policy -> ACK -> reserve -> start -> result stores the result and one continuation", async () => {
	const w = world();
	const { invocationId } = await w.grant();
	const policy = await w.send("policy", null);
	// The agent never answered a migration card (legacy), so its pre-294 tools stay allowed by name next to the grant.
	expect(policy.body).toEqual({ revision: 1, grants: [{ toolName: "edit", resources: [] }], missing: "hold", operations: { edit: ["edit"] }, legacy: [...delivery.LEGACY_SESSION_TOOLS] });
	expect((await w.send("start", { invocationId, executorGeneration: 1 })).body.error).toBe("policy_conflict");
	expect(w.ack(1)).toEqual({ revision: 1, state: "applied" });
	expect((await w.send("reserve", { invocationId, executorGeneration: 1 })).body.state).toBe("reserved");
	expect((await w.send("start", { invocationId, executorGeneration: 1 })).body).toEqual({ state: "started" });
	const result = await w.send("result", { invocationId, executorGeneration: 1, state: "succeeded", resultRef: "sha256:r" });
	expect(result.status).toBe(200);
	expect(typeof result.body.continuationId).toBe("string");
	const again = await w.send("result", { invocationId, executorGeneration: 1, state: "succeeded", resultRef: "sha256:r" });
	expect(again.body.continuationId).toBe(result.body.continuationId);
});

test("start needs the ACK of the current revision; after a revoke the cancelled row wins over the stale ACK and nothing runs", async () => {
	const w = world();
	const { invocationId, grantId } = await w.grant();
	expect((await w.send("reserve", { invocationId, executorGeneration: 1 })).status).toBe(200);
	expect((await w.send("start", { invocationId, executorGeneration: 1 })).body.error).toBe("policy_conflict");
	w.ack(1);
	w.store.toolPermissions.revokeGrant("agent-b", grantId, { operationId: crypto.randomUUID(), expectedRevision: 1 }, OWNER);
	expect((await w.send("start", { invocationId, executorGeneration: 1 })).body).toEqual({ state: "cancelled", reason: "cancelled" });
	expect(() => w.ack(1)).toThrow("policy_conflict");
	w.ack(2);
	expect((await w.send("start", { invocationId, executorGeneration: 1 })).body).toEqual({ state: "cancelled", reason: "cancelled" });
	expect(w.store.toolPermissions.invocation(invocationId)!.state).toBe("cancelled");
});

test("credentials: bearer, binding liveness, replayed nonce, main role and another agent's invocation are refused", async () => {
	const w = world();
	const { invocationId } = await w.grant();
	expect((await w.send("policy", null, { bearer: "x".repeat(32) })).status).toBe(401);
	const nonce = randomBytes(32).toString("hex");
	expect((await w.send("policy", null, { nonce })).status).toBe(200);
	expect((await w.send("policy", null, { nonce })).body.error).toBe("nonce_reused");
	w.retire();
	expect((await w.send("policy", null)).body.error).toBe("binding_mismatch");
	const main = world("main");
	expect((await main.send("request", main.requestBody)).body.error).toBe("binding_mismatch");
	const other = world();
	expect((await other.send("reserve", { invocationId, executorGeneration: 1 })).body.error).toBe("invocation_not_found");
});

test("runConfined runs item 6 runRestricted through the engine exec-session handle", async () => {
	const seen: { argv: readonly string[]; stdin: string }[] = [];
	const result = await resume.runConfined({ spawn: (argv, options) => {
		seen.push({ argv, stdin: options.stdin });
		return { stdout: new Response("ok\n").body!, stderr: new Response("").body!, exited: Promise.resolve(0), kill: () => {} };
	} }, { root: "/private/tmp/zgw-root", shell: "bash", script: "echo ok" });
	expect(result).toEqual({ exitCode: 0, stdout: "ok\n", stderr: "", timedOut: false });
	expect(seen[0]!.argv[0]).toBe("/usr/bin/sandbox-exec");
	expect(seen[0]!.stdin).toBe("ignore");
});
