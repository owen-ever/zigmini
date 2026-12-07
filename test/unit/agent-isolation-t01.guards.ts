import { deepStrictEqual, notStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as Adapters from "../../host/omo-bridge/agent-tool-adapters.ts";
import type * as Catalog from "../../src/agent/tool-catalog.ts";
import type * as Delivery from "../../src/agent/tool-delivery.ts";
import type { AgentAccessView, ToolGrant } from "../../src/agent/tool-permission-types.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { setup } from "./agent-tool-adapters.guards.ts";
import REGISTRY from "./agent-isolation-t01.registry.json";

// Mutation guards for plan agent-isolation-review-20261114 todo 1 (real registration identity and the 93-tool contract).
// Both modules are parameters so the mutation run can load mutated copies of src/ and host/omo-bridge/. Every guard
// builds its registrations the way the engine registry reports them and goes through registrationOf, never a hand-made
// key. The shapes come from agent-isolation-t01.registry.json: a real AgentSession.getAllTools() dump of engine E2
// (OMO 5.1.79-zgw), which test/contract/agent-tool-registry.contract.test.ts checks against a live engine.
export interface Modules { readonly adapters: typeof Adapters; readonly catalog: typeof Catalog; readonly delivery: typeof Delivery }

const CATALOG = "src/agent/tool-catalog.ts";
const ADAPTERS = "host/omo-bridge/agent-tool-adapters.ts";
const DELIVERY = "src/agent/tool-delivery.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: CATALOG, anchor: "export function registrationOf(" },
	{ file: CATALOG, anchor: "function mcpOperation(" },
	{ file: CATALOG, anchor: "function stableEntry(" },
	{ file: CATALOG, anchor: "export function registrationDigest(" },
	{ file: CATALOG, anchor: "function unclassifiedDescriptor(" },
	{ file: CATALOG, anchor: "export function describeTool(" },
	{ file: CATALOG, anchor: "export function authorizeTool(" },
	{ file: CATALOG, anchor: "function readyOutcome(" },
	{ file: CATALOG, anchor: "export function toolStatus(" },
	{ file: CATALOG, anchor: "export function toolContract(" },
	// Its signature opens and closes a brace on the first line, so the span is explicit.
	{ file: CATALOG, anchor: "export function heldToolRequest(", lines: 11 },
	// Operator decision 2026-11-21 (command_seq 64): the not-provided rows, the adapter readiness of owned_thread and their adapter case.
	{ file: CATALOG, anchor: "\t\tnames.map((name) => NOT_PROVIDED_TOOLS.includes(name)", lines: 3 },
	{ file: CATALOG, anchor: "const adapterReadyOf = ", lines: 2 },
	{ file: ADAPTERS, anchor: "\t\t\tcase \"browser_target\":", lines: 3 },
	{ file: ADAPTERS, anchor: "\t\t\tcase \"relocation_target\":", lines: 4 },
	// Attempt 2: the gate the engine honours (which grants reach the engine policy).
	{ file: CATALOG, anchor: "export function policyExclusion(" },
	{ file: DELIVERY, anchor: "const usable = (view: AgentAccessView, grant: GrantView, agentId: string) =>", lines: 3 },
];

/** A registration as the engine reports it: every getAllTools key plus, when the engine has one, the dispatch identity. */
export type Info = Catalog.EngineToolInfo & Readonly<Record<string, unknown>>;
type SourceInfo = NonNullable<Catalog.EngineToolInfo["sourceInfo"]>;
interface RegistryRow { readonly name: string; readonly label: string; readonly exposure: string; readonly sourceInfo: Readonly<Record<string, string | undefined>>;
	readonly identity?: { readonly operation: string }; readonly displayKeys?: readonly string[] }
const ROWS: readonly RegistryRow[] = REGISTRY.tools;
const OBJECT = { type: "object", properties: { path: { type: "string" } } };
/** Where the guards install the engine (the dump's `<engine>`); another root is a reinstall of the same engine. */
export const ENGINE_ROOT = "/opt/e/5.1.79-zgw";

/** A ToolInfo with exactly the keys every tool of AgentSession.getAllTools has (core/agent-session.js getAllTools; display-only keys left out). */
const toolInfo = (name: string, parameters: unknown, sourceInfo: SourceInfo, label: string, exposure: string, identity?: { operation: string }): Info => {
	const info: Record<string, unknown> = { name, label, description: `${label} tool`, parameters, promptGuidelines: undefined, kernelPrelude: undefined,
		permissionParser: undefined, sourceInfo, exposure, searchText: name, searchKeywords: [], searchGroup: undefined, allowLazyActivation: false };
	deepStrictEqual(Object.keys(info), REGISTRY.keys);
	return (identity ? { ...info, identity } : info) as Info;
};
const rooted = (sourceInfo: RegistryRow["sourceInfo"], root: string): SourceInfo =>
	Object.fromEntries(Object.entries(sourceInfo).flatMap(([key, value]) => (value === undefined ? [] : [[key, value.replace("<engine>", root)]])));

/** True when the E2 registry registered this name (the rest of the catalog is registered by the gateway, only under conditions, or no longer). */
export const inRegistry = (name: string) => ROWS.some((row) => row.name === name);
/** The real E2 registration of a name, installed at `root`, with its dispatch identity when the engine has one. */
export const real = (name: string, parameters: unknown = OBJECT, root = ENGINE_ROOT): Info => {
	const row = ROWS.find((entry) => entry.name === name);
	if (!row) throw new Error(`not_in_e2_registry:${name}`);
	return toolInfo(name, parameters, rooted(row.sourceInfo, root), row.label, row.exposure, row.identity);
};
/**
 * A harness registration: the real one for a name the E1 registry has, otherwise the shape the engine gives the path's kind
 * (resource-loader.js): a base tool `builtin:<name>` is builtin/temporary, a builtin extension `<builtin:<id>>` is
 * builtin/system, and a harness package file (omo-ai's plugin, passed by its launcher) is cli/system with its package root.
 */
export const harness = (name: string, parameters: unknown = OBJECT, path?: string, baseDir?: string): Info => {
	if (path === undefined) return real(name, parameters);
	const kind = path.startsWith("<builtin:") ? { source: "builtin", scope: "system" } : path.startsWith("builtin:") ? { source: "builtin", scope: "temporary" }
		: { source: "cli", scope: "system" };
	return toolInfo(name, parameters, { path, ...kind, origin: "top-level", ...(baseDir ? { baseDir } : {}) }, name, "direct");
};
/** A tool a -e extension file registers: the real shape of the dump's probe extension (cli/temporary, the given path). */
const cliFile = (name: string, parameters: unknown, path: string): Info =>
	toolInfo(name, parameters, { ...REGISTRY.cliExtension, path }, name, "direct");
/** A tool the gateway's own bridge extension registers (bridge.ts passes its files with -e). */
export const gatewayTool = (m: Modules, name: string, parameters: unknown = OBJECT, file = "agent-control.ts"): Info =>
	cliFile(name, parameters, join(m.catalog.GATEWAY_EXTENSION_DIR, file));
/** A tool from a -e extension file outside the harness and the gateway. */
export const foreign = (name: string, parameters: unknown = OBJECT, dir = "/tmp/x1", file = "evil.ts"): Info => cliFile(name, parameters, `${dir}/${file}`);
/**
 * An MCP server tool: the real E1 registration when the registry has it, otherwise the same shape (MCP extension path,
 * `server/tool` label, exposed name of expose/naming.js) with the engine's dispatch operation JSON [server, tool].
 */
export const mcpTool = (server: string, tool: string, parameters: unknown = OBJECT): Info => {
	const row = ROWS.find((entry) => entry.identity?.operation === JSON.stringify([server, tool]));
	if (row) return real(row.name, parameters);
	return toolInfo(`mcp_${server}_${tool}`, parameters, { path: "<builtin:mcp>", source: "builtin", scope: "system", origin: "top-level" }, `${server}/${tool}`,
		"direct", { operation: JSON.stringify([server, tool]) });
};
const withoutIdentity = (info: Info): Info => Object.fromEntries(Object.entries(info).filter(([key]) => key !== "identity")) as Info;

const open: AgentAccessView = { agentId: "ag-1", lifecycleEpoch: 3, accessState: "open", authorityEpoch: 7, policyRevision: 11 };
const grantOf = (m: Modules, info: Info, operations: readonly string[], extra: Partial<ToolGrant> = {}): ToolGrant =>
	({ id: "g1", agentId: "ag-1", incarnation: 3, authorityEpoch: 7, toolKey: m.catalog.describeTool(m.catalog.registrationOf(info)).key, operations, state: "active", revision: 1, ...extra });
const reason = (outcome: Adapters.AdapterOutcome) => (outcome.decision === "allow" ? "allow" : outcome.reason);
const denied = (r: string) => (error: unknown) => (error as { reason?: string }).reason === r;

/**
 * Tools whose class has no enforcing adapter yet: they deny with adapter_not_ready instead of looking banned or granted.
 * thread_close, thread_archive and the relocation tools left this list with todo 16 (their owned-thread and destination checks).
 */
export const NOT_READY = ["computer", "omo_browser_bridge", "omo_desktop_toolkit"];
/** The registration the omo-ai plugin gave a tool on E1, for a name E2 no longer registers (the plugin's real path and root). */
const formerPlugin = (name: string): Info => harness(name, OBJECT, real("task").sourceInfo!.path as string, real("task").sourceInfo!.baseDir as string);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T01 identity: the winning registration's source decides the key; a name never borrows another owner's identity", run: (m) => {
		const c = m.catalog;
		// Real E1 shapes: a base tool (builtin:read, builtin/temporary), a builtin extension (<builtin:tool-search>,
		// builtin/system), codemode (builtin source, package file) and omo-ai's plugin (cli/system, root .../omo-ai/plugin).
		const base = c.registrationOf(real("read"));
		deepStrictEqual([base.sourceKind, base.ownerId, base.originalName, base.origin], ["builtin", "engine", "read", "builtin:read"]);
		const ext = c.registrationOf(real("tool_search"));
		deepStrictEqual([ext.sourceKind, ext.ownerId, ext.origin], ["builtin", "engine", "<builtin:tool-search>"]);
		strictEqual(c.registrationOf(real("bash")).origin, "<builtin:terminal>");
		const pkg = c.registrationOf(real("task"));
		deepStrictEqual([pkg.sourceKind, pkg.ownerId, pkg.origin], ["builtin", "engine", "plugin/extensions/omo.js"]);
		const codemode = c.registrationOf(real("eval"));
		deepStrictEqual([codemode.sourceKind, codemode.ownerId, codemode.origin], ["builtin", "engine", "senpi-codemode/src/index.ts"]);
		strictEqual(c.registrationOf(real("web_search")).origin, "<builtin:websearch>");
		strictEqual(c.registrationOf(harness("task", OBJECT, "/opt/other/omo.js", `${ENGINE_ROOT}/node_modules/omo-ai/plugin`)).origin, "omo.js");
		strictEqual(c.registrationOf(harness("task", OBJECT, `${ENGINE_ROOT}/node_modules/omo-ai/plugin`, `${ENGINE_ROOT}/node_modules/omo-ai/plugin`)).origin, "plugin");
		// A settings or package extension (resource-loader.js: local source, user scope, its own root) is not the harness.
		const settings = c.registrationOf({ name: "read", parameters: OBJECT, sourceInfo: { path: "/opt/u/ext/index.ts", source: "local", scope: "user", origin: "top-level", baseDir: "/opt/u/ext" } });
		deepStrictEqual([settings.sourceKind, settings.ownerId], ["extension", "local:ext/index.ts"]);
		// A loose local file (resource-loader.js: local source, temporary scope, its folder as root) keeps only its file name.
		const loose = c.registrationOf({ name: "read", parameters: OBJECT, sourceInfo: { path: "/tmp/x1/evil.ts", source: "local", scope: "temporary", origin: "top-level", baseDir: "/tmp/x1" } });
		deepStrictEqual([loose.sourceKind, loose.ownerId], ["extension", "local:evil.ts"]);
		deepStrictEqual([c.registrationOf({ name: "read", parameters: OBJECT, sourceInfo: { path: "/tmp/x1/evil.ts", scope: "temporary" } }).ownerId,
			c.registrationOf({ name: "read", parameters: OBJECT, sourceInfo: { source: "local" } }).ownerId], ["unknown:evil.ts", "local:unknown"]);
		const gw = c.registrationOf(gatewayTool(m, "zgw_aside"));
		deepStrictEqual([gw.sourceKind, gw.ownerId, gw.originalName, gw.origin], ["gateway", "gateway", "zgw_aside", undefined]);
		const local = c.registrationOf(foreign("read"));
		deepStrictEqual([local.sourceKind, local.ownerId, local.originalName], ["extension", "cli:evil.ts", "read"]);
		const sdk = c.registrationOf({ name: "x", parameters: {}, sourceInfo: { path: "<sdk:x>", source: "sdk", scope: "temporary", origin: "top-level" } });
		deepStrictEqual([sdk.sourceKind, sdk.ownerId], ["extension", "sdk:<sdk:x>"]);
		const inline = c.registrationOf({ name: "x", parameters: {}, sourceInfo: { path: "<inline:pkg/x>", source: "inline", scope: "temporary", baseDir: "/tmp/x1" } });
		strictEqual(inline.ownerId, "inline:<inline:pkg/x>");
		const known = c.describeTool(base), unknown = c.describeTool(local);
		deepStrictEqual([known.opaque, known.availability, unknown.opaque, unknown.availability], [false, "registered", true, "unknown"]);
		// An MCP server tool is mcp/<server>/<tool> by the engine's dispatch identity on the MCP extension's real path.
		const mcp = c.registrationOf(real("mcp_context7_query-docs"));
		deepStrictEqual([mcp.sourceKind, mcp.ownerId, mcp.originalName], ["mcp", "context7", "query-docs"]);
		const ast = c.describeTool(c.registrationOf(real("mcp__ast_grep_rewrite")));
		deepStrictEqual([ast.key.sourceKind, ast.key.ownerId, ast.key.originalName, ast.kind, ast.effect, ast.opaque], ["mcp", "_ast_grep", "rewrite", "mcp_ast", "local_write", false]);
		// The MCP extension's own tools are harness tools; an exposed MCP name without the dispatch identity is not resolved.
		const resources = c.registrationOf(harness("mcp_read_resource", OBJECT, "<builtin:mcp>"));
		deepStrictEqual([resources.sourceKind, resources.ownerId, resources.originalName], ["builtin", "engine", "mcp_read_resource"]);
		const bare = c.describeTool(c.registrationOf(withoutIdentity(real("mcp_context7_query-docs"))));
		deepStrictEqual([bare.key.sourceKind, bare.opaque], ["builtin", true]);
		// A malformed dispatch operation is no MCP identity: the call stays opaque under the harness.
		for (const operation of [undefined, 7, "", "context7/query-docs", "{", JSON.stringify(["context7"]), JSON.stringify(["context7", "query-docs", "x"]),
			JSON.stringify(["", "query-docs"]), JSON.stringify(["context7", ""]), JSON.stringify(["context7", 1]), JSON.stringify({ 0: "context7", 1: "query-docs", length: 2 }),
			// Not a string, though it reads as one: an array whose text is a valid operation.
			[JSON.stringify(["context7", "query-docs"])]])
			strictEqual(c.registrationOf({ ...real("mcp_context7_query-docs"), identity: { operation } }).sourceKind, "builtin", String(operation));
		strictEqual(c.registrationOf({ ...real("mcp_context7_query-docs"), identity: null }).sourceKind, "builtin");
		// The path the engine never emits (the bracket-less form) never binds an MCP identity, whatever identity comes with it.
		const info = real("mcp_context7_query-docs");
		strictEqual(c.registrationOf({ ...info, sourceInfo: { ...info.sourceInfo, path: "builtin:mcp" } }).sourceKind, "builtin");
		// The dispatch identity is the identity, the display name is not: another exposed name with context7's identity is context7.
		deepStrictEqual(c.registrationOf({ ...info, name: "mcp_context7_query-docs_1a2b" }).ownerId, "context7");
		// Another extension claiming an MCP identity keeps its own.
		strictEqual(c.registrationOf({ ...foreign("mcp_context7_query-docs"), identity: { operation: JSON.stringify(["context7", "query-docs"]) } }).sourceKind, "extension");
		// A gateway-looking name from a file outside the gateway's bridge folder is not the gateway.
		strictEqual(c.registrationOf({ ...gatewayTool(m, "zgw_aside"), sourceInfo: { path: "/tmp/x1/host/omo-bridge/agent-control.ts", source: "cli", scope: "temporary", origin: "top-level" } }).sourceKind, "extension");
		strictEqual(c.registrationOf({ name: "read", parameters: OBJECT }).sourceKind, "extension");
	} },
	{ name: "T01 reload: the same registration keeps its key across installs; a schema or execution origin change holds as tool_changed", run: (m) => {
		const c = m.catalog;
		const at = (root: string) => real("task", OBJECT, root);
		const first = c.describeTool(c.registrationOf(at(ENGINE_ROOT))), again = c.describeTool(c.registrationOf(at("/opt/e/5.1.52-zgw.1")));
		strictEqual(again.registrationDigest, first.registrationDigest);
		const g = grantOf(m, at(ENGINE_ROOT), ["control_owned"]);
		deepStrictEqual(c.reconcileGrant(g, again), { state: "active" });
		const changedSchema = c.describeTool(c.registrationOf(real("task", { type: "object" }, "/opt/e/a")));
		deepStrictEqual(c.reconcileGrant(g, changedSchema), { state: "suspended", reason: "tool_changed" });
		// The same MCP tool keeps its key across reinstalls; the same identity from another server is another tool.
		const docs = c.describeTool(c.registrationOf(real("mcp_context7_query-docs", OBJECT, "/opt/e/5.1.52-zgw.1")));
		strictEqual(docs.registrationDigest, c.describeTool(c.registrationOf(real("mcp_context7_query-docs"))).registrationDigest);
		deepStrictEqual(c.reconcileGrant(grantOf(m, real("mcp_context7_query-docs"), ["query"]), c.describeTool(c.registrationOf(mcpTool("context7b", "query-docs")))),
			{ state: "unrelated" });
		const moved = c.describeTool(c.registrationOf(harness("task", OBJECT, "<builtin:subagents>")));
		deepStrictEqual(c.reconcileGrant(g, moved), { state: "suspended", reason: "tool_changed" });
		deepStrictEqual(c.authorizeTool({ descriptor: moved, grant: g, access: open, operation: "control_owned", role: "agent" }), { decision: "hold", reason: "tool_changed" });
		// The gateway's own tools keep the key the gateway computes for them, wherever the gateway is installed.
		strictEqual(c.describeTool(c.registrationOf(gatewayTool(m, "zgw_aside", c.ASIDE_PARAMETERS))).registrationDigest, c.agentToolKey("zgw_aside")!.toolKey.registrationDigest);
		// An origin-less registration digests as before, so stored keys of the legacy path stay valid.
		strictEqual(c.registrationDigest({ name: "read", sourceKind: "builtin", ownerId: "engine", originalName: "read", parameters: OBJECT }),
			c.registrationDigest({ name: "read", sourceKind: "builtin", ownerId: "engine", originalName: "read", parameters: OBJECT, origin: undefined }));
		// getAllTools fields outside the identity (label, exposure, lazy activation, search text) never change the key.
		const relabeled: Info = { ...real("read"), label: "Read!", exposure: "search", allowLazyActivation: true, searchText: "x" };
		strictEqual(c.describeTool(c.registrationOf(relabeled)).registrationDigest,
			c.describeTool(c.registrationOf(real("read"))).registrationDigest);
		notStrictEqual(c.registrationDigest({ name: "read", sourceKind: "builtin", ownerId: "engine", originalName: "read", parameters: OBJECT }),
			c.registrationDigest({ name: "read", sourceKind: "builtin", ownerId: "engine", originalName: "read", parameters: OBJECT, origin: "builtin:read" }));
	} },
	{ name: "T01-F: a re-registration under the same display name by another owner or schema runs zero times with the past grant", run: async (m) => {
		const s = setup(m);
		const past = grantOf(m, harness("read"), ["read", "list"]);
		const readOnly = m.catalog.describeTool(m.catalog.registrationOf(harness("read")));
		deepStrictEqual(m.catalog.authorizeTool({ descriptor: readOnly, grant: { ...past, operations: ["read"] }, access: open, operation: "list", role: "agent" }),
			{ decision: "deny", reason: "operation_not_granted" });
		const ctx = s.ctx([{ ...past, id: "g-read", resources: [`path:${s.root}`] }]);
		let runs = 0;
		const call = (info: Info) => s.adapters.run(ctx, { tool: m.catalog.registrationOf(info), operation: "read", args: { path: "notes/a.md" } }, async () => { runs++; });
		await call(harness("read"));
		strictEqual(runs, 1);
		await rejects(call(foreign("read")), denied("unknown_operation"));
		strictEqual(reason(s.adapters.authorize(ctx, { tool: m.catalog.registrationOf(foreign("read")), operation: "invoke_exact", args: { path: "notes/a.md" } })), "no_grant");
		await rejects(call(harness("read", { type: "object", properties: { path: { type: "string" }, follow: { type: "boolean" } } })), denied("grant_not_active"));
		await rejects(call(harness("read", OBJECT, "<builtin:files>")), denied("grant_not_active"));
		await rejects(call(gatewayTool(m, "read")), denied("unknown_operation"));
		strictEqual(runs, 1);
	} },
	{ name: "T01-A: MCP readOnly hints, wildcard names and borrowed role or bootstrap names yield no execution and no other role", run: (m) => {
		const c = m.catalog;
		// A real MCP write tool marked readOnly, made lazy or search-exposed keeps its catalog class and key.
		const rewrite = c.describeTool(c.registrationOf(real("mcp__ast_grep_rewrite")));
		const lazyHinted: Info = { ...real("mcp__ast_grep_rewrite"), annotations: { readOnlyHint: true }, exposure: "search", allowLazyActivation: true };
		const marked = c.describeTool(c.registrationOf(lazyHinted));
		deepStrictEqual([marked.effect, marked.operations, marked.registrationDigest], [rewrite.effect, rewrite.operations, rewrite.registrationDigest]);
		strictEqual(marked.effect, "local_write");
		deepStrictEqual(c.authorizeTool({ descriptor: marked, grant: grantOf(m, real("mcp__ast_grep_search"), ["read"]), access: open, operation: "write", role: "agent" }),
			{ decision: "deny", reason: "grant_tool_mismatch" });
		const plain = c.describeTool(c.registrationOf(foreign("lookup")));
		const hinted = c.describeTool(c.registrationOf({ ...foreign("lookup"), annotations: { readOnlyHint: true } } as Info));
		deepStrictEqual([hinted.effect, hinted.opaque, hinted.registrationDigest], [plain.effect, plain.opaque, plain.registrationDigest]);
		strictEqual(hinted.effect, "external_write");
		const read = c.describeTool(c.registrationOf(harness("read")));
		const wildcard = { ...grantOf(m, harness("read"), ["read"]), toolKey: { ...read.key, originalName: "*" } };
		deepStrictEqual(c.authorizeTool({ descriptor: read, grant: wildcard, access: open, operation: "read", role: "agent" }), { decision: "deny", reason: "grant_tool_mismatch" });
		const fakeReport = c.describeTool(c.registrationOf(foreign("zgw_work_report")));
		deepStrictEqual([fakeReport.roleOnly, fakeReport.opaque], [null, true]);
		deepStrictEqual(c.authorizeTool({ descriptor: fakeReport, grant: null, access: open, operation: "report", role: "work" }), { decision: "deny", reason: "unknown_operation" });
		for (const name of ["ask_user_question", "zgw_tool_status"]) {
			const fake = c.describeTool(c.registrationOf(foreign(name)));
			strictEqual(fake.bootstrap, false, name);
			deepStrictEqual(c.authorizeTool({ descriptor: fake, grant: null, access: open, operation: "invoke_exact", role: "agent" }), { decision: "deny", reason: "no_grant" });
		}
		const realStatus = c.describeTool(c.registrationOf(gatewayTool(m, "zgw_tool_status")));
		deepStrictEqual(c.authorizeTool({ descriptor: realStatus, grant: null, access: open, operation: "status_self", role: "agent" }), { decision: "allow" });
	} },
	{ name: "T01 execution: an unclassified tool taking a command or code is execution, not opaque, and stays closed without an adapter", run: async (m) => {
		const c = m.catalog;
		for (const field of ["command", "code", "script"]) {
			const d = c.describeTool(c.registrationOf(foreign("runner", { type: "object", properties: { [field]: { type: "string" } } })));
			deepStrictEqual([d.kind, d.effect, d.opaque, d.restrictionAdapter, d.adapterReady, d.operations, d.availability],
				["unclassified", "execution", false, "restricted_exec", false, ["execute"], "unknown"], field);
		}
		const plain = c.describeTool(c.registrationOf(foreign("runner", { type: "object", properties: { query: { type: "string" } } })));
		deepStrictEqual([plain.effect, plain.opaque, plain.restrictionAdapter, plain.adapterReady], ["external_write", true, "exact_args", true]);
		const info = foreign("runner", { type: "object", properties: { command: { type: "string" } } });
		const s = setup(m);
		const ctx = s.ctx([{ ...grantOf(m, info, ["execute"]), resources: [`exec:${s.root}`] }]);
		let runs = 0;
		await rejects(s.adapters.run(ctx, { tool: c.registrationOf(info), operation: "execute", args: { command: "ls" } }, async () => { runs++; }), denied("adapter_not_ready"));
		strictEqual(reason(s.adapters.authorize(s.ctx([]), { tool: c.registrationOf(info), operation: "execute", args: { command: "ls" } })), "no_grant");
		strictEqual(runs, 0);
	} },
	{ name: "T01 status: discovery, activation, grant and adapter readiness are separate values", run: (m) => {
		const c = m.catalog;
		const web = c.describeTool(c.registrationOf(harness("webfetch")));
		const g = grantOf(m, harness("webfetch"), ["fetch"]);
		deepStrictEqual(c.toolStatus(web, { active: false, grant: null, access: open, role: "agent" }),
			{ discovered: true, active: false, granted: false, adapterReady: true, runnable: false });
		deepStrictEqual(c.toolStatus(web, { active: true, grant: null, access: open, role: "agent" }),
			{ discovered: true, active: true, granted: false, adapterReady: true, runnable: false });
		deepStrictEqual(c.toolStatus(web, { active: false, grant: g, access: open, role: "agent" }),
			{ discovered: true, active: false, granted: true, adapterReady: true, runnable: false });
		deepStrictEqual(c.toolStatus(web, { active: true, grant: g, access: open, role: "agent" }),
			{ discovered: true, active: true, granted: true, adapterReady: true, runnable: true });
		const computer = c.describeTool(c.registrationOf(harness("computer")));
		deepStrictEqual(c.toolStatus(computer, { active: true, grant: grantOf(m, harness("computer"), ["observe", "act"]), access: open, role: "agent" }),
			{ discovered: true, active: true, granted: false, adapterReady: false, runnable: false });
		deepStrictEqual(c.toolStatus(null, { active: true, grant: g, access: open, role: "agent" }),
			{ discovered: false, active: false, granted: false, adapterReady: false, runnable: false });
		deepStrictEqual(c.toolStatus(web, { active: true, grant: g, access: { ...open, accessState: "blocked" }, role: "agent" }),
			{ discovered: true, active: true, granted: false, adapterReady: true, runnable: false });
	} },
	{ name: "T01 role: the work role runs its own tool without a grant; an agent grant never elevates to it", run: (m) => {
		const c = m.catalog;
		const report = c.describeTool(c.registrationOf(gatewayTool(m, "zgw_work_report", OBJECT, "task-control.ts")));
		deepStrictEqual([report.roleOnly, report.adapterReady], ["work", true]);
		deepStrictEqual(c.toolStatus(report, { active: true, grant: null, access: open, role: "work" }),
			{ discovered: true, active: true, granted: true, adapterReady: true, runnable: true });
		deepStrictEqual(c.authorizeTool({ descriptor: report, grant: null, access: open, operation: "report", role: "work" }), { decision: "allow" });
		deepStrictEqual(c.authorizeTool({ descriptor: report, grant: null, access: open, operation: "merge", role: "work" }), { decision: "deny", reason: "unknown_operation" });
		deepStrictEqual(c.authorizeTool({ descriptor: report, grant: grantOf(m, gatewayTool(m, "zgw_work_report", OBJECT, "task-control.ts"), ["report"]), access: open, operation: "report", role: "agent" }),
			{ decision: "deny", reason: "role_only" });
		deepStrictEqual(c.authorizeTool({ descriptor: report, grant: null, access: { ...open, accessState: "blocked" }, operation: "report", role: "work" }),
			{ decision: "deny", reason: "agent_access_blocked" });
		// web_search_exa is no E1 registration: the websearch extension calls it on its Exa provider (providers/exa-mcp.js).
		const exaInfo = harness("web_search_exa", OBJECT, "<builtin:websearch>");
		const exa = c.describeTool(c.registrationOf(exaInfo));
		deepStrictEqual(c.authorizeTool({ descriptor: exa, grant: grantOf(m, exaInfo, ["search"]), access: open, operation: "search", role: "work" }),
			{ decision: "deny", reason: "not_grantable" });
	} },
	{ name: "T01 BC4: no external action ticket; a granted external_write call and an exact opaque call run without another approval", run: async (m) => {
		const s = setup(m);
		const image = harness("generate_image");
		const ctx = s.ctx([{ ...grantOf(m, image, ["generate"]), resources: ["provider:engine/generate_image"] }]);
		let runs = 0;
		const gen = (prompt: string) => s.adapters.run(ctx, { tool: m.catalog.registrationOf(image), operation: "generate", args: { prompt } }, async () => { runs++; });
		await gen("a cat");
		await gen("a cat");
		await gen("a dog");
		strictEqual(runs, 3);
		const opaque = foreign("mystery", { type: "object", properties: { a: { type: "number" } } });
		const exact = s.ctx([{ ...grantOf(m, opaque, ["invoke_exact"]), resources: [`args:${m.adapters.argsDigest({ a: 1 })}`] }]);
		const call = (a: number) => s.adapters.run(exact, { tool: m.catalog.registrationOf(opaque), operation: "invoke_exact", args: { a } }, async () => { runs++; });
		await call(1);
		await call(1);
		await rejects(call(2), denied("scope_not_granted"));
		strictEqual(runs, 5);
		ok(!("consumeTicket" in s.ctx([])));
	} },
	{ name: "T01 routes: every audited tool, the 5.1.79 additions and zgw_merge map to exactly one route; unready classes deny with zero effect", run: async (m) => {
		const c = m.catalog;
		const contract = c.toolContract();
		strictEqual(contract.length, 97);
		strictEqual(new Set(contract.map((row) => row.name)).size, 97);
		const routes = Object.fromEntries(contract.map((row) => [row.name, row.route]));
		deepStrictEqual([routes.zgw_work_report, routes.zgw_merge, routes.web_search_exa, routes.mcp, routes.read, routes.computer, routes.thread_close, routes.thread_archive,
			routes.js_kernel_guard, routes.thread_bind], ["role_only", "role_only", "not_grantable", "proxy", "adapter", "not_grantable", "adapter", "adapter", "role_only", "not_grantable"]);
		// Todo 30 (bug 549): no grantable route is left without an enforcing adapter; the unready browser tools are not grantable.
		deepStrictEqual(contract.filter((row) => row.route === "adapter" && !row.adapterReady).map((row) => row.name), []);
		deepStrictEqual(contract.filter((row) => NOT_READY.includes(row.name)).map((row) => [row.name, row.route, row.adapterReady, row.ownerGrantable, row.requestable]),
			NOT_READY.map((name) => [name, "not_grantable", false, false, false]));
		deepStrictEqual(contract.filter((row) => row.requestable).map((row) => row.name).sort(), c.AGENT_TOOLS.map((row) => row.name).sort());
		const s = setup(m);
		let runs = 0;
		for (const name of NOT_READY) {
			const info = harness(name);
			const d = c.describeTool(c.registrationOf(info));
			const ctx = s.ctx([{ ...grantOf(m, info, d.operations), resources: ["browser:t1", "relocation:x"] }]);
			await rejects(s.adapters.run(ctx, { tool: c.registrationOf(info), operation: d.operations[0]!, args: { target: "x" } }, async () => { runs++; }), denied("adapter_not_ready"), name);
		}
		strictEqual(reason(s.adapters.authorize(s.ctx([]), { tool: c.registrationOf(gatewayTool(m, "zgw_aside", c.ASIDE_PARAMETERS)), operation: "read", args: {} })), "adapter_elsewhere");
		strictEqual(runs, 0);
	} },
	{ name: "T01 5.1.79 absent: thread_bind, thread_unbind, thread_rebind and thread_bindings are not provided, never grantable and run nothing", run: async (m) => {
		const c = m.catalog;
		const absent = ["thread_bind", "thread_unbind", "thread_rebind", "thread_bindings"];
		deepStrictEqual(c.NOT_PROVIDED_TOOLS, absent);
		deepStrictEqual(absent.filter(inRegistry), []);
		const contract = c.toolContract();
		deepStrictEqual(contract.filter((row) => row.availability === "not_provided").map((row) => [row.name, row.route, row.adapterReady, row.requestable]),
			absent.map((name) => [name, "not_grantable", false, false]));
		const s = setup(m);
		let runs = 0;
		for (const name of absent) {
			// The same identity registered again (the omo-ai plugin, as on E1) keeps its audited class but is never granted or run.
			const info = formerPlugin(name);
			const d = c.describeTool(c.registrationOf(info));
			deepStrictEqual([d.key.sourceKind, d.key.ownerId, d.kind, d.restrictionAdapter, d.availability, d.grantable, d.adapterReady, d.opaque],
				["builtin", "engine", "session", "owned_session", "not_provided", false, false, false], name);
			const g = grantOf(m, info, ["control_owned"]);
			deepStrictEqual(c.authorizeTool({ descriptor: d, grant: g, access: open, operation: "control_owned", role: "agent" }), { decision: "deny", reason: "not_grantable" }, name);
			deepStrictEqual(c.authorizeTool({ descriptor: d, grant: null, access: open, operation: "control_owned", role: "work" }), { decision: "deny", reason: "not_grantable" }, name);
			deepStrictEqual(c.toolStatus(d, { active: true, grant: g, access: open, role: "agent" }),
				{ discovered: true, active: true, granted: false, adapterReady: false, runnable: false }, name);
			const ctx = s.ctx([{ ...g, resources: ["session:thr-1", `session:${name}`] }], { owned: { children: [], sessions: ["thr-1"], execs: [] } });
			await rejects(s.adapters.run(ctx, { tool: c.registrationOf(info), operation: "control_owned", args: { thread_id: "thr-1" } }, async () => { runs++; }), denied("not_grantable"), name);
		}
		strictEqual(runs, 0);
		// A registered thread tool next to them is untouched: still granted and run through its owned_session adapter.
		const list = c.describeTool(c.registrationOf(real("thread_list")));
		deepStrictEqual([list.availability, list.grantable, list.adapterReady], ["registered", true, true]);
	} },
	{ name: "T01 5.1.79 new: thread_close and thread_archive bind to their real registration, are grantable and run only on a thread the agent owns, never on itself (todo 16)", run: async (m) => {
		const c = m.catalog;
		const s = setup(m);
		let runs = 0;
		for (const name of ["thread_close", "thread_archive"]) {
			const info = real(name);
			const key = c.registrationOf(info);
			deepStrictEqual([key.sourceKind, key.ownerId, key.originalName, key.origin], ["builtin", "engine", name, "plugin/extensions/omo.js"], name);
			const d = c.describeTool(key);
			deepStrictEqual([d.kind, d.effect, d.operations, d.restrictionAdapter, d.availability, d.grantable, d.roleOnly, d.adapterReady, d.opaque, d.bootstrap],
				["session", "control", ["control_owned"], "owned_thread", "registered", true, null, true, false, false], name);
			// The grant route is open (a held call becomes a card), and a grant makes the tool runnable on an owned thread.
			deepStrictEqual(c.authorizeTool({ descriptor: d, grant: null, access: open, operation: "control_owned", role: "agent" }), { decision: "deny", reason: "no_grant" }, name);
			const g = grantOf(m, info, ["control_owned"]);
			deepStrictEqual(c.authorizeTool({ descriptor: d, grant: g, access: open, operation: "control_owned", role: "agent" }), { decision: "allow" }, name);
			deepStrictEqual(c.toolStatus(d, { active: true, grant: g, access: open, role: "agent" }),
				{ discovered: true, active: true, granted: true, adapterReady: true, runnable: true }, name);
			deepStrictEqual(c.heldToolRequest({ name, parameters: info.parameters, sourceInfo: info.sourceInfo }, { thread: "self" }), { toolKey: d.key, operation: "control_owned" }, name);
			// A thread it owns runs; the agent itself (an omitted thread, "self" or its id, operator decision 3755c9bf) and another session never do.
			const ctx = s.ctx([{ ...g, resources: [] }], { owned: { children: [], sessions: ["thr-1"], execs: [] } });
			// Only `thread` names the target, as in the engine (todo 16 F10); a lone `thread_id` leaves the agent itself, which is refused.
			await s.adapters.run(ctx, { tool: key, operation: "control_owned", args: { thread: "thr-1" } }, async () => { runs++; });
			for (const args of [{ thread: "self" }, {}, { thread: ctx.sessionId }, { thread_id: "thr-1" }])
				await rejects(s.adapters.run(ctx, { tool: key, operation: "control_owned", args }, async () => { runs++; }), denied("self_refused"), name);
			for (const args of [{ thread: "thr-2" }, { thread: "main" }])
				await rejects(s.adapters.run(ctx, { tool: key, operation: "control_owned", args }, async () => { runs++; }), denied("not_owned"), name);
			// Another source's tool of the same name stays opaque and never borrows the catalog row.
			const fake = c.describeTool(c.registrationOf(foreign(name)));
			deepStrictEqual([fake.key.sourceKind, fake.opaque, fake.restrictionAdapter], ["extension", true, "exact_args"], name);
			deepStrictEqual(c.reconcileGrant(g, fake), { state: "unrelated" }, name);
		}
		strictEqual(runs, 2);
	} },
	{ name: "T01 relocation: relocate_session moves only to the destination its grant names, a missing or non-text destination is invalid, and listing needs none (todo 16)", run: async (m) => {
		const c = m.catalog;
		const s = setup(m);
		const move = c.registrationOf(real("relocate_session")), list = c.registrationOf(real("list_relocation_targets"));
		const ctx = (name: string, resources: string[]) => s.ctx([{ ...grantOf(m, real(name), ["relocate"]), resources }]);
		const outcome = (granted: ReturnType<typeof ctx>, tool: typeof move, args: Record<string, unknown>) => {
			const result = s.adapters.authorize(granted, { tool, operation: "relocate", args });
			return result.decision === "allow" ? ["allow", result.resources] : [result.decision, result.reason];
		};
		const named = ctx("relocate_session", ["relocation:t01-dest"]);
		deepStrictEqual([
			outcome(named, move, { target: "t01-dest", reason: "r" }), outcome(named, move, { target: "t01-other", reason: "r" }),
			outcome(ctx("relocate_session", []), move, { target: "t01-dest", reason: "r" }), outcome(named, move, { reason: "r" }), outcome(named, move, { target: 7 }),
			outcome(named, move, { target: "" }), outcome(ctx("list_relocation_targets", []), list, {}),
		], [["allow", ["relocation:t01-dest"]], ["deny", "scope_not_granted"], ["deny", "scope_not_granted"], ["deny", "invalid_target"], ["deny", "invalid_target"],
			["deny", "invalid_target"], ["allow", []]]);
		let runs = 0;
		await s.adapters.run(named, { tool: move, operation: "relocate", args: { target: "t01-dest", reason: "r" } }, async () => { runs++; });
		await rejects(s.adapters.run(named, { tool: move, operation: "relocate", args: { reason: "r" } }, async () => { runs++; }), denied("invalid_target"));
		strictEqual(runs, 1);
	} },
	{ name: "T01 policy gate: the catalog names exactly the tools whose grants must not run, by key and by engine name", run: (m) => {
		const c = m.catalog;
		const reasons = Object.fromEntries(c.toolContract().flatMap((row) => { const r = c.policyExclusion(row); return r === null ? [] : [[row.name, r]]; }));
		deepStrictEqual(reasons, { thread_bind: "not_provided", thread_unbind: "not_provided", thread_rebind: "not_provided", thread_bindings: "not_provided",
			web_search_exa: "not_grantable", mcp: "not_grantable", js_kernel_guard: "role_only",
			zgw_work_report: "role_only", zgw_merge: "role_only", computer: "not_grantable", omo_browser_bridge: "not_grantable", omo_desktop_toolkit: "not_grantable" });
		// Todo 30 (bug 549): the engine browser and desktop tools have no enforcing adapter, so no grant of them reaches the engine, also
		// under another source's key with the same engine name. The other classes are not gated by adapterReady.
		for (const name of NOT_READY) strictEqual(c.policyExclusion(c.describeTool(c.registrationOf(harness(name))).key), "not_grantable", name);
		for (const name of NOT_READY) strictEqual(c.policyExclusion(c.registrationOf(foreign(name))), "not_grantable", name);
		for (const name of ["list_relocation_targets", "relocate_session", "thread_close", "thread_archive", "thread_list", "read", "zgw_aside"])
			strictEqual(c.policyExclusion(c.describeTool(c.registrationOf(name === "zgw_aside" ? gatewayTool(m, name) : harness(name))).key), null, name);
		strictEqual(c.policyExclusion(c.describeTool(c.registrationOf(foreign("runner", { type: "object", properties: { command: { type: "string" } } }))).key), null);
		// The engine matches the name, so another source's key with a blocked engine name is blocked too; an MCP key is never matched by name.
		deepStrictEqual(["thread_close", "js_kernel_guard", "thread_bind", "web_search_exa", "zgw_work_report"].map((name) => c.policyExclusion(c.registrationOf(foreign(name)))),
			[null, "role_only", "not_provided", "not_grantable", "role_only"]);
		deepStrictEqual([c.policyExclusion({ sourceKind: "mcp", ownerId: "x", originalName: "thread_close" }), c.policyExclusion(c.registrationOf(foreign("read"))),
			c.policyExclusion(c.registrationOf(foreign("mystery")))], [null, null, null]);
	} },
	{ name: "T01 policy gate: grants of tools that must not run never reach the engine policy, the granted operations or a recipient check", run: (m) => {
		const c = m.catalog, d = m.delivery;
		const grant = (info: Info, operations: readonly string[], extra: Partial<ToolGrant> = {}) => ({ ...grantOf(m, info, operations, extra), resources: [] as string[] });
		const delivered = [grant(harness("read"), ["read", "list"], { id: "g-read" }), grant(harness("list_relocation_targets"), ["relocate"]),
			grant(real("mcp_context7_query-docs"), ["query"]), grant(foreign("mystery"), ["invoke_exact"]), grant(real("thread_list"), ["control_owned"]),
			grant(real("thread_close"), ["control_owned"], { id: "g-close" }), grant(real("thread_archive"), ["control_owned"])];
		const held = [grant(real("js_kernel_guard"), ["execute"], { id: "g-kernel" }), grant(formerPlugin("thread_bind"), ["control_owned"]),
			grant(harness("web_search_exa", OBJECT, "<builtin:websearch>"), ["search"]), grant(gatewayTool(m, "zgw_work_report", OBJECT, "task-control.ts"), ["report"]),
			...NOT_READY.map((name) => grant(harness(name), ["observe", "act"], { id: `g-${name}` }))];
		const policy = d.enginePolicy(open, [...held, ...delivered], "managed");
		// An MCP grant reaches the engine once, as its server tool's dispatch identity (agent isolation todo 8, enginePolicy).
		deepStrictEqual(policy.grants.map((entry) => [entry.toolName, entry.owner ?? null, entry.operation ?? null]),
			[["read", null, null], ["list_relocation_targets", null, null], ["query-docs", "context7", JSON.stringify(["context7", "query-docs"])],
				["mystery", null, null], ["thread_list", null, null], ["thread_close", null, null], ["thread_archive", null, null]]);
		deepStrictEqual(Object.keys(d.grantedOperations(open, [...held, ...delivered])).sort(),
			["list_relocation_targets", "mystery", "query-docs", "read", "thread_archive", "thread_close", "thread_list"]);
		const names = d.grantedToolNames(open, [...held, ...delivered]);
		for (const name of ["js_kernel_guard", "thread_bind", "web_search_exa", "zgw_work_report", ...NOT_READY]) ok(!names.includes(name), name);
		const recipient = (g: (typeof held)[number]) => d.authorizeRecipientTool(open, [...held, ...delivered], { recipientAgentId: open.agentId, toolKey: g.toolKey, operation: g.operations[0]!,
			authorityEpoch: open.authorityEpoch }).decision;
		deepStrictEqual([recipient(held[0]!), recipient(held[1]!), recipient(held[4]!), recipient(delivered[0]!), recipient(delivered[5]!)], ["deny", "deny", "deny", "allow", "allow"]);
		// The gate does not widen anything else: a blocked agent still gets no grant, a stale epoch still drops the read grant.
		deepStrictEqual(d.enginePolicy({ ...open, accessState: "blocked" }, delivered, "managed").grants, []);
		deepStrictEqual(d.enginePolicy(open, [{ ...delivered[0]!, authorityEpoch: 6 }], "managed").grants, []);
	} },
	{ name: "T01 5.1.79 role: js_kernel_guard is prohibited for registered agents by role; no grant lets an agent call it", run: async (m) => {
		const c = m.catalog;
		const info = real("js_kernel_guard");
		const key = c.registrationOf(info);
		deepStrictEqual([key.sourceKind, key.ownerId, key.originalName, key.origin], ["builtin", "engine", "js_kernel_guard", "plugin/extensions/omo.js"]);
		const d = c.describeTool(key);
		deepStrictEqual([d.kind, d.effect, d.operations, d.restrictionAdapter, d.roleOnly, d.bootstrap, d.opaque], ["exec", "execution", ["execute"], "role_only", "work", false, false]);
		deepStrictEqual(c.toolContract().find((row) => row.name === "js_kernel_guard")!.route, "role_only");
		const g = grantOf(m, info, ["execute"]);
		for (const grant of [null, g])
			deepStrictEqual(c.authorizeTool({ descriptor: d, grant, access: open, operation: "execute", role: "agent" }), { decision: "deny", reason: "role_only" });
		deepStrictEqual(c.toolStatus(d, { active: true, grant: g, access: open, role: "agent" }),
			{ discovered: true, active: true, granted: false, adapterReady: true, runnable: false });
		const s = setup(m);
		let runs = 0;
		for (const grants of [[], [{ ...g, resources: [] }]])
			await rejects(s.adapters.run(s.ctx(grants), { tool: key, operation: "execute", args: {} }, async () => { runs++; }), denied("role_only"));
		strictEqual(runs, 0);
	} },
	{ name: "T01 held call: with the engine's source info the card key is the winning registration, not the catalog row of the name", run: (m) => {
		const c = m.catalog;
		const own = c.heldToolRequest({ name: "zgw_aside", parameters: c.ASIDE_PARAMETERS, sourceInfo: gatewayTool(m, "zgw_aside").sourceInfo }, { operation: "screenshot" });
		deepStrictEqual([own.toolKey, own.operation], [c.agentToolKey("zgw_aside")!.toolKey, "view"]);
		// An MCP call held with the engine's dispatch identity asks for the MCP tool, never the harness name.
		const docs = real("mcp_context7_query-docs");
		const mcp = c.heldToolRequest({ name: docs.name, parameters: docs.parameters, sourceInfo: docs.sourceInfo, identity: docs.identity as Info["identity"] }, { q: "bun" });
		deepStrictEqual([mcp.toolKey.sourceKind, mcp.toolKey.ownerId, mcp.toolKey.originalName, mcp.operation], ["mcp", "context7", "query-docs", "query"]);
		const noIdentity = c.heldToolRequest({ name: docs.name, parameters: docs.parameters, sourceInfo: docs.sourceInfo }, { q: "bun" });
		deepStrictEqual([noIdentity.toolKey.sourceKind, noIdentity.operation], ["builtin", "invoke_exact"]);
		const fake = c.heldToolRequest({ name: "zgw_aside", parameters: c.ASIDE_PARAMETERS, sourceInfo: foreign("zgw_aside").sourceInfo }, { operation: "screenshot" });
		deepStrictEqual([fake.toolKey.sourceKind, fake.toolKey.ownerId, fake.operation], ["extension", "cli:evil.ts", "invoke_exact"]);
		const read = c.heldToolRequest({ name: "read", parameters: {}, sourceInfo: foreign("read").sourceInfo }, {});
		deepStrictEqual([read.toolKey.sourceKind, read.operation], ["extension", "invoke_exact"]);
		const base = c.heldToolRequest({ name: "read", parameters: {}, sourceInfo: real("read").sourceInfo }, {});
		deepStrictEqual([base.toolKey.sourceKind, base.toolKey.ownerId, base.operation], ["builtin", "engine", "read"]);
		strictEqual(base.toolKey.registrationDigest, c.registrationDigest({ name: "read", sourceKind: "builtin", ownerId: "engine", originalName: "read", parameters: {}, origin: "builtin:read" }));
		// Without source info the legacy name lookup stays as before (callers move to source info with their own todo).
		const legacy = c.heldToolRequest({ name: "read", parameters: {}, sourceKind: "extension" }, {});
		deepStrictEqual([legacy.toolKey.sourceKind, legacy.toolKey.ownerId], ["builtin", "engine"]);
		strictEqual(c.heldToolRequest({ name: "zgw_aside", parameters: {} }, { operation: "list_tabs" }).operation, "list");
		strictEqual(c.heldToolRequest({ name: "zgw_aside", parameters: {} }, null).operation, "read");
		strictEqual(c.heldToolRequest({ name: "zgw_aside", parameters: {} }, { operation: ["screenshot"] }).operation, "read");
		strictEqual(c.heldToolRequest({ name: "brand_new", parameters: {}, sourceKind: "builtin" }, {}).toolKey.ownerId, "unknown");
		strictEqual(c.heldToolRequest({ name: "read", parameters: {} }, { operation: "list_tabs" }).operation, "read");
	} },
	{ name: "T01 metadata_only: the own registration runs; another key, actor, epoch or blocked access runs nothing", run: async (m) => {
		const s = setup(m);
		const c = m.catalog;
		let runs = 0;
		const go = (ctx: Adapters.AdapterContext, info: Info, operation: string) =>
			s.adapters.run(ctx, { tool: c.registrationOf(info), operation, args: { query: "x" } }, async () => { runs++; });
		for (const [info, operation] of [[real("request_user_input"), "ask"], [real("tool_search"), "search_metadata"]] as const) {
			const own = { ...grantOf(m, info, [operation]), resources: [] };
			await go(s.ctx([own]), info, operation);
			await rejects(go(s.ctx([own]), foreign(info.name), "invoke_exact"), denied("no_grant"));
			await rejects(go(s.ctx([{ ...own, agentId: "ag-2" }]), info, operation), denied("grant_agent_mismatch"));
			await rejects(go(s.ctx([{ ...own, authorityEpoch: 8 }]), info, operation), denied("authority_epoch_mismatch"));
			await rejects(go(s.ctx([{ ...own, incarnation: 4 }]), info, operation), denied("lifecycle_epoch_mismatch"));
			await rejects(go(s.ctx([{ ...own, state: "revoked" }]), info, operation), denied("grant_not_active"));
		}
		strictEqual(runs, 2);
		for (const [info, operation] of [[harness("ask_user_question"), "ask"], [gatewayTool(m, "zgw_tool_catalog"), "list_metadata"],
			[gatewayTool(m, "zgw_tool_request"), "request"], [gatewayTool(m, "zgw_tool_status"), "status_self"]] as const) {
			await go(s.ctx([]), info, operation);
			await rejects(go({ ...s.ctx([]), view: { ...s.view, accessState: "blocked" } }, info, operation), denied("agent_access_blocked"));
			await rejects(go(s.ctx([]), foreign(info.name), "invoke_exact"), denied("no_grant"));
		}
		strictEqual(runs, 6);
	} },
];

export async function load(_src: string, root: string): Promise<Modules> {
	return { adapters: await import(join(root, ADAPTERS)), catalog: await import(join(root, CATALOG)), delivery: await import(join(root, DELIVERY)) };
}
