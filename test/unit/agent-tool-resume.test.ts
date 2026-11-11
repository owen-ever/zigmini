import { afterEach, expect, test } from "bun:test";
import { createSecretKey, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as resume from "../../host/omo-bridge/agent-tool-permissions.ts";
import { managedCallBodyDigest, managedCallSignature, type ManagedCallIdentity } from "../../src/agent/managed-call.ts";
import { AgentToolBindings, AgentToolInternalApi } from "../../src/hub.ts";
import { Store } from "../../src/store.ts";
import { GUARDS, KEY } from "./agent-tool-resume.guards.ts";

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
	return { store, send, grant, requestBody, retire: () => { live = false; } };
}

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
	expect(policy.body).toEqual({ revision: 1, grants: [{ toolName: "edit", resources: [] }], missing: "hold" });
	expect((await w.send("start", { invocationId, executorGeneration: 1 })).body.error).toBe("policy_conflict");
	expect((await w.send("policyAck", { revision: 1 })).body).toEqual({ revision: 1 });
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
	expect((await w.send("policyAck", { revision: 1 })).status).toBe(200);
	w.store.toolPermissions.revokeGrant("agent-b", grantId, { operationId: crypto.randomUUID(), expectedRevision: 1 }, OWNER);
	expect((await w.send("start", { invocationId, executorGeneration: 1 })).body).toEqual({ state: "cancelled", reason: "cancelled" });
	expect((await w.send("policyAck", { revision: 1 })).body.error).toBe("policy_conflict");
	expect((await w.send("policyAck", { revision: 2 })).status).toBe(200);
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
