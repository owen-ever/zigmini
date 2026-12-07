import { expect, test } from "bun:test";
import * as hub from "../../src/hub.ts";
import * as approvals from "../../src/approvals.ts";
import * as files from "../../src/agent/files.ts";
import * as definition from "../../src/agent/definition.ts";
import * as decisions from "../../src/decisions.ts";
import * as store from "../../src/store.ts";
import * as tools from "../../src/agent/tool-permissions.ts";
import * as delivery from "../../src/agent/tool-delivery.ts";
import * as catalog from "../../src/agent/tool-catalog.ts";
import * as request from "../../host/omo-bridge/agent-tool-request.ts";
import * as control from "../../host/omo-bridge/agent-control.ts";
import { userTurn, withAgent } from "../fixtures/agent-control.ts";
import { GUARDS } from "./agent-tool-request.guards.ts";
import { GUARDS as T02_GUARDS, HUB_GUARDS as T02_HUB_GUARDS } from "./agent-isolation-t02.guards.ts";
import { OWNER, withWorld } from "./agent-tool-permissions.guards.ts";

const modules = { store, decisions, tools, delivery, catalog, request };
for (const guard of GUARDS) test(`agent tool request guard: ${guard.name}`, () => guard.run(modules));
const t02 = { delivery, control, catalog, tools, store, decisions, definition, hub: async () => ({ hub, approvals, files }),
	engine: async () => { throw new Error("engine guards run in test/contract/agent-tool-authority-boundary.contract.inproc.ts"); } };
for (const guard of [...T02_GUARDS, ...T02_HUB_GUARDS]) test(`agent isolation todo 2 guard: ${guard.name}`, () => guard.run(t02));

type Registered = { name: string; execute(id: string, params: Record<string, unknown>): Promise<{ details: Record<string, unknown> }> };

function session(policy: unknown, card: () => Promise<unknown> = async () => ({ requestId: "req-1" })) {
	const registered = new Map<string, Registered>();
	const entries: [string, Record<string, unknown>][] = [];
	const sent: [string, string, unknown][] = [];
	request.registerToolRequest({ registerTool: (tool) => registered.set(tool.name, tool as unknown as Registered), appendEntry: (name, data) => entries.push([name, data as Record<string, unknown>]) }, {
		gateway: async (route, toolCallId, body) => { sent.push([route, toolCallId, body]); return route === "policy" ? policy : card(); },
		info: (name) => name === "zgw_aside" ? { parameters: catalog.ASIDE_PARAMETERS, source: "extension" } : undefined,
	});
	return { tool: (name: string) => registered.get(name)!, entries, sent, registered };
}

test("zgw_tool_request: an operation the agent lacks becomes one card and one held status call; an allow runs that status call", async () => {
	const s = session({ missing: "hold", operations: {} });
	expect([...s.registered.keys()].sort()).toEqual(["zgw_tool_catalog", "zgw_tool_request", "zgw_tool_status"]);
	const out = await s.tool("zgw_tool_request").execute("tc-1", { tool: "zgw_aside", operation: "screenshot", reason: "read the page" });
	expect(out.details).toMatchObject({ ok: false, state: "permission_pending", requestId: "req-1", operationId: "agent-op:tc-1" });
	expect(s.entries).toEqual([["agent_tool_operation", { operationId: "agent-op:tc-1", requestId: "agent-tool-request:agent-op:tc-1", toolName: "zgw_tool_status",
		toolCallId: "tc-1", input: { tool: "zgw_aside" }, path: "direct" }]]);
	const body = s.sent.find(([route]) => route === "request")![2] as Record<string, unknown>;
	expect(body).toEqual({ operation: "view", toolKey: catalog.agentToolKey("zgw_aside")!.toolKey, args: { tool: "zgw_aside", operation: "view", reason: "read the page" }, scope: null });
	// The same call again records nothing new (the engine finds one held operation per call).
	await s.tool("zgw_tool_request").execute("tc-1", { tool: "zgw_aside", operation: "view" });
	expect(s.entries).toHaveLength(1);
});

test("zgw_tool_request: a held tool needs no card for any of its operations; blocked access and an unknown operation are refused without a card", async () => {
	const held = session({ missing: "hold", operations: { web_search: ["search"], read: ["list"] } });
	expect((await held.tool("zgw_tool_request").execute("tc-2", { tool: "web_search", operation: "search" })).details).toEqual({ ok: true, state: "granted", tool: "web_search" });
	// A permission is per tool: holding one operation of read means read is held, so asking for another operation opens no card.
	expect((await held.tool("zgw_tool_request").execute("tc-2b", { tool: "read", operation: "read" })).details).toEqual({ ok: true, state: "granted", tool: "read" });
	expect((await held.tool("zgw_tool_request").execute("tc-2c", { tool: "read" })).details).toEqual({ ok: true, state: "granted", tool: "read" });
	const blocked = session({ missing: "deny", operations: {} });
	expect((await blocked.tool("zgw_tool_request").execute("tc-3", { tool: "read", operation: "read" })).details).toEqual({ ok: false, refused: "permission_denied", reason: "agent_access_blocked" });
	const unknown = await held.tool("zgw_tool_request").execute("tc-4", { tool: "bash", operation: "execute" });
	expect(unknown.details.refused).toBe("unknown_tool_operation");
	expect([...held.sent, ...blocked.sent].filter(([route]) => route === "request")).toEqual([]);
	expect([...held.entries, ...blocked.entries]).toEqual([]);
});

