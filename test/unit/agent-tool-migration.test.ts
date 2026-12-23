import { expect, test } from "bun:test";
import { join } from "node:path";
import * as decisions from "../../src/decisions.ts";
import * as definition from "../../src/agent/definition.ts";
import * as store from "../../src/store.ts";
import * as tools from "../../src/agent/tool-permissions.ts";
import { BASE, fixture, load, request } from "./agent-api.guards.ts";
import { GUARDS } from "./agent-tool-migration.guards.ts";
import { OWNER } from "./agent-tool-permissions.guards.ts";

const modules = { store, decisions, tools, definition };
for (const guard of GUARDS) test(`agent tool migration guard: ${guard.name}`, () => guard.run(modules));

const apiModules = () => load(join(import.meta.dir, "../../src"));
const mode = (s: store.Store, agentId: string) => (s as unknown as { db: import("bun:sqlite").Database }).db
	.query<{ mode: string }, [string]>("SELECT mode FROM agent_permission_epochs WHERE agent_id = ?").get(agentId)?.mode ?? "legacy";

test("a created agent and its clone start managed with zero grants and never get a migration card", async () => {
	await fixture(await apiModules(), async ({ api, files, hub, store: s }) => {
		const { id } = await (await api.handle(request("", "POST", { source: BASE.replace("---\n", "---\ntools:\n  web: true\n") }), true)).json();
		const cloned = await (await api.handle(request(`/${id}/clone`, "POST", {}), true)).json();
		for (const agentId of [id, cloned.id]) {
			expect([mode(s, agentId), s.toolPermissions["grants"](agentId).length]).toEqual(["managed", 0]);
			expect(hub.ensureToolMigration(agentId, files)).toBeNull();
		}
	});
});

test("an existing legacy agent gets one card with its current scopes; the hub switches it only at the idle boundary", async () => {
	await fixture(await apiModules(), async ({ files, hub, store: s }) => {
		const id = files.create(BASE.replace("---\n", "---\ntools:\n  web: true\n"));
		const conv = hub.createConversation("Legacy", id);
		const first = hub.ensureToolMigration(id, files)!;
		expect(hub.ensureToolMigration(id, files)!.decisionId).toBe(first.decisionId);
		expect(first.items.map((item) => [item.id, item.source])).toEqual([["knowledge_read", "implicit"], ["knowledge_write", "implicit"], ["history_search", "implicit"], ["web", "agent"]]);
		expect(first.items[0]!.grants[0]!.resources).toEqual([`path:${join(files.root, id, "knowledge")}`]);
		expect(s.getDecision(first.decisionId)!.ownerConv).toBe(conv.id);
		const answer = { expectedRevision: s.getDecision(first.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
			response: { toolMigration: { proposalDigest: first.proposalDigest, items: { knowledge_read: "allow", knowledge_write: "allow", history_search: "deny", web: "deny" } } } };
		s.answerAgentToolDecision(first.decisionId, answer as never, OWNER);
		expect(mode(s, id)).toBe("legacy");
		hub.toolMigrationIdle(conv.id);
		expect(mode(s, id)).toBe("managed");
		expect(s.toolPermissions["grants"](id).map((g) => g.toolKey.originalName).sort()).toEqual(["edit", "read", "write"]);
	});
});

test("a card answered while idle applies before the next turn; a prompt into a running turn leaves it legacy", async () => {
	await fixture(await apiModules(), async ({ files, hub, store: s }) => {
		const idle = files.create(BASE);
		const busy = files.create(BASE);
		const convs = { [idle]: hub.createConversation("Idle", idle).id, [busy]: hub.createConversation("Busy", busy).id };
		for (const id of [idle, busy]) {
			const c = hub.ensureToolMigration(id, files)!;
			s.answerAgentToolDecision(c.decisionId, { expectedRevision: s.getDecision(c.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer",
				response: { toolMigration: { proposalDigest: c.proposalDigest, items: { knowledge_read: "deny", knowledge_write: "deny", history_search: "deny" } } } } as never, OWNER);
		}
		(hub as unknown as { rt(conv: string): { running: boolean } }).rt(convs[busy]!).running = true;
		hub.toolMigrationBeforeTurn(convs[idle]!);
		hub.toolMigrationBeforeTurn(convs[busy]!);
		expect([mode(s, idle), mode(s, busy)]).toEqual(["managed", "legacy"]);
	});
});

test("migrate route: the verified owner gets the same card; no principal is refused; a managed agent has none", async () => {
	await fixture(await apiModules(), async ({ files, hub, store: s }) => {
		const id = files.create(BASE);
		hub.createConversation("Legacy", id);
		let principal: tools.OwnerPrincipal | Response = OWNER;
		const deps = { ledger: s.toolPermissions, clients: { principal: () => principal } as unknown as tools.AgentToolClients, changed: () => {},
			migration: (agentId: string) => hub.ensureToolMigration(agentId, files) };
		const call = (agentId: string, body: unknown = { operationId: crypto.randomUUID() }) => tools.agentToolHttp(new Request(`http://127.0.0.1:8700/api/agents/${agentId}/tool-permissions/migrate`,
			{ method: "POST", body: JSON.stringify(body) }), { trusted: true, device: null }, deps);
		const first = await call(id);
		expect(first.status).toBe(200);
		const card = await first.json();
		expect((await (await call(id)).json()).decisionId).toBe(card.decisionId);
		expect(s.toolPermissions["grants"](id)).toEqual([]);
		expect((await call(id, {})).status).toBe(400);
		principal = Response.json({ error: "agent_tool_client_required" }, { status: 403 });
		expect((await call(id)).status).toBe(403);
		principal = OWNER;
		s.toolPermissions.startManaged("ffffffff");
		expect((await call("ffffffff")).status).toBe(409);
	});
});
