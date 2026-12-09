import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { OWNER, withWorld as ledgerWorld } from "./agent-tool-permissions.guards.ts";

// Mutation guards for work f93e1399 (the agent asks for a tool; the owner adds or revokes; a legacy agent keeps its own
// tools). The modules are parameters so the mutation run can execute them against a mutated copy of the tree.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
	readonly tools: typeof import("../../src/agent/tool-permissions.ts");
	readonly delivery: typeof import("../../src/agent/tool-delivery.ts");
	readonly catalog: typeof import("../../src/agent/tool-catalog.ts");
	readonly request: typeof import("../../host/omo-bridge/agent-tool-request.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/tool-permissions.ts", anchor: "\townerGrant(agentId: string, input: { operationId: string; toolName: string; operations: readonly string[] }, principal: OwnerPrincipal):" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tcatalog(agentId: string): { agentId: string; mode:", lines: 7 },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tprivate bumpPolicy(agentId: string): number {" },
	{ file: "src/agent/tool-delivery.ts", anchor: "export function withSessionBaseline(policy: EnginePolicy): EnginePolicy {" },
	{ file: "src/agent/tool-delivery.ts", anchor: "export function enginePolicy(view: AgentAccessView, grants: readonly GrantView[], mode:" },
	{ file: "src/agent/tool-catalog.ts", anchor: "export function agentToolKey(name: string, tools:", lines: 9 },
	{ file: "host/omo-bridge/agent-tool-request.ts", anchor: "export function requestOperation(tool: string, operation: unknown): string | null {" },
	{ file: "host/omo-bridge/agent-tool-request.ts", anchor: "export function heldOperations(policy: unknown): Record<string, string[]> {" },
	{ file: "host/omo-bridge/agent-tool-request.ts", anchor: "export function statusView(policy: unknown, tool: unknown):" },
];

type World = Parameters<Parameters<typeof ledgerWorld>[1]>[0];

const asLedger = (m: Modules) => ({ store: m.store, decisions: m.decisions, tools: m.tools });
function withWorld(m: Modules, run: (t: World) => void): void { ledgerWorld(asLedger(m), run); }

function code(m: Modules, run: () => unknown): string {
	try {
		run();
	} catch (error) {
		if (error instanceof m.tools.AgentToolPermissionError) return error.code;
		throw error;
	}
	return "no_error";
}

