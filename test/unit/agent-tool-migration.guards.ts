import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { OWNER, TOOL_KEY, withWorld as ledgerWorld } from "./agent-tool-permissions.guards.ts";

// Mutation guards for 294 item 11 (consent-based migration of existing agents). The modules are parameters so the
// mutation run can execute them against a mutated copy of src/.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
	readonly definition: typeof import("../../src/agent/definition.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/definition.ts", anchor: "export function legacyToolScopes(" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tprivate answerMigration(" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tapplyMigrationAtIdle(agentId: string): boolean {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tcurrentMigration(agentId: string): AgentToolMigrationCard | null {" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tstartManaged(agentId: string): void {" },
	{ file: "src/store.ts", anchor: "createAgentToolMigration(agentId: string, convId: string, items: readonly LegacyScopeItem[]): AgentToolMigrationCard | null {" },
];

export const ROOT = "/agents/agent-a/knowledge";

type World = Parameters<Parameters<typeof ledgerWorld>[1]>[0];
type Store = World["store"];
type Answer = Parameters<Store["answerAgentToolDecision"]>[1];

const asLedger = (m: Modules) => ({ store: m.store, decisions: m.decisions, tools: m.tools });

export function withWorld(m: Modules, run: (t: World) => void | Promise<void>): void | Promise<void> {
	return ledgerWorld(asLedger(m), run as (t: World) => void);
}

export function scopes(m: Modules, web: "agent" | "defaults" | null = "agent") {
	const fields = { name: "A", description: "d", tools: { web: web !== null } };
	return m.definition.legacyToolScopes({ fields, origins: web === null ? {} : { "tools.web": web } }, ROOT);
}

export function card(m: Modules, t: World, web: "agent" | "defaults" | null = "agent") {
	return t.store.createAgentToolMigration("agent-a", "agent-conv", scopes(m, web))!;
}

export function migrationAnswer(t: World, c: { decisionId: string; proposalDigest: string }, items: Record<string, unknown>, submissionId = crypto.randomUUID()): Answer {
	return { expectedRevision: t.store.getDecision(c.decisionId)!.revision, submissionId, mode: "answer",
		response: { toolMigration: { proposalDigest: c.proposalDigest, items } } } as unknown as Answer;
}

export function code(m: Modules, run: () => unknown): string {
	try {
		run();
	} catch (error) {
		if (error instanceof m.store.DecisionStoreError || error instanceof m.tools.AgentToolPermissionError) return error.code;
		throw error;
	}
	return "no_error";
}

const mode = (t: World) => t.db().query<{ mode: string }, []>("SELECT mode FROM agent_permission_epochs WHERE agent_id = 'agent-a'").get()?.mode ?? "legacy";

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "Q20: the legacy list separates explicit web (with its source) from implicit knowledge read, write and history search", run: (m) => {
		const list = scopes(m, "defaults");
		deepStrictEqual(list.map((item) => [item.id, item.source]), [["knowledge_read", "implicit"], ["knowledge_write", "implicit"], ["history_search", "implicit"], ["web", "defaults"]]);
		deepStrictEqual(list[0]!.grants.map((g) => [g.toolKey.originalName, g.operations, g.resources]), [["read", ["read", "list"], [`path:${ROOT}`]]]);
		deepStrictEqual(list[1]!.grants.map((g) => g.resources), [[`path:${join(ROOT, "MEMORY.md")}`, `path:${join(ROOT, "notes")}`, `path:${join(ROOT, "outputs")}`],
			[`path:${join(ROOT, "MEMORY.md")}`, `path:${join(ROOT, "notes")}`, `path:${join(ROOT, "outputs")}`]]);
		ok(!list[1]!.grants.some((g) => g.resources.some((r) => r.includes("source"))), "source stays read-only");
		strictEqual(scopes(m, "agent").at(-1)!.source, "agent");
		deepStrictEqual(scopes(m, null).map((item) => item.id), ["knowledge_read", "knowledge_write", "history_search"]);
	} },
	{ name: "YAML cannot add a legacy scope: unknown keys, a non-boolean web or a web true without a source add nothing", run: (m) => {
		const base = { name: "A", description: "d" };
		for (const fields of [{ ...base, tools: { web: "yes", shell: true } }, { ...base, tools: { web: false }, bash: true }, { ...base, tools: { web: true } }]) {
			const origins: Record<string, string> = fields.tools.web === "yes" ? { "tools.web": "agent" } : {};
			deepStrictEqual(m.definition.legacyToolScopes({ fields, origins }, ROOT).map((item) => item.id), ["knowledge_read", "knowledge_write", "history_search"], JSON.stringify(fields));
		}
		deepStrictEqual(m.definition.legacyToolScopes({ fields: { ...base, tools: { web: true } }, origins: { "tools.web": "package" } }, ROOT).map((item) => item.id),
			["knowledge_read", "knowledge_write", "history_search"]);
	} },
	{ name: "Q18: one card per agent and lifecycle; creating it writes no grant and keeps legacy mode", run: (m) => withWorld(m, (t) => {
		const first = card(m, t);
		const again = card(m, t);
		deepStrictEqual([again.decisionId, again.proposalDigest], [first.decisionId, first.proposalDigest]);
		strictEqual(t.store.toolPermissions.purpose(first.decisionId), "agent_tool_migration");
		strictEqual(t.store.getDecision(first.decisionId)!.required, true, "the card stays until the owner answers it");
		deepStrictEqual([t.store.getDecision(first.decisionId)!.permission, t.store.getDecision(first.decisionId)!.bindingState], [false, "closed"]);
		deepStrictEqual([t.count("agent_tool_grants"), t.count("decisions"), mode(t), first.state], [0, 1, "legacy", "pending"]);
		deepStrictEqual((t.store.getDecision(first.decisionId)!.payload as { items: unknown }).items, first.items);
	}) },
	{ name: "each scope is confirmed individually: only allowed items become grants with their exact resources; managed only at idle", run: (m) => withWorld(m, (t) => {
		const c = card(m, t);
		const out = t.store.answerAgentToolDecision(c.decisionId, migrationAnswer(t, c, { knowledge_read: "allow", knowledge_write: "deny", history_search: "deny", web: "allow" }), OWNER);
		deepStrictEqual([out.result?.outcome, out.result?.grantId, out.result?.invocationId], ["allowed", null, null]);
		const grants = t.store.toolPermissions["grants"]("agent-a");
		deepStrictEqual(grants.map((g) => [g.toolKey.originalName, g.resources]).sort(), [["read", [`path:${ROOT}`]], ["web_search", ["provider:engine/web_search"]]]);
		strictEqual(mode(t), "legacy");
		strictEqual(t.store.toolPermissions.currentMigration("agent-a")!.state, "confirmed");
		// Todo 30: the switch drops the legacy tools from the engine policy, so it is exactly one new policy revision (BC2).
		const before = t.store.toolPermissions.policyGrants("agent-a").view.policyRevision;
		strictEqual(t.store.toolPermissions.applyMigrationAtIdle("agent-a"), true);
		strictEqual(t.store.toolPermissions.policyGrants("agent-a").view.policyRevision, before + 1);
		deepStrictEqual([mode(t), t.store.toolPermissions.currentMigration("agent-a")!.state], ["managed", "applied"]);
		strictEqual(t.store.toolPermissions.applyMigrationAtIdle("agent-a"), false);
		strictEqual(t.store.createAgentToolMigration("agent-a", "agent-conv", scopes(m)), null);
	}) },
	{ name: "a decline writes no grant and switches to managed with zero grants only at idle", run: (m) => withWorld(m, (t) => {
		const c = card(m, t, null);
		const out = t.store.answerAgentToolDecision(c.decisionId, migrationAnswer(t, c, { knowledge_read: "deny", knowledge_write: "deny", history_search: "deny" }), OWNER);
		deepStrictEqual([out.result?.outcome, t.count("agent_tool_grants"), mode(t)], ["denied", 0, "legacy"]);
		strictEqual(t.store.toolPermissions.applyMigrationAtIdle("agent-a"), true);
		deepStrictEqual([mode(t), t.count("agent_tool_grants")], ["managed", 0]);
	}) },
	{ name: "an answer that skips, adds or garbles an item, or carries another digest, writes nothing", run: (m) => withWorld(m, (t) => {
		const c = card(m, t, null);
		const all = { knowledge_read: "allow", knowledge_write: "allow", history_search: "allow" };
		for (const items of [{ knowledge_read: "allow", knowledge_write: "allow" }, { ...all, web: "allow" }, { ...all, history_search: "yes" }, { ...all, history_search: true }]) {
			strictEqual(code(m, () => t.store.answerAgentToolDecision(c.decisionId, migrationAnswer(t, c, items), OWNER)), "tool_request_invalid", JSON.stringify(items));
		}
		strictEqual(code(m, () => t.store.answerAgentToolDecision(c.decisionId, migrationAnswer(t, { ...c, proposalDigest: "0".repeat(64) }, all), OWNER)), "proposal_digest_mismatch");
		deepStrictEqual([t.store.getDecision(c.decisionId)!.status, t.count("agent_tool_grants"), t.store.toolPermissions.currentMigration("agent-a")!.state], ["pending", 0, "pending"]);
	}) },
	{ name: "Q19: a plain confirm or free text on the migration card stays pending; grant and migration bodies cannot cross cards", run: (m) => withWorld(m, (t) => {
		const c = card(m, t, null);
		const revision = t.store.getDecision(c.decisionId)!.revision;
		for (const response of [{ confirmed: true }, { value: "yes" }]) {
			strictEqual(code(m, () => t.service.answer(c.decisionId, { expectedRevision: revision, submissionId: crypto.randomUUID(), mode: "answer", response })), "tool_grant_response_required");
		}
		const grantBody = { expectedRevision: revision, submissionId: crypto.randomUUID(), mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: c.proposalDigest } } } as Answer;
		strictEqual(code(m, () => t.store.answerAgentToolDecision(c.decisionId, grantBody, OWNER)), "tool_request_invalid");
		const req = t.request();
		strictEqual(code(m, () => t.store.answerAgentToolDecision(req.decisionId, migrationAnswer(t, { decisionId: req.decisionId, proposalDigest: req.proposalDigest },
			{ knowledge_read: "allow" }), OWNER)), "tool_request_invalid");
		deepStrictEqual([t.store.getDecision(c.decisionId)!.status, t.store.getDecision(req.decisionId)!.status, t.count("agent_tool_grants")], ["pending", "pending", 0]);
	}) },
	{ name: "Q18: a running execution is not cut by the migration answer or the idle switch", run: (m) => withWorld(m, (t) => {
		const req = t.request({ toolKey: TOOL_KEY });
		const allow = t.allow(req.decisionId, req.proposalDigest) as Answer;
		const id = t.store.answerAgentToolDecision(req.decisionId, allow, OWNER).result!.invocationId!;
		t.store.toolPermissions.reserve(id, 1);
		deepStrictEqual(t.store.toolPermissions.start(id, 1), { state: "started" });
		t.db().query("UPDATE agent_permission_epochs SET mode = 'legacy' WHERE agent_id = 'agent-a'").run();
		const c = card(m, t, null);
		t.store.answerAgentToolDecision(c.decisionId, migrationAnswer(t, c, { knowledge_read: "deny", knowledge_write: "deny", history_search: "deny" }), OWNER);
		t.store.toolPermissions.applyMigrationAtIdle("agent-a");
		deepStrictEqual([t.store.toolPermissions.invocation(id)!.state, t.store.toolPermissions["grants"]("agent-a").map((g) => g.state)], ["started", ["active"]]);
	}) },
	{ name: "a cancelled card keeps legacy, switches nothing at idle, and a new card can be shown later", run: (m) => withWorld(m, (t) => {
		const c = card(m, t, null);
		const cancel = { expectedRevision: t.store.getDecision(c.decisionId)!.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { cancelled: true } } as Answer;
		strictEqual(t.store.answerAgentToolDecision(c.decisionId, cancel, OWNER).result?.outcome, "cancelled");
		deepStrictEqual([t.count("agent_tool_grants"), t.store.toolPermissions.applyMigrationAtIdle("agent-a"), mode(t)], [0, false, "legacy"]);
		const next = card(m, t, null);
		ok(next.decisionId !== c.decisionId);
		strictEqual(next.state, "pending");
	}) },
	{ name: "Q09: after the lifecycle moved a migration allow is refused and nothing is granted", run: (m) => withWorld(m, (t) => {
		const c = card(m, t, null);
		t.db().exec("CREATE TABLE IF NOT EXISTS agent_lifecycle (agent_id TEXT PRIMARY KEY, epoch INTEGER NOT NULL); INSERT OR REPLACE INTO agent_lifecycle (agent_id, epoch) VALUES ('agent-a', 2)");
		strictEqual(code(m, () => t.store.answerAgentToolDecision(c.decisionId, migrationAnswer(t, c, { knowledge_read: "allow", knowledge_write: "deny", history_search: "deny" }), OWNER)), "lifecycle_epoch_mismatch");
		strictEqual(t.count("agent_tool_grants"), 0);
	}) },
	{ name: "the ledger refuses a second answer to an answered or applied card and adds no grant", run: (m) => withWorld(m, (t) => {
		const c = card(m, t, null);
		const deny = { knowledge_read: "deny", knowledge_write: "deny", history_search: "deny" };
		const allow = { knowledge_read: "allow", knowledge_write: "allow", history_search: "allow" };
		t.store.answerAgentToolDecision(c.decisionId, migrationAnswer(t, c, deny), OWNER);
		strictEqual(code(m, () => t.store.toolPermissions.answer(c.decisionId, 1, migrationAnswer(t, c, allow), OWNER)), "tool_request_conflict");
		t.store.toolPermissions.applyMigrationAtIdle("agent-a");
		strictEqual(code(m, () => t.store.toolPermissions.answer(c.decisionId, 1, migrationAnswer(t, c, allow), OWNER)), "tool_request_conflict");
		deepStrictEqual([t.count("agent_tool_grants"), t.store.toolPermissions.currentMigration("agent-a")!.state], [0, "applied"]);
		const orphan = t.request();
		t.db().query("UPDATE decision_purposes SET purpose = 'agent_tool_migration' WHERE decision_id = ?").run(orphan.decisionId);
		strictEqual(code(m, () => t.store.toolPermissions.answer(orphan.decisionId, 1, migrationAnswer(t, c, allow), OWNER)), "tool_request_not_found");
		strictEqual(t.count("agent_tool_grants"), 0);
	}) },
	{ name: "new agents and clones start managed with zero grants: no migration card, defaults web true included", run: (m) => withWorld(m, (t) => {
		t.store.toolPermissions.startManaged("agent-a");
		strictEqual(t.store.createAgentToolMigration("agent-a", "agent-conv", scopes(m, "defaults")), null);
		deepStrictEqual([mode(t), t.count("agent_tool_grants"), t.count("decisions")], ["managed", 0, 0]);
		strictEqual(t.store.toolPermissions.currentMigration("agent-a"), null);
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")), decisions: await import(join(src, "decisions.ts")),
	tools: await import(join(src, "agent/tool-permissions.ts")), definition: await import(join(src, "agent/definition.ts")),
});
