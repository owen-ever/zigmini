import { describe, expect, test } from "bun:test";
import * as decisions from "../../src/decisions.ts";
import * as store from "../../src/store.ts";
import * as tools from "../../src/agent/tool-permissions.ts";
import { GUARDS, ORIGIN, SCOPE, WIDE, answer, edit, granted, withWorld } from "./agent-tool-edit.guards.ts";
import { OWNER } from "./agent-tool-permissions.guards.ts";

const modules = { store, decisions, tools };
for (const guard of GUARDS) test(`agent tool edit guard: ${guard.name}`, () => guard.run(modules));

type World = Parameters<Parameters<typeof withWorld>[1]>[0];

function webRequest(path: string, headers: Record<string, string> = {}, init: RequestInit = {}) {
	return new Request(`${ORIGIN}${path}`, { method: "POST", ...init, headers: { host: "127.0.0.1:8700", origin: ORIGIN, [tools.AGENT_TOOL_CLIENT_HEADER]: "1", ...headers } });
}

async function owner() {
	const clients = new tools.AgentToolClients({ webOrigins: [ORIGIN], generation: "gen-1", currentDevice: () => null, deviceRevision: () => "r" });
	const issued = clients.issue(webRequest("/api/agent-tool-client"), { trusted: true, device: null });
	const cookie = issued.headers.get("set-cookie")!.split(";")[0]!;
	const { pageNonce } = await issued.json() as { pageNonce: string };
	return { clients, auth: { cookie, [tools.AGENT_TOOL_NONCE_HEADER]: pageNonce, "x-zigmini-features": "agent-tool-permissions-v1" } };
}

function http(t: World, clients: tools.AgentToolClients, events: tools.PolicyUpdatedData[], changed: { n: number }) {
	return (req: Request) => tools.agentToolHttp(req, { trusted: true, device: null }, {
		ledger: t.store.toolPermissions, clients, changed: () => { changed.n += 1; t.service.refresh(); },
		editGrant: (agentId, grantId, input, principal) => t.store.editAgentToolGrant(agentId, grantId, input, principal),
		policyChanged: (data) => events.push(data),
	});
}

const editPath = (grantId: string) => `/api/agents/agent-a/tool-permissions/${grantId}/edit`;

