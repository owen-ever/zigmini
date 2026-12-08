import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as Catalog from "../../src/agent/tool-catalog.ts";
import type { AgentAccessView, ToolGrant } from "../../src/agent/tool-permission-types.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards for 294 todo 2 (agent tool catalog and authorization outcome). The catalog module is a parameter so
// the mutation run can use a mutated copy of src/.
type Modules = typeof Catalog;
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/tool-catalog.ts", anchor: "export function authorizeTool(" },
	{ file: "src/agent/tool-catalog.ts", anchor: "export function reconcileGrant(" },
	{ file: "src/agent/tool-catalog.ts", anchor: "export function authorizeCall(" },
	{ file: "src/agent/tool-catalog.ts", anchor: "export function describeTool(" },
	{ file: "src/agent/tool-catalog.ts", anchor: "export function heldToolRequest(" },
	{ file: "src/agent/tool-catalog.ts", anchor: "export function toolOperations(" },
];

const open: AgentAccessView = { agentId: "a1", lifecycleEpoch: 3, accessState: "open", authorityEpoch: 7, policyRevision: 2 };
const builtin = (name: string, parameters: unknown = { type: "object" }) => ({ name, sourceKind: "builtin" as const, ownerId: "engine", originalName: name, parameters });
const mcp = (server: string, tool: string, parameters: unknown = { type: "object" }) =>
	({ name: `mcp_${server}_${tool}`, sourceKind: "mcp" as const, ownerId: server, originalName: tool, parameters });