const mode = (t: World) => t.db().query<{ mode: string }, []>("SELECT mode FROM agent_permission_epochs WHERE agent_id = 'agent-a'").get()?.mode ?? "legacy";
const view = (over: Record<string, unknown> = {}) => ({ agentId: "agent-a", lifecycleEpoch: 1, accessState: "open", authorityEpoch: 1, policyRevision: 2, ...over }) as const;
const names = (policy: { grants: readonly { toolName: string }[] }) => policy.grants.map((grant) => grant.toolName);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "an owner add makes one active grant of the whole agent tool at once; a second add joins it; the same operation id repeats nothing", run: (m) => withWorld(m, (t) => {
		const ledger = t.store.toolPermissions;
		const first = ledger.ownerGrant("agent-a", { operationId: crypto.randomUUID(), toolName: "zgw_aside", operations: ["read"] }, OWNER);
		deepStrictEqual([first.grant.state, first.grant.operations, first.grant.toolKey, first.policyRevision],
			["active", ["click", "close", "fill", "list", "navigate", "open_owned", "read", "view"], m.catalog.agentToolKey("zgw_aside")!.toolKey, 1]);
		const again = crypto.randomUUID();
		const second = ledger.ownerGrant("agent-a", { operationId: again, toolName: "zgw_aside", operations: ["view", "open_owned"] }, OWNER);
		deepStrictEqual([second.grant.id, second.grant.operations, second.grant.revision, second.policyRevision], [first.grant.id, ["click", "close", "fill", "list", "navigate", "open_owned", "read", "view"], 2, 2]);
		deepStrictEqual(ledger.ownerGrant("agent-a", { operationId: again, toolName: "zgw_aside", operations: ["open_owned", "view"] }, OWNER), second);
		deepStrictEqual([t.count("agent_tool_grants"), t.count("decisions")], [1, 0]);
	}) },
	{ name: "an owner add refuses an unknown tool, an operation outside its catalog and an empty list, and writes nothing", run: (m) => withWorld(m, (t) => {
		const ledger = t.store.toolPermissions;
		const add = (toolName: string, operations: string[]) => code(m, () => ledger.ownerGrant("agent-a", { operationId: crypto.randomUUID(), toolName, operations }, OWNER));
		deepStrictEqual([add("bash", ["execute"]), add("zgw_aside", ["delete"]), add("web_search", []), add("webfetch", ["fetch", "search"])],
			["tool_not_found", "tool_request_invalid", "tool_request_invalid", "tool_request_invalid"]);
		deepStrictEqual([t.count("agent_tool_grants"), ledger.policyEvent("agent-a").policyRevision], [0, 0]);
	}) },
	{ name: "an owner add after a revoke-all re-opens access at the new authority epoch", run: (m) => withWorld(m, (t) => {
		const ledger = t.store.toolPermissions;
		ledger.ownerGrant("agent-a", { operationId: crypto.randomUUID(), toolName: "web_search", operations: ["search"] }, OWNER);
		ledger.revokeAll("agent-a", { operationId: crypto.randomUUID(), expectedPolicyRevision: 1 }, OWNER);
		strictEqual(ledger.policyEvent("agent-a").accessState, "blocked");
		const added = ledger.ownerGrant("agent-a", { operationId: crypto.randomUUID(), toolName: "web_search", operations: ["search"] }, OWNER);
		deepStrictEqual([ledger.policyEvent("agent-a").accessState, added.grant.authorityEpoch, t.count("agent_tool_grants", "state = 'active'")], ["open", 2, 1]);
	}) },
	{ name: "the editor catalog lists every agent tool with its operations; a held tool lists all of them", run: (m) => withWorld(m, (t) => {
		const ledger = t.store.toolPermissions;
		const { grant } = ledger.ownerGrant("agent-a", { operationId: crypto.randomUUID(), toolName: "zgw_aside", operations: ["read", "click"] }, OWNER);
		ledger.ownerGrant("agent-a", { operationId: crypto.randomUUID(), toolName: "read", operations: ["list"] }, OWNER);
		const listed = ledger.catalog("agent-a");
		// Operator decision 2026-12-04 (agent isolation todo 26): the owner can also add thread_close and thread_archive.
		deepStrictEqual(listed.tools.map((row) => row.toolName), m.catalog.OWNER_GRANT_TOOLS.map((row) => row.name));
		deepStrictEqual(listed.tools.filter((row) => row.granted.length > 0).map((row) => [row.toolName, row.granted]), [["zgw_aside", ["click", "close", "fill", "list", "navigate", "open_owned", "read", "view"]], ["read", ["list", "read"]]]);
		deepStrictEqual(listed.tools.find((row) => row.toolName === "zgw_aside")!.operations, ["read", "view", "list", "open_owned", "navigate", "click", "fill", "close"]);
		ledger.revokeGrant("agent-a", grant.id, { operationId: crypto.randomUUID(), expectedRevision: grant.revision }, OWNER);
		deepStrictEqual([ledger.catalog("agent-a").tools[0]!.granted, listed.mode], [[], "legacy"]);
	}) },
	{ name: "a grant on a legacy agent keeps it legacy (its own tools stay), and the policy read names the mode", run: (m) => withWorld(m, (t) => {
		const request = t.request();
		t.store.answerAgentToolDecision(request.decisionId, t.allow(request.decisionId, request.proposalDigest) as never, OWNER);
		deepStrictEqual([mode(t), t.store.toolPermissions.policyGrants("agent-a").mode, t.store.toolPermissions.policyEvent("agent-a").policyRevision], ["legacy", "legacy", 1]);
		t.store.toolPermissions.startManaged("agent-b");
		strictEqual(t.store.toolPermissions.policyGrants("agent-b").mode, "managed");
	}) },
	{ name: "a migration card the owner deleted from the inbox no longer counts, so a new card is made; an open card is returned again", run: (m) => withWorld(m, (t) => {
		const items = [{ id: "knowledge_read", source: "implicit", grants: [] }] as never;
		const first = t.store.createAgentToolMigration("agent-a", "agent-conv", items)!;
		strictEqual(t.store.createAgentToolMigration("agent-a", "agent-conv", items)!.decisionId, first.decisionId);
		t.store.dismissDecision(first.decisionId, t.store.getDecision(first.decisionId)!.revision);
		strictEqual(t.store.toolPermissions.currentMigration("agent-a"), null);
		const next = t.store.createAgentToolMigration("agent-a", "agent-conv", items)!;
		ok(next.decisionId !== first.decisionId);
		deepStrictEqual([next.state, t.store.toolPermissions.currentMigration("agent-a")!.decisionId], ["pending", next.decisionId]);
	}) },
	{ name: "a legacy policy allows its own tools and the baseline by name next to its grants; a managed one does not", run: (m) => {
		const grant = { id: "g", agentId: "agent-a", incarnation: 1, authorityEpoch: 1, toolKey: m.catalog.agentToolKey("zgw_aside")!.toolKey, operations: ["read"], state: "active", revision: 1 } as const;
		const legacy = m.delivery.enginePolicy(view(), [grant], "legacy");
		const managed = m.delivery.enginePolicy(view(), [grant], "managed");
		deepStrictEqual([legacy.legacy, managed.legacy, legacy.missing, m.delivery.grantedToolNames(view(), [grant])], [m.delivery.LEGACY_SESSION_TOOLS, undefined, "hold", ["zgw_aside"]]);
		// A non-MCP grant is pushed once by tool name, never per operation with an owner (the engine matches it by name).
		deepStrictEqual(managed.grants, [{ toolName: "zgw_aside", resources: [] }]);
		const sent = m.delivery.withSessionBaseline(legacy);
		deepStrictEqual([Object.hasOwn(sent, "legacy"), names(sent)], [false, ["zgw_aside", ...m.delivery.LEGACY_SESSION_TOOLS, ...m.delivery.SESSION_BASELINE_TOOLS]]);
		deepStrictEqual(names(m.delivery.withSessionBaseline(managed)), ["zgw_aside", ...m.delivery.SESSION_BASELINE_TOOLS]);
		ok(m.delivery.SESSION_BASELINE_TOOLS.includes("zgw_tool_status") && m.delivery.SESSION_BASELINE_TOOLS.includes("zgw_tool_request"));
	} },
	{ name: "a blocked legacy agent keeps only its own tools (no card); a blocked managed agent gets nothing", run: (m) => {
		const blocked = view({ accessState: "blocked" });
		const legacy = m.delivery.withSessionBaseline(m.delivery.enginePolicy(blocked, [], "legacy"));
		const managed = m.delivery.withSessionBaseline(m.delivery.enginePolicy(blocked, [], "managed"));
		deepStrictEqual([legacy.missing, names(legacy)], ["deny", [...m.delivery.LEGACY_SESSION_TOOLS, ...m.delivery.SESSION_BASELINE_TOOLS]]);
		deepStrictEqual([managed.missing, names(managed), m.delivery.grantedToolNames(blocked, [])], ["deny", [], []]);
	} },
	{ name: "the gateway's zgw_aside key is the session's exact registration; an engine tool gets the legacy key; other tools none", run: (m) => {
		const aside = m.catalog.agentToolKey("zgw_aside")!;
		strictEqual(aside.toolKey.registrationDigest, m.catalog.heldToolRequest({ name: "zgw_aside", parameters: m.catalog.ASIDE_PARAMETERS }, {}).toolKey.registrationDigest);
		deepStrictEqual([aside.toolKey.sourceKind, aside.toolKey.ownerId], ["gateway", "gateway"]);
		deepStrictEqual(m.catalog.agentToolKey("webfetch"), { toolKey: { sourceKind: "builtin", ownerId: "engine", originalName: "webfetch", registrationDigest: "legacy:unbound" }, operations: ["fetch"] });
		deepStrictEqual([m.catalog.agentToolKey("bash"), m.catalog.agentToolKey("zgw_tool_request")], [null, null]);
	} },
	{ name: "a request names a catalog operation of an agent tool; zgw_aside also takes its input names; anything else is refused", run: (m) => {
		const op = m.request.requestOperation;
		deepStrictEqual([op("zgw_aside", "screenshot"), op("zgw_aside", "view"), op("zgw_aside", "close_owned"), op("web_search", "search"), op("read", "list")],
			["view", "view", "close", "search", "list"]);
		deepStrictEqual([op("zgw_aside", "delete"), op("web_search", "fetch"), op("bash", "execute"), op("read", 3), op("toString", "read")], [null, null, null, null, null]);
	} },
	{ name: "the status of a policy read lists held operations by tool; blocked access shows; malformed data holds nothing", run: (m) => {
		const policy = { missing: "hold", operations: { zgw_aside: ["read", 7, "view"], webfetch: "fetch" } };
		deepStrictEqual(m.request.heldOperations(policy), { zgw_aside: ["read", "view"] });
		deepStrictEqual([m.request.heldOperations(null), m.request.heldOperations({ operations: ["read"] })], [{}, {}]);
		const one = m.request.statusView(policy, "zgw_aside");
		deepStrictEqual([one.blocked, one.tools.map((row) => [row.tool, row.granted])], [false, [["zgw_aside", ["read", "view"]]]]);
		deepStrictEqual([m.request.statusView({ missing: "deny" }, undefined).blocked, m.request.statusView(policy, "").tools.length], [true, m.catalog.AGENT_TOOLS.length]);
	} },
	{ name: "tool unit: a request may name no operation (the tool's first one is recorded); a named one must be a string operation of that tool", run: (m) => {
		strictEqual(m.request.requestOperation("zgw_aside", undefined), "read");
		strictEqual(m.request.requestOperation("webfetch", undefined), "fetch");
		strictEqual(m.request.requestOperation("zgw_aside", "list_tabs"), "list");
		strictEqual(m.request.requestOperation("zgw_aside", "click"), "click");
		strictEqual(m.request.requestOperation("read", "list"), "list");
		strictEqual(m.request.requestOperation("zgw_aside", ["click"]), null);
		strictEqual(m.request.requestOperation("zgw_aside", null), null);
		strictEqual(m.request.requestOperation("zgw_aside", "evaluate"), null);
		strictEqual(m.request.requestOperation("bash", undefined), null);
	} },
];

/** Imports the modules the guards test from a mutant tree (runMutant runs it in the child process). */
export const load = async (src: string, root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")), decisions: await import(join(src, "decisions.ts")),
	tools: await import(join(src, "agent/tool-permissions.ts")), delivery: await import(join(src, "agent/tool-delivery.ts")),
	catalog: await import(join(src, "agent/tool-catalog.ts")), request: await import(join(root, "host/omo-bridge/agent-tool-request.ts")),
});