describe("POST /api/agents/:agentId/tool-permissions/:grantId/edit", () => {
	test("narrowing is 200 with the list-item grant and publishes agent.tool_permissions.updated once", () => withWorld(modules, async (t) => {
		const { clients, auth } = await owner();
		const events: tools.PolicyUpdatedData[] = [];
		const changed = { n: 0 };
		const handle = http(t, clients, events, changed);
		const { grantId, invocationId } = granted(t);
		const body = { operationId: crypto.randomUUID(), expectedRevision: 1, operations: ["read"], scope: { ...SCOPE, paths: ["docs/"] } };
		const response = await handle(webRequest(editPath(grantId), auth, { body: JSON.stringify(body) }));
		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("no-store");
		const out = await response.json() as { grant: tools.AgentToolGrantRow; policyRevision: number; cancelled: string[]; running: string[] };
		const listed = t.store.toolPermissions.list("agent-a", null).items[0]!;
		expect(out.grant).toEqual(JSON.parse(JSON.stringify(listed)));
		expect([out.grant.revision, out.cancelled, out.running]).toEqual([2, [invocationId], []]);
		expect(events).toEqual([{ agentId: "agent-a", policyRevision: out.policyRevision, authorityEpoch: 1, accessState: "open" }]);
		expect(changed.n).toBe(1);
	}));

	test("widening is 202 with the decision and digest, publishes nothing until the card is answered", () => withWorld(modules, async (t) => {
		const { clients, auth } = await owner();
		const events: tools.PolicyUpdatedData[] = [];
		const handle = http(t, clients, events, { n: 0 });
		const { grantId } = granted(t);
		const response = await handle(webRequest(editPath(grantId), auth, { body: JSON.stringify({ operationId: crypto.randomUUID(), expectedRevision: 1, operations: ["read", "write"], scope: WIDE }) }));
		expect(response.status).toBe(202);
		const out = await response.json() as { decisionId: string; proposalDigest: string; oldGrant: { id: string; revision: number } };
		expect([out.oldGrant.id, out.oldGrant.revision, /^[0-9a-f]{64}$/.test(out.proposalDigest)]).toEqual([grantId, 1, true]);
		expect(events).toEqual([]);
		expect(t.service.list().decisions.some((decision) => decision.id === out.decisionId && decision.allowedActions.includes("answer"))).toBe(true);
		t.store.answerAgentToolDecision(out.decisionId, answer(t, out.decisionId, out.proposalDigest), OWNER);
		const data = t.store.toolPermissions.answeredEditPolicy(out.decisionId)!;
		expect(data).toEqual({ agentId: "agent-a", policyRevision: tools.access((t.store as unknown as { db: import("bun:sqlite").Database }).db, "agent-a").policyRevision, authorityEpoch: 1, accessState: "open" });
	}));

	test("errors are { error } no-store: principal 403, method 405, opaque key 400, oversized 400, stale 409, missing 404, blocked 409", () => withWorld(modules, async (t) => {
		const { clients, auth } = await owner();
		const handle = http(t, clients, [], { n: 0 });
		const { grantId } = granted(t);
		const send = (body: unknown, headers: Record<string, string> = auth, path = editPath(grantId)) => handle(webRequest(path, headers, { body: typeof body === "string" ? body : JSON.stringify(body) }));
		const base = { operationId: crypto.randomUUID(), expectedRevision: 1, operations: ["read"], scope: { ...SCOPE, paths: ["docs/"] } };
		const expectError = async (response: Response, status: number, error: string) => {
			expect([response.status, await response.json(), response.headers.get("cache-control")]).toEqual([status, { error }, "no-store"]);
		};
		await expectError(await send(base, {}), 403, "agent_tool_client_required");
		await expectError(await handle(webRequest(editPath(grantId), auth, { method: "GET" })), 405, "method_not_allowed");
		await expectError(await send({ ...base, scope: { ...base.scope, kind: "other" } }), 400, "tool_request_invalid");
		await expectError(await send({ ...base, scope: { ...base.scope, note: "x".repeat(17 * 1024) } }), 400, "tool_request_invalid");
		await expectError(await send("{"), 400, "tool_request_invalid");
		await expectError(await send({ ...base, expectedRevision: 3 }), 409, "grant_conflict");
		await expectError(await send(base, auth, editPath("missing")), 404, "grant_not_found");
		t.store.toolPermissions.revokeAll("agent-a", { operationId: crypto.randomUUID(), expectedPolicyRevision: 1 }, OWNER);
		await expectError(await send({ ...base, operationId: crypto.randomUUID(), expectedRevision: 2 }), 409, "agent_access_blocked");
	}));

	test("without the edit dependency the route stays 404 not_found", () => withWorld(modules, async (t) => {
		const { clients, auth } = await owner();
		const handle = (req: Request) => tools.agentToolHttp(req, { trusted: true, device: null }, { ledger: t.store.toolPermissions, clients, changed: () => {} });
		const response = await handle(webRequest(editPath("g"), auth, { body: "{}" }));
		expect([response.status, await response.json()]).toEqual([404, { error: "not_found" }]);
	}));

	test("a failure inside the widening transaction leaves no card, edit row or operation record", () => withWorld(modules, (t) => {
		const { grantId } = granted(t);
		const before = [t.count("decisions"), t.count("agent_tool_operations")];
		t.db().exec("CREATE TRIGGER fail_edit BEFORE INSERT ON agent_tool_grant_edits BEGIN SELECT RAISE(ABORT, 'boom'); END");
		expect(() => edit(t, grantId, ["read", "write"], WIDE)).toThrow("boom");
		expect([t.count("decisions"), t.count("agent_tool_operations"), t.count("decision_purposes", "purpose = 'agent_tool_grant'")]).toEqual([...before, 1]);
	}));
});