test("zgw_tool_request: a refused card lets the same call ask again; catalog and status read the live policy", async () => {
	let fail = true;
	const s = session({ missing: "hold", operations: { read: ["list"] } }, async () => { if (fail) throw new Error("tool_request_invalid"); return { requestId: "req-2" }; });
	expect((await s.tool("zgw_tool_request").execute("tc-5", { tool: "write", operation: "write" })).details).toMatchObject({ refused: "permission_request_failed", reason: "tool_request_invalid" });
	fail = false;
	expect((await s.tool("zgw_tool_request").execute("tc-5", { tool: "write", operation: "write" })).details).toMatchObject({ state: "permission_pending", requestId: "req-2" });
	// Without an operation the card records the tool's first catalog operation; the permission still covers the whole tool.
	expect((await s.tool("zgw_tool_request").execute("tc-5b", { tool: "zgw_aside" })).details).toMatchObject({ state: "permission_pending", requestId: "req-2" });
	expect(s.sent.filter(([route]) => route === "request").map(([, , body]) => (body as { operation: string }).operation)).toEqual(["write", "write", "read"]);
	const listed = (await s.tool("zgw_tool_catalog").execute("tc-6", {})).details as { tools: { tool: string; granted: string[] }[] };
	expect(listed.tools.map((row) => [row.tool, row.granted])).toEqual(catalog.AGENT_TOOLS.map((row) => [row.name, row.name === "read" ? ["list"] : []]));
	expect(((await s.tool("zgw_tool_status").execute("tc-7", { tool: "read" })).details as { tools: unknown[] }).tools).toEqual([{ tool: "read", label: "Read the knowledge folder", granted: ["list"] }]);
});

test("an agent turn tells the agent to ask for a missing tool and never to send the owner to a settings screen", async () => withAgent(control, async (f) => {
	const prompt = await userTurn(f.api);
	expect(prompt).toContain(request.TOOL_REQUEST_RULES);
	expect(f.api.active).toEqual(expect.arrayContaining(["zgw_aside", ...request.TOOL_REQUEST_TOOLS]));
}));

test("a managed session also offers the web tools for a held first call; a legacy one keeps them behind its web setting", async () => {
	await withAgent(control, async (f) => { await userTurn(f.api); expect(f.api.active).toEqual(expect.arrayContaining(["web_search", "webfetch", "zgw_aside"])); },
		{ context: { zgw_role: "agent", zgw_agent: "fixture", zgw_tool_authority: "managed" } });
	await withAgent(control, async (f) => { await userTurn(f.api); expect(f.api.active).not.toContain("web_search"); });
});

test("owner routes: catalog GET and grant POST check the principal, method and body, and publish the policy after an add", async () => withWorld({ store, decisions, tools }, async (t) => {
	const changed: string[] = [];
	let principal: tools.OwnerPrincipal | Response = OWNER;
	const deps = { ledger: t.store.toolPermissions, clients: { principal: () => principal } as unknown as tools.AgentToolClients,
		changed: () => changed.push("changed"), policyChanged: (data: tools.PolicyUpdatedData) => changed.push(`policy:${data.policyRevision}`) };
	const call = (path: string, method = "GET", body?: unknown) => tools.agentToolHttp(new Request(`http://gateway/api/agents/agent-a/tool-permissions/${path}`,
		{ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { trusted: true, device: null }, deps);
	const listed = await (await call("catalog")).json() as { mode: string; tools: { toolName: string }[] };
	expect([listed.mode, listed.tools.length]).toEqual(["legacy", catalog.OWNER_GRANT_TOOLS.length]);
	expect((await call("catalog", "POST", {})).status).toBe(405);
	expect((await call("grant")).status).toBe(405);
	expect((await call("grant", "POST", { operationId: crypto.randomUUID(), toolName: "zgw_aside", operations: ["read"], extra: 1 })).status).toBe(400);
	expect((await call("grant", "POST", { operationId: crypto.randomUUID(), toolName: "nope", operations: ["read"] })).status).toBe(404);
	expect(changed).toEqual([]);
	const added = await call("grant", "POST", { operationId: crypto.randomUUID(), toolName: "zgw_aside", operations: ["read"] });
	expect([added.status, ((await added.json()) as { grant: { operations: string[] } }).grant.operations, changed]).toEqual([200, [...catalog.agentToolKey("zgw_aside")!.operations].sort(), ["changed", "policy:1"]]);
	principal = Response.json({ error: "agent_tool_client_required" }, { status: 403 });
	expect((await call("catalog")).status).toBe(403);
}));
