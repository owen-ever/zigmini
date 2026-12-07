import { expect, test } from "bun:test";
import { createSecretKey, randomBytes } from "node:crypto";
import * as decisions from "../../src/decisions.ts";
import * as managedCall from "../../src/agent/managed-call.ts";
import * as store from "../../src/store.ts";
import * as tools from "../../src/agent/tool-permissions.ts";
import { AgentToolBindings, AgentToolInternalApi } from "../../src/hub.ts";
import { enginePolicy } from "../../src/agent/tool-delivery.ts";
import { OWNER, withWorld } from "./agent-tool-permissions.guards.ts";

// Plan agent-isolation-review-20261114 todo 1, attempt 2 (operator decision 2026-11-21, command_seq 64): the request route makes no card
// for a tool an agent may never hold, and a stored grant of such a tool is neither listed as active nor delivered. thread_close and
// thread_archive stay grantable and, since todo 16, are delivered (the engine runs them only on a thread the agent owns). The real-engine
// side is test/contract/agent-tool-policy-gate.contract.test.ts and test/contract/agent-thread-ownership.contract.test.ts.

const modules = { store, decisions, tools };
const key = (originalName: string, sourceKind = "builtin", ownerId = "engine") => ({ sourceKind, ownerId, originalName, registrationDigest: "d".repeat(64) });
const db = (s: store.Store) => (s as unknown as { db: import("bun:sqlite").Database }).db;

test("T01 attempt 2 route: a request for a tool an agent may never hold makes no card; thread_close and an ordinary tool still do", async () => {
	await withWorld(modules, async (t) => {
		const seq = t.store.appendEvent("agent-conv", "message.user", { text: "u1" }).seq;
		t.store.appendEvent("agent-conv", "main.input", { origin: "user", input_ref: { message_seq: seq }, session_path: "/sessions/agent.jsonl", input_id: "input-u1",
			wire_message: "u1", native_identity: true });
		const bindings = new AgentToolBindings();
		const issued = bindings.bind({ role: "agent", agentId: "agent-b", convId: "agent-conv", convEpoch: 1, lifecycleEpoch: 1, sessionPath: "/sessions/agent.jsonl",
			durableSessionId: "durable-b" }, () => true);
		const api = new AgentToolInternalApi({ store: t.store, resolver: bindings.resolver, omoToken: "t".repeat(32), changed: () => {}, policy: enginePolicy });
		let call = 0;
		const send = async (toolKey: ReturnType<typeof key>, operation: string) => {
			const toolCallId = `call_${++call}`;
			const bytes = new TextEncoder().encode(JSON.stringify({ toolKey, operation, args: { n: call }, scope: null }));
			const identity = { ...issued.identity, inputId: "input-u1", toolCallId, logicalCallId: `agent-tool:${toolCallId}`, activationId: null };
			const content = { nonce: randomBytes(32).toString("hex"), bodySha256: managedCall.managedCallBodyDigest(bytes) };
			const mac = managedCall.managedCallSignature({ identity, secret: createSecretKey(Buffer.from(issued.secret, "hex")) },
				{ method: "POST", route: "/internal/agent-tools/request", operation: "agent_tool.request", body: bytes }, content);
			const response = await api.handle(new Request("http://127.0.0.1:8700/internal/agent-tools/request", { method: "POST", body: bytes, headers: {
				authorization: `Bearer ${"t".repeat(32)}`, "x-zigmini-managed-call": Buffer.from(JSON.stringify({ version: 1, identity, ...content, mac })).toString("base64") } }), true);
			const body = await response.json() as { state?: unknown; error?: unknown };
			return [response.status, response.status === 200 ? body.state : body.error];
		};
		expect(await send(key("js_kernel_guard"), "execute")).toEqual([403, "tool_not_grantable"]);
		expect(await send(key("thread_bind"), "control_owned")).toEqual([403, "tool_not_grantable"]);
		expect(await send(key("web_search_exa"), "search")).toEqual([403, "tool_not_grantable"]);
		expect(await send(key("zgw_work_report", "gateway", "gateway"), "report")).toEqual([403, "tool_not_grantable"]);
		// The engine matches the name, so another source's key with a prohibited name is refused too.
		expect(await send(key("js_kernel_guard", "extension", "cli:evil.ts"), "invoke_exact")).toEqual([403, "tool_not_grantable"]);
		// Todo 30 (bug 549): the engine browser and desktop tools have no enforcing adapter, so a held call of them makes no card.
		for (const name of ["computer", "omo_browser_bridge", "omo_desktop_toolkit"]) expect(await send(key(name), "act")).toEqual([403, "tool_not_grantable"]);
		expect(t.count("agent_tool_requests")).toBe(0);
		expect(await send(key("thread_close"), "control_owned")).toEqual([200, "permission_pending"]);
		expect(await send(key("read"), "read")).toEqual([200, "permission_pending"]);
		expect(db(t.store).query<{ k: string }, []>("SELECT json_extract(tool_key_json, '$.originalName') AS k FROM agent_tool_requests ORDER BY rowid").all().map((row) => row.k))
			.toEqual(["thread_close", "read"]);
	});
});

test("T01 attempt 2 list: a stored grant of a tool an agent may never hold is listed suspended and never delivered; the row is kept", () => {
	withWorld(modules, (t) => {
		for (const [name, operation] of [["thread_bind", "control_owned"], ["js_kernel_guard", "execute"], ["thread_close", "control_owned"], ["read", "read"]] as const) {
			// Rows stored directly (as before the route refused them, or by an older gateway).
			const req = t.request({ toolKey: key(name), operation, args: { name }, scope: null });
			t.store.answerAgentToolDecision(req.decisionId, { expectedRevision: t.store.getDecision(req.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
				response: { toolGrant: { choice: "allow", proposalDigest: req.proposalDigest } } }, OWNER);
		}
		const listed = Object.fromEntries(t.store.toolPermissions.list("agent-a", null).items.map((row) => [row.toolKey.originalName, row.state]));
		expect(listed).toEqual({ thread_bind: "suspended", js_kernel_guard: "suspended", thread_close: "active", read: "active" });
		expect(db(t.store).query<{ n: number }, []>("SELECT COUNT(*) AS n FROM agent_tool_grants WHERE state = 'active'").get()!.n).toBe(4);
		const { view, grants, mode } = t.store.toolPermissions.policyGrants("agent-a");
		expect(grants.map((row) => row.toolKey.originalName).sort()).toEqual(["js_kernel_guard", "read", "thread_bind", "thread_close"]);
		expect(enginePolicy(view, grants, mode).grants.map((row) => row.toolName).sort()).toEqual(["read", "thread_close"]);
	});
});