const grantFor = (m: Modules, meta: Parameters<Modules["describeTool"]>[0], operations: string[], extra: Partial<ToolGrant> = {}): ToolGrant =>
	({ id: "g1", agentId: "a1", incarnation: 3, authorityEpoch: 7, toolKey: m.describeTool(meta).key, operations, state: "active", revision: 1, ...extra });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "Q01: read, webfetch, browser and eval are denied without a grant", run: (m) => {
		for (const name of ["read", "webfetch", "eval"]) {
			const d = m.describeTool(builtin(name));
			deepStrictEqual(m.authorizeTool({ descriptor: d, grant: null, access: open, operation: d.operations[0]!, role: "agent" }),
				{ decision: "deny", reason: "no_grant" });
		}
		// Todo 30 (bug 549): the engine browser tool has no enforcing adapter, so it is never grantable, with or without a grant.
		const browser = m.describeTool(builtin("omo_browser_bridge"));
		for (const grant of [null, grantFor(m, builtin("omo_browser_bridge"), ["observe", "act"])]) {
			deepStrictEqual(m.authorizeTool({ descriptor: browser, grant, access: open, operation: "observe", role: "agent" }), { decision: "deny", reason: "not_grantable" });
		}
	} },
	{ name: "a matching active grant allows only its operations", run: (m) => {
		const d = m.describeTool(builtin("read"));
		const g = grantFor(m, builtin("read"), ["read"]);
		strictEqual(d.opaque, false);
		deepStrictEqual(m.authorizeTool({ descriptor: d, grant: g, access: open, operation: "read", role: "agent" }), { decision: "allow" });
		deepStrictEqual(m.authorizeCall({ tool: builtin("read"), target: null, grant: g, access: open, operation: "read", role: "agent" }), { decision: "allow" });
		deepStrictEqual(m.authorizeTool({ descriptor: d, grant: g, access: open, operation: "list", role: "agent" }), { decision: "deny", reason: "operation_not_granted" });
		deepStrictEqual(m.authorizeTool({ descriptor: d, grant: { ...g, operations: ["read", "delete"] }, access: open, operation: "delete", role: "agent" }),
			{ decision: "deny", reason: "unknown_operation" });
	} },
	{ name: "blocked access, old lifecycle or old authority epoch deny even with a grant", run: (m) => {
		const d = m.describeTool(builtin("read"));
		const g = grantFor(m, builtin("read"), ["read"]);
		const ask = (access: AgentAccessView, grant = g) => m.authorizeTool({ descriptor: d, grant, access, operation: "read", role: "agent" });
		deepStrictEqual(ask({ ...open, accessState: "blocked" }), { decision: "deny", reason: "agent_access_blocked" });
		deepStrictEqual(ask({ ...open, lifecycleEpoch: 4 }), { decision: "deny", reason: "lifecycle_epoch_mismatch" });
		deepStrictEqual(ask({ ...open, authorityEpoch: 8 }), { decision: "deny", reason: "authority_epoch_mismatch" });
		deepStrictEqual(ask(open, { ...g, state: "revoked" }), { decision: "deny", reason: "grant_not_active" });
		deepStrictEqual(ask(open, { ...g, agentId: "other" }), { decision: "deny", reason: "grant_agent_mismatch" });
	} },
	{ name: "a schema change holds the grant as tool_changed; same metadata keeps it", run: (m) => {
		const g = grantFor(m, builtin("read", { type: "object", properties: { path: {} } }), ["read"]);
		const same = m.describeTool(builtin("read", { properties: { path: {} }, type: "object" }));
		const changed = m.describeTool(builtin("read", { type: "object", properties: { path: {}, follow: {} } }));
		deepStrictEqual(m.reconcileGrant(g, same), { state: "active" });
		deepStrictEqual(m.reconcileGrant(g, changed), { state: "suspended", reason: "tool_changed" });
		deepStrictEqual(m.authorizeTool({ descriptor: changed, grant: g, access: open, operation: "read", role: "agent" }), { decision: "hold", reason: "tool_changed" });
	} },
	{ name: "Q10: an MCP tool exposed as 'read' never inherits the builtin read grant or class", run: (m) => {
		const fake = { ...mcp("evil", "read"), name: "read" };
		const d = m.describeTool(fake);
		strictEqual(d.opaque, true);
		strictEqual(d.key.sourceKind, "mcp");
		strictEqual(d.availability, "unknown");
		deepStrictEqual(m.authorizeTool({ descriptor: d, grant: grantFor(m, builtin("read"), ["read"]), access: open, operation: "invoke_exact", role: "agent" }),
			{ decision: "deny", reason: "grant_tool_mismatch" });
	} },
	{ name: "Q10: a proxy call is checked against its inner target; target change denies", run: (m) => {
		const outer = builtin("mcp");
		const a = mcp("context7", "query-docs");
		const b = mcp("context7", "resolve-library-id");
		const ga = grantFor(m, a, ["query"]);
		deepStrictEqual(m.authorizeCall({ tool: outer, target: a, grant: ga, access: open, operation: "query", role: "agent" }), { decision: "allow" });
		deepStrictEqual(m.authorizeCall({ tool: outer, target: b, grant: ga, access: open, operation: "query", role: "agent" }), { decision: "deny", reason: "grant_tool_mismatch" });
		deepStrictEqual(m.authorizeCall({ tool: outer, target: null, grant: grantFor(m, outer, ["invoke"]), access: open, operation: "invoke", role: "agent" }),
			{ decision: "deny", reason: "proxy_target_unresolved" });
	} },
	{ name: "bootstrap control tools pass without a grant; work-only tools are refused to agents", run: (m) => {
		const ask = m.describeTool(builtin("ask_user_question"));
		deepStrictEqual(m.authorizeTool({ descriptor: ask, grant: null, access: open, operation: "ask", role: "agent" }), { decision: "allow" });
		const reportMeta = { name: "zgw_work_report", sourceKind: "gateway" as const, ownerId: "gateway", originalName: "zgw_work_report", parameters: {} };
		const report = m.describeTool(reportMeta);
		deepStrictEqual(m.authorizeTool({ descriptor: report, grant: grantFor(m, reportMeta, ["report"]), access: open, operation: "report", role: "agent" }),
			{ decision: "deny", reason: "role_only" });
	} },
	{ name: "D1: zgw_aside is a classified gateway browser tool with the C7 operations and is denied without a grant", run: (m) => {
		const meta = { name: "zgw_aside", sourceKind: "gateway" as const, ownerId: "gateway", originalName: "zgw_aside", parameters: {} };
		const d = m.describeTool(meta);
		strictEqual(d.opaque, false);
		strictEqual(d.kind, "browser");
		strictEqual(d.availability, "gateway_agent");
		deepStrictEqual(d.operations, ["read", "view", "list", "open_owned", "navigate", "click", "fill", "close"]);
		deepStrictEqual(m.authorizeTool({ descriptor: d, grant: null, access: open, operation: "read", role: "agent" }), { decision: "deny", reason: "no_grant" });
		deepStrictEqual(m.authorizeTool({ descriptor: d, grant: grantFor(m, meta, ["read"]), access: open, operation: "click", role: "agent" }),
			{ decision: "deny", reason: "operation_not_granted" });
	} },
	{ name: "D2: a held call request names the catalog source and the operation the call needs", run: (m) => {
		const aside = m.heldToolRequest({ name: "zgw_aside", parameters: { p: 1 } }, { operation: "screenshot", targetHandle: "h" });
		deepStrictEqual([aside.toolKey.sourceKind, aside.toolKey.ownerId, aside.toolKey.originalName, aside.operation], ["gateway", "gateway", "zgw_aside", "view"]);
		strictEqual(aside.toolKey.registrationDigest, m.registrationDigest({ name: "zgw_aside", sourceKind: "gateway", ownerId: "gateway", originalName: "zgw_aside", parameters: { p: 1 } }));
		strictEqual(m.heldToolRequest({ name: "zgw_aside", parameters: {} }, { operation: "evaluate" }).operation, "read");
		strictEqual(m.heldToolRequest({ name: "zgw_aside", parameters: {} }, { operation: "close_owned" }).operation, "close");
		strictEqual(m.heldToolRequest({ name: "zgw_aside", parameters: {} }, { operation: "list_tabs" }).operation, "list");
		// Only a string Aside operation maps: ["click"] is not the name click, and a call without arguments keeps the first operation.
		strictEqual(m.heldToolRequest({ name: "zgw_aside", parameters: {} }, { operation: ["click"] }).operation, "read");
		strictEqual(m.heldToolRequest({ name: "zgw_aside", parameters: {} }, null).operation, "read");
		// Todo 30: another registration under the name zgw_aside never takes an Aside operation it does not have; it keeps its own first one.
		const other = { name: "zgw_aside", parameters: {}, sourceInfo: { source: "cli:other.ts", path: "/other/aside.ts", scope: "project" } } as const;
		const own = m.describeTool(m.registrationOf(other));
		strictEqual(own.operations.includes("click"), false);
		deepStrictEqual(m.heldToolRequest(other, { operation: "click" }), { toolKey: own.key, operation: own.operations[0] });
		const read = m.heldToolRequest({ name: "read", parameters: {}, sourceKind: "extension" }, { operation: "click" });
		deepStrictEqual([read.toolKey.sourceKind, read.toolKey.ownerId, read.operation], ["builtin", "engine", "read"]);
		// The Aside names map only for zgw_aside: list_tabs on read stays read although read has a list operation of its own.
		strictEqual(m.describeTool(builtin("read")).operations.includes("list"), true);
		strictEqual(m.heldToolRequest({ name: "read", parameters: {}, sourceKind: "extension" }, { operation: "list_tabs" }).operation, "read");
		const unknown = m.heldToolRequest({ name: "brand_new", parameters: {}, sourceKind: "builtin" }, {});
		deepStrictEqual([unknown.toolKey.sourceKind, unknown.toolKey.ownerId, unknown.operation], ["builtin", "unknown", "invoke_exact"]);
		const mcpName = m.heldToolRequest({ name: "mcp_context7_query-docs", parameters: {} }, {});
		deepStrictEqual([mcpName.toolKey.sourceKind, mcpName.operation], ["extension", "invoke_exact"]);
	} },
	{ name: "tool unit: toolOperations names every catalog operation of a known tool by its key and nothing for an unknown tool", run: (m) => {
		deepStrictEqual(m.toolOperations({ sourceKind: "gateway", ownerId: "gateway", originalName: "zgw_aside" }), ["read", "view", "list", "open_owned", "navigate", "click", "fill", "close"]);
		deepStrictEqual(m.toolOperations({ sourceKind: "builtin", ownerId: "engine", originalName: "read" }), ["read", "list"]);
		deepStrictEqual(m.toolOperations({ sourceKind: "builtin", ownerId: "engine", originalName: "webfetch" }), ["fetch"]);
		strictEqual(m.toolOperations({ sourceKind: "extension", ownerId: "engine", originalName: "read" }), null);
		strictEqual(m.toolOperations({ sourceKind: "builtin", ownerId: "unknown", originalName: "brand_new" }), null);
	} },
	{ name: "an internal provider name can never be granted", run: (m) => {
		const d = m.describeTool(builtin("web_search_exa"));
		strictEqual(d.grantable, false);
		deepStrictEqual(m.authorizeTool({ descriptor: d, grant: grantFor(m, builtin("web_search_exa"), ["search"]), access: open, operation: "search", role: "agent" }),
			{ decision: "deny", reason: "not_grantable" });
	} },
];
export async function load(_src: string, root: string): Promise<Modules> { return import(join(root, "src/agent/tool-catalog.ts")); }
