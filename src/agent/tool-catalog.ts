import { createHash } from "node:crypto";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import type {
	AgentAccessView, AuthorizationOutcome, GrantReconcile, RegisteredToolMeta, RestrictionAdapter, ToolAvailability,
	ToolDescriptor, ToolEffect, ToolGrant, ToolKind, ToolSourceKind,
} from "./tool-permission-types.ts";

interface CatalogEntry {
	readonly exposedName: string;
	readonly sourceKind: ToolSourceKind;
	readonly ownerId: string;
	readonly originalName: string;
	readonly kind: ToolKind;
	readonly effect: ToolEffect;
	readonly operations: readonly string[];
	readonly restrictionAdapter: RestrictionAdapter;
	readonly availability: ToolAvailability;
	readonly bootstrap: boolean;
	readonly grantable: boolean;
	readonly roleOnly: "work" | null;
}

type Row = [names: readonly string[], kind: ToolKind, effect: ToolEffect, operations: readonly string[], adapter: RestrictionAdapter];

const ENGINE_ROWS: readonly Row[] = [
	[["read", "grep", "find", "glob", "ls"], "file_read", "read", ["read", "list"], "path_scope"],
	[["edit", "write", "apply_patch"], "file_write", "local_write", ["write"], "path_scope"],
	[["bash", "powershell", "eval", "monitor"], "exec", "execution", ["execute"], "restricted_exec"],
	[["bash_output", "bash_input", "bash_resize", "kill_bash"], "exec_control", "control", ["control_owned"], "owned_exec_handle"],
	[["web_search", "$web_search"], "web", "read", ["search"], "web_origin"],
	[["webfetch"], "web", "read", ["fetch"], "web_origin"],
	[["generate_image"], "media", "external_write", ["generate"], "media_io"],
	[["read_video", "look_at"], "media", "read", ["inspect"], "media_io"],
	[["show_html_page"], "display", "read", ["display"], "display_surface"],
	[["lsp_diagnostics", "lsp_goto_definition", "lsp_find_references", "lsp_symbols", "lsp_prepare_rename"], "lsp", "read", ["read"], "path_scope"],
	[["lsp_rename"], "lsp", "local_write", ["write"], "path_scope"],
	[["computer", "omo_browser_bridge", "omo_desktop_toolkit"], "browser", "control", ["observe", "act"], "browser_target"],
	[["task", "task_send", "task_cancel", "task_output", "workflow", "workpool", "team_create", "team_delete", "task_create", "task_get", "task_list", "task_update"],
		"subtask", "control", ["control_owned"], "owned_child"],
	[["thread_create", "thread_list", "thread_read", "thread_send", "thread_interrupt", "thread_handoff", "thread_rename", "thread_set_model",
		"thread_set_reasoning", "thread_bind", "thread_unbind", "thread_rebind", "thread_bindings", "thread_report", "thread_outbox", "thread_outbox_ack", "thread_answer"],
		"session", "control", ["control_owned"], "owned_session"],
	// New in OMO 5.1.79 (T094, T095; operator decision 2026-11-21, command_seq 64): grantable, limited to a thread the agent owns.
	[["thread_close", "thread_archive"], "session", "control", ["control_owned"], "owned_thread"],
	[["todo", "create_goal", "update_goal", "get_goal", "schedule_wakeup", "schedule_prompt"], "self_state", "control", ["self"], "self_state"],
	[["onboarding_session_history", "onboarding_understand"], "memory", "read", ["read_self"], "self_identity"],
	[["onboarding_memory_apply", "memory"], "memory", "local_write", ["write_self"], "self_identity"],
	[["list_relocation_targets", "relocate_session"], "relocation", "control", ["relocate"], "relocation_target"],
	[["request_user_input"], "communication", "control", ["ask"], "metadata_only"],
	[["tool_search"], "discovery", "read", ["search_metadata"], "metadata_only"],
	[["mcp_list_resources", "mcp_read_resource"], "mcp_resource", "read", ["read"], "mcp_resource"],
];

/**
 * Audited engine tools (T054-T057) the engine baseline OMO 5.1.79 no longer registers (operator decision 2026-11-21, command_seq 64:
 * "not provided by 5.1.79"). Their rows keep the audited class, but they are never grantable and have no adapter, so a
 * registration of the same identity is neither granted nor run.
 */
export const NOT_PROVIDED_TOOLS: readonly string[] = ["thread_bind", "thread_unbind", "thread_rebind", "thread_bindings"];

/**
 * Engine browser and desktop tools with no enforcing adapter for a registered agent (bug 549, operator decision D of todo 26,
 * 2026-12-04; todo 30). The engine allows a policy grant by name, so a grant would run them unrestricted: they are never grantable
 * until an adapter exists. zgw_aside, the gateway's browser tool, keeps its own adapter.
 */
export const NO_ADAPTER_TOOLS: readonly string[] = ["computer", "omo_browser_bridge", "omo_desktop_toolkit"];

const entry = (exposedName: string, sourceKind: ToolSourceKind, ownerId: string, originalName: string, kind: ToolKind, effect: ToolEffect,
	operations: readonly string[], restrictionAdapter: RestrictionAdapter, availability: ToolAvailability,
	extra: Partial<Pick<CatalogEntry, "bootstrap" | "grantable" | "roleOnly">> = {}): CatalogEntry =>
	({ exposedName, sourceKind, ownerId, originalName, kind, effect, operations, restrictionAdapter, availability, bootstrap: false, grantable: true, roleOnly: null, ...extra });

const mcpEntry = (exposedName: string, server: string, tool: string, kind: ToolKind, effect: ToolEffect, operations: readonly string[], adapter: RestrictionAdapter) =>
	entry(exposedName, "mcp", server, tool, kind, effect, operations, adapter, "mcp_dynamic");

const gateway = (name: string, kind: ToolKind, effect: ToolEffect, operations: readonly string[], adapter: RestrictionAdapter, availability: ToolAvailability,
	extra: Partial<Pick<CatalogEntry, "bootstrap" | "grantable" | "roleOnly">> = {}) =>
	entry(name, "gateway", "gateway", name, kind, effect, operations, adapter, availability, extra);

/** Every classified tool. Anything not found here by (sourceKind, ownerId, originalName) is opaque and default-deny. */
export const CATALOG: readonly CatalogEntry[] = [
	...ENGINE_ROWS.flatMap(([names, kind, effect, operations, adapter]) =>
		names.map((name) => NOT_PROVIDED_TOOLS.includes(name)
			? entry(name, "builtin", "engine", name, kind, effect, operations, adapter, "not_provided", { grantable: false })
			: entry(name, "builtin", "engine", name, kind, effect, operations, adapter, "registered", { grantable: !NO_ADAPTER_TOOLS.includes(name) }))),
	entry("ask_user_question", "builtin", "engine", "ask_user_question", "communication", "control", ["ask"], "metadata_only", "registered", { bootstrap: true }),
	entry("web_search_exa", "builtin", "engine", "web_search_exa", "web", "read", ["search"], "not_grantable", "internal_provider", { grantable: false }),
	entry("mcp", "builtin", "engine", "mcp", "mcp_proxy", "control", ["invoke"], "mcp_proxy", "registered", { grantable: false }),
	// New in OMO 5.1.79 (T096): the JS eval kernel's prelude carrier. Prohibited for registered agents by role: no grant lets an agent call it.
	entry("js_kernel_guard", "builtin", "engine", "js_kernel_guard", "exec", "execution", ["execute"], "role_only", "registered", { roleOnly: "work" }),
	mcpEntry("mcp_context7_query-docs", "context7", "query-docs", "mcp_docs", "read", ["query"], "web_origin"),
	mcpEntry("mcp_context7_resolve-library-id", "context7", "resolve-library-id", "mcp_docs", "read", ["query"], "web_origin"),
	mcpEntry("mcp_grep_app_searchGitHub", "grep_app", "searchGitHub", "mcp_docs", "read", ["query"], "web_origin"),
	// The bundled ast-grep server is `_ast_grep` (omo-ai registers it under that name; E1 dispatch operation ["_ast_grep", "scan"]).
	mcpEntry("mcp__ast_grep_scan", "_ast_grep", "scan", "mcp_ast", "read", ["read"], "path_scope"),
	mcpEntry("mcp__ast_grep_search", "_ast_grep", "search", "mcp_ast", "read", ["read"], "path_scope"),
	mcpEntry("mcp__ast_grep_rewrite", "_ast_grep", "rewrite", "mcp_ast", "local_write", ["write"], "path_scope"),
	gateway("zgw_work_report", "work_role", "control", ["report"], "role_only", "gateway_work", { roleOnly: "work" }),
	gateway("zgw_merge", "work_role", "control", ["merge"], "role_only", "gateway_work", { roleOnly: "work" }),
	gateway("zgw_agent_history_search", "agent_history", "read", ["search"], "own_history", "gateway_agent"),
	gateway("zgw_attachment_read", "attachment", "read", ["read"], "attachment_selection", "gateway_agent"),
	// 294 C7: the narrow Aside browser tool of a registered agent (host/omo-bridge/agent-control.ts registers it).
	gateway("zgw_aside", "browser", "control", ["read", "view", "list", "open_owned", "navigate", "click", "fill", "close"], "browser_target", "gateway_agent"),
	// The agent's own permission tools (host/omo-bridge/agent-tool-request.ts registers them in every agent session).
	gateway("zgw_tool_catalog", "bootstrap", "control", ["list_metadata"], "metadata_only", "gateway_agent", { bootstrap: true }),
	gateway("zgw_tool_request", "bootstrap", "control", ["request"], "metadata_only", "gateway_agent", { bootstrap: true }),
	gateway("zgw_tool_status", "bootstrap", "control", ["status_self"], "metadata_only", "gateway_agent", { bootstrap: true }),
];

/** Tools an extension registers only when its own condition holds (omo-ai registers x_search with xAI credentials). Not part of CATALOG. */
export const CONDITIONAL_TOOLS: readonly CatalogEntry[] = [
	entry("x_search", "builtin", "engine", "x_search", "web", "read", ["search"], "web_origin", "conditional"),
];

/**
 * Provider request transforms (audit coverage P01-P10): native variants a provider adds to the request outside the local
 * tool list. Each is bound to the logical tool whose grant it needs. None is enforced at the provider request yet.
 */
export const PROVIDER_CAPABILITIES: readonly { readonly id: string; readonly capability: string; readonly logicalTool: string;
	readonly availability: "provider_native"; readonly adapterReady: false }[] = ([
	["P01", "openai_native_web_search", "web_search"],
	["P02", "anthropic_native_web_search", "web_search"],
	["P03", "google_search_grounding", "web_search"],
	["P04", "openrouter_server_search", "web_search"],
	["P05", "moonshot_builtin_search", "$web_search"],
	["P06", "zai_server_search", "web_search"],
	["P07", "perplexity_intrinsic_retrieval", "web_search"],
	["P08", "native_image_generation", "generate_image"],
	["P09", "anthropic_bash_payload", "bash"],
	["P10", "native_tool_search", "tool_search"],
] as const).map(([id, capability, logicalTool]) => ({ id, capability, logicalTool, availability: "provider_native" as const, adapterReady: false as const }));

/** The permission tools every agent session has without a grant (their only effect is reading or asking for permissions). */
export const TOOL_REQUEST_TOOLS: readonly string[] = ["zgw_tool_catalog", "zgw_tool_request", "zgw_tool_status"];

/**
 * The tools an agent can hold a grant for: an agent asks for them (a held call or zgw_tool_request) and the owner can add
 * them from the agent editor. The web and Android dictionaries name each one (decisions.tool.name.<name>); `label` is the
 * English name the agent itself reads in zgw_tool_catalog.
 */
export const AGENT_TOOLS: readonly { readonly name: string; readonly label: string; readonly about: string }[] = [
	{ name: "zgw_aside", label: "Aside browser control", about: "List open tabs, open work tabs, read and capture pages, click, type and close work tabs in the Aside browser." },
	{ name: "web_search", label: "Web search", about: "Search the web." },
	{ name: "webfetch", label: "Web page fetch", about: "Fetch one web page by URL." },
	{ name: "read", label: "Read the knowledge folder", about: "Read and list files in this agent's knowledge folder." },
	{ name: "write", label: "Write files in the knowledge folder", about: "Write files under outputs/, notes/ and MEMORY.md." },
	{ name: "edit", label: "Edit files in the knowledge folder", about: "Edit files under outputs/, notes/ and MEMORY.md." },
	{ name: "zgw_agent_history_search", label: "Conversation history search", about: "Search this agent's own past conversation messages." },
];

/**
 * The tools the owner can add from the agent editor (POST /api/agents/:id/tool-permissions/grant): the agent tools plus thread_close and
 * thread_archive (operator decision 2026-12-04, "(나) 두 도구만 추가"). The engine runs those two only on a thread the agent created (todo
 * 16). js_kernel_guard (role only) and the browser tools without an enforcing adapter are not in it. The agent's own request list stays
 * AGENT_TOOLS.
 */
export const OWNER_GRANT_TOOLS: readonly { readonly name: string; readonly label: string; readonly about: string }[] = [
	...AGENT_TOOLS,
	{ name: "thread_close", label: "Close session", about: "Close a session thread this agent created. Its own session and other sessions are refused." },
	{ name: "thread_archive", label: "Archive session", about: "Archive a session thread this agent created. Its own session and other sessions are refused." },
];



const identity = (sourceKind: string, ownerId: string, originalName: string) => JSON.stringify([sourceKind, ownerId, originalName]);
const BY_IDENTITY = new Map([...CATALOG, ...CONDITIONAL_TOOLS].map((row) => [identity(row.sourceKind, row.ownerId, row.originalName), row]));

/**
 * Whether an enforcing adapter exists for a catalogued tool. Of the browser tools only zgw_aside has one (its C7 adapter in
 * host/omo-bridge/agent-control.ts). thread_close and thread_archive (owned_thread) and the relocation tools have theirs since todo 16
 * (the engine's thread and relocation fence, t16 patch). A role tool is enforced by its role; an internal provider and a tool the engine no
 * longer provides never run.
 */
const adapterReadyOf = (row: CatalogEntry) => row.restrictionAdapter === "browser_target" ? row.sourceKind === "gateway"
	: row.availability !== "not_provided" && row.restrictionAdapter !== "not_grantable";

/** The folder of the gateway's own engine extensions (host/omo-bridge/bridge.ts loads them from there with -e). */
export const GATEWAY_EXTENSION_DIR = resolve(import.meta.dir, "../../host/omo-bridge");

/** The source path of every tool the engine's MCP extension registers (mcp/index.js MCP_BUILTIN_EXTENSION_PATH, resource-loader.js `<builtin:${id}>`). */
export const MCP_EXTENSION_PATH = "<builtin:mcp>";

/**
 * A tool as the engine registry reports it (AgentSession.getAllTools): the definition that won the name and that
 * definition's source. Other getAllTools fields (label, exposure, lazy activation, annotations such as readOnlyHint)
 * never change the identity.
 */
export interface EngineToolInfo {
	readonly name: string;
	readonly parameters?: unknown;
	readonly sourceInfo?: { readonly path?: unknown; readonly source?: unknown; readonly scope?: unknown; readonly origin?: unknown; readonly baseDir?: unknown } | null;
	/**
	 * The engine's dispatch identity of the call: getDispatchIdentity(parameters, args) of permission-system/dispatch-metadata.js,
	 * which the engine also hands the authority as the call's `identity` (agent-session.js _agentToolSource). getAllTools does
	 * not carry it; the in-engine caller adds it. For an MCP server tool `operation` is JSON [server, tool] (mcp/invocation.js).
	 */
	readonly identity?: { readonly operation?: unknown } | null;
}

const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);

/** [server, tool] of an MCP dispatch operation (JSON [server, tool]); null for anything else, which stays unresolved. */
function mcpOperation(operation: unknown): readonly [string, string] | null {
	if (typeof operation !== "string") return null;
	let parsed: unknown;
	try {
		parsed = JSON.parse(operation);
	} catch (error) {
		if (error instanceof SyntaxError) return null;
		throw error;
	}
	if (!Array.isArray(parsed) || parsed.length !== 2) return null;
	const server = text(parsed[0]), tool = text(parsed[1]);
	return server !== null && tool !== null ? [server, tool] : null;
}

/**
 * The part of a source path that survives reinstalls: a synthetic path (`builtin:read`, `<builtin:terminal>`, `<sdk:x>`) as
 * is, a package file relative to its package root, and only the file name of a temporary file (its folder is a throwaway path).
 */
function stableEntry(path: string, baseDir: unknown, scope: unknown): string {
	if (!isAbsolute(path)) return path;
	const root = text(baseDir);
	if (scope !== "temporary" && root !== null && isAbsolute(root)) {
		const inside = relative(root, path);
		if (inside !== "" && !inside.startsWith("..") && !isAbsolute(inside)) return `${basename(root)}/${inside}`;
	}
	return basename(path);
}

/**
 * The permission identity of the registration that actually won a tool name (BC3). The harness (builtin source or system
 * scope) owns `builtin/engine` names with the exact harness entry as origin; the MCP extension's server tools are
 * `mcp/<server>/<tool>` only with the engine's dispatch identity; files of the gateway's own extension folder are `gateway`; every
 * other source is an `extension` owned by its source and stable entry, so it never borrows a catalogued identity by name.
 */
export function registrationOf(info: EngineToolInfo): RegisteredToolMeta {
	const source = info.sourceInfo ?? {};
	const path = text(source.path);
	const parameters = info.parameters ?? null;
	const meta = (sourceKind: ToolSourceKind, ownerId: string, originalName: string, origin?: string): RegisteredToolMeta =>
		({ name: info.name, sourceKind, ownerId, originalName, parameters, ...(origin === undefined ? {} : { origin }) });
	if (path !== null && isAbsolute(path) && dirname(resolve(path)) === GATEWAY_EXTENSION_DIR) return meta("gateway", "gateway", info.name);
	if (path !== null && (source.source === "builtin" || source.scope === "system")) {
		const mcp = path === MCP_EXTENSION_PATH ? mcpOperation(info.identity?.operation) : null;
		if (mcp !== null) return meta("mcp", mcp[0], mcp[1]);
		return meta("builtin", "engine", info.name, stableEntry(path, source.baseDir, source.scope));
	}
	const owner = `${text(source.source) ?? "unknown"}:${path === null ? "unknown" : stableEntry(path, source.baseDir, source.scope)}`;
	return meta("extension", owner, info.name);
}

/**
 * What a grant is exposed by, one rule for the gateway's push (tool-delivery.ts grantedToolNames) and agent-control's exposure
 * (exposureOf): an MCP server tool by its dispatch identity [server, tool] (mcp/invocation.js), because its registered name is the
 * engine's to choose (mcp/expose/naming.js sanitizing and collision suffixes, search-mode stubs), together with the granted registration
 * digest, because a grant holds only the registration it was given for (BC3); every other tool by its name.
 */
export function toolExposure(key: { readonly sourceKind: string; readonly ownerId: string; readonly originalName: string; readonly registrationDigest: string }): string {
	return key.sourceKind === "mcp" ? JSON.stringify([key.ownerId, key.originalName, key.registrationDigest]) : key.originalName;
}

/**
 * How the pushed exposures treat a registration (BC3): "granted" when one names exactly its key; "tool_changed" when an MCP grant names
 * the same server tool with another registration digest (the server re-registered it with another schema, or the grant names a
 * registration that never existed), so it stays unexposed until the owner grants the new registration; null when no grant names it.
 */
export function exposureOf(key: { readonly sourceKind: string; readonly ownerId: string; readonly originalName: string; readonly registrationDigest: string },
	pushed: ReadonlySet<string>): "granted" | "tool_changed" | null {
	if (pushed.has(toolExposure(key))) return "granted";
	if (key.sourceKind !== "mcp") return null;
	// The JSON text of [server, tool, ...] up to its third element: both names are complete JSON strings, so no other tool shares it.
	const tool = `${JSON.stringify([key.ownerId, key.originalName]).slice(0, -1)},`;
	return [...pushed].some((exposure) => exposure.startsWith(tool)) ? "tool_changed" : null;
}

function canonical(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(canonical);
	if (value && typeof value === "object")
		return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical((value as Record<string, unknown>)[key])]));
	return value;
}

/**
 * sha256 over source, owner, original name, parameter schema and, when set, the stable execution origin. The exposed name is
 * display only and excluded. A registration without an origin digests exactly as before origins existed.
 */
export function registrationDigest(meta: RegisteredToolMeta): string {
	const body = JSON.stringify(canonical({ sourceKind: meta.sourceKind, ownerId: meta.ownerId, originalName: meta.originalName, parameters: meta.parameters ?? null,
		...(meta.origin === undefined ? {} : { origin: meta.origin }) }));
	return createHash("sha256").update(body).digest("hex");
}

/** Top-level arguments that hand a tool a process, command line or code to run (C1: such a tool is execution, not opaque). */
const EXECUTION_ARGUMENTS = ["command", "cmd", "code", "script", "shell", "program", "executable"];
const takesExecution = (parameters: unknown) => {
	const properties = (parameters as { properties?: unknown } | null)?.properties;
	return properties !== null && typeof properties === "object" && EXECUTION_ARGUMENTS.some((name) => Object.hasOwn(properties, name));
};

/** A registration the catalog does not know: execution when it takes a command or code, otherwise opaque (exact arguments only). */
function unclassifiedDescriptor(meta: RegisteredToolMeta, key: ToolDescriptor["key"]): ToolDescriptor {
	const base = { key, exposedName: meta.name, kind: "unclassified" as const, availability: "unknown" as const, registrationDigest: key.registrationDigest,
		bootstrap: false, grantable: true, roleOnly: null };
	// No adapter can restrict a foreign executor, so it stays closed until one exists (C6); a grant alone never runs it.
	if (takesExecution(meta.parameters)) return { ...base, effect: "execution", operations: ["execute"], scopeSchema: "restricted_exec", restrictionAdapter: "restricted_exec",
		opaque: false, adapterReady: false };
	return { ...base, effect: "external_write", operations: ["invoke_exact"], scopeSchema: "exact_args", restrictionAdapter: "exact_args", opaque: true, adapterReady: true };
}

export function describeTool(meta: RegisteredToolMeta): ToolDescriptor {
	const digest = registrationDigest(meta);
	const key = { sourceKind: meta.sourceKind, ownerId: meta.ownerId, originalName: meta.originalName, registrationDigest: digest };
	const known = BY_IDENTITY.get(identity(meta.sourceKind, meta.ownerId, meta.originalName));
	if (!known) return unclassifiedDescriptor(meta, key);
	return { key, exposedName: meta.name, kind: known.kind, effect: known.effect, operations: known.operations, scopeSchema: known.restrictionAdapter,
		availability: known.availability, restrictionAdapter: known.restrictionAdapter, registrationDigest: digest, opaque: false,
		bootstrap: known.bootstrap, grantable: known.grantable, roleOnly: known.roleOnly, adapterReady: adapterReadyOf(known) };
}

/** Why a stored grant never reaches a registered agent's engine policy. */
export type PolicyExclusion = "not_provided" | "not_grantable" | "role_only";
const BY_ENGINE_NAME = new Map(CATALOG.filter((row) => row.sourceKind !== "mcp").map((row) => [row.exposedName, row]));

/**
 * The gate the engine honours: its policy authority allows a call when the tool name matches a granted name
 * (permission-system/dispatch.js checkStart), and AgentToolAdapters has no production caller. So a grant must not reach
 * the policy (src/agent/tool-delivery.ts enginePolicy) when its tool must not run for a registered agent: a tool the engine no
 * longer provides, a tool that is never grantable, and a role tool (enginePolicy is only for the agent role). thread_close and
 * thread_archive reach the policy since todo 16: the engine runs them only on a thread the agent owns. The row is found by the key's
 * identity, else (any non-MCP source) by the engine name the policy would carry, because the engine matches the name.
 *
 * This is an explicit rule, not adapterReady. computer, omo_browser_bridge and omo_desktop_toolkit have no enforcing adapter and are
 * never grantable (NO_ADAPTER_TOOLS, todo 30), so they are excluded here as not_grantable: no card is made for them and a stored grant
 * never reaches the engine. An unclassified execution tool also has adapterReady false; a key the catalog does not know keeps today's
 * delivery (an opaque exact-args grant).
 */
export function policyExclusion(toolKey: { readonly sourceKind: string; readonly ownerId: string; readonly originalName: string }): PolicyExclusion | null {
	const row = BY_IDENTITY.get(identity(toolKey.sourceKind, toolKey.ownerId, toolKey.originalName))
		?? (toolKey.sourceKind === "mcp" ? undefined : BY_ENGINE_NAME.get(toolKey.originalName));
	if (row === undefined) return null;
	if (row.availability === "not_provided") return "not_provided";
	if (!row.grantable) return "not_grantable";
	if (row.roleOnly !== null) return "role_only";
	return null;
}

/** How a catalogued tool runs: through its adapter, as an MCP proxy of an inner tool, by its role only, or never (internal provider). */
export type ToolRoute = "adapter" | "proxy" | "role_only" | "not_grantable";
const routeOf = (row: CatalogEntry): ToolRoute => row.restrictionAdapter === "mcp_proxy" ? "proxy" : !row.grantable ? "not_grantable"
	: row.roleOnly !== null ? "role_only" : "adapter";

/** The contract of every catalogued tool: identity, class, adapter, availability, exactly one route and whether its adapter exists. */
export function toolContract() {
	return CATALOG.map((row) => ({
		name: row.exposedName, sourceKind: row.sourceKind, ownerId: row.ownerId, originalName: row.originalName, kind: row.kind, effect: row.effect,
		operations: row.operations, restrictionAdapter: row.restrictionAdapter, availability: row.availability, route: routeOf(row),
		adapterReady: adapterReadyOf(row), bootstrap: row.bootstrap, requestable: AGENT_TOOLS.some((tool) => tool.name === row.exposedName),
		ownerGrantable: OWNER_GRANT_TOOLS.some((tool) => tool.name === row.exposedName),
	}));
}

export interface ToolStatus {
	readonly discovered: boolean;
	readonly active: boolean;
	readonly granted: boolean;
	readonly adapterReady: boolean;
	readonly runnable: boolean;
}

/**
 * The separate states of one tool for one agent: found in the registry, active in the session, authorized by a grant (or
 * bootstrap or role), and backed by an adapter. Discovery or activation (tool_search, lazy activation) never grants.
 */
export function toolStatus(descriptor: ToolDescriptor | null, input: { readonly active: boolean; readonly grant: ToolGrant | null;
	readonly access: AgentAccessView; readonly role: "agent" | "work" }): ToolStatus {
	if (descriptor === null) return { discovered: false, active: false, granted: false, adapterReady: false, runnable: false };
	const outcome = authorizeTool({ descriptor, grant: input.grant, access: input.access, operation: descriptor.operations[0]!, role: input.role });
	const granted = outcome.decision === "allow" || (outcome.decision === "deny" && outcome.reason === "adapter_not_ready");
	return { discovered: true, active: input.active, granted, adapterReady: descriptor.adapterReady, runnable: input.active && granted && descriptor.adapterReady };
}

const sameTool = (grant: ToolGrant, descriptor: ToolDescriptor) =>
	grant.toolKey.sourceKind === descriptor.key.sourceKind && grant.toolKey.ownerId === descriptor.key.ownerId
	&& grant.toolKey.originalName === descriptor.key.originalName;

/** A grant stays active only for the same registration; a changed schema or source suspends it as tool_changed. */
export function reconcileGrant(grant: ToolGrant, descriptor: ToolDescriptor): GrantReconcile {
	if (!sameTool(grant, descriptor)) return { state: "unrelated" };
	if (grant.toolKey.registrationDigest !== descriptor.registrationDigest) return { state: "suspended", reason: "tool_changed" };
	return { state: "active" };
}

/**
 * The catalog operations of a tool by its key: a permission is per tool, so every grant of a catalogued tool holds all of
 * them (owner decision 2026-11-13). Null for a tool the catalog does not know (an opaque tool keeps its asked operation).
 */
export function toolOperations(toolKey: { readonly sourceKind: string; readonly ownerId: string; readonly originalName: string }): readonly string[] | null {
	return BY_IDENTITY.get(identity(toolKey.sourceKind, toolKey.ownerId, toolKey.originalName))?.operations ?? null;
}

/** zgw_aside input operation -> catalog operation (C7). */
export const ASIDE_OPERATIONS: Readonly<Record<string, string>> = {
	list_tabs: "list", read: "read", screenshot: "view", open_owned: "open_owned", navigate_owned: "navigate", click: "click", fill: "fill", close_owned: "close",
};

/** C7 input of zgw_aside: a closed union checked again by parseAsideRequest. No code, selector, account or host option. */
export const ASIDE_PARAMETERS = {
	type: "object", additionalProperties: false, required: ["operation"],
	properties: {
		operation: { type: "string", enum: Object.keys(ASIDE_OPERATIONS) },
		targetHandle: { type: "string", minLength: 1, maxLength: 2048 },
		url: { type: "string", minLength: 1, maxLength: 2048 },
		snapshotRevision: { type: "string", minLength: 1, maxLength: 2048 },
		ref: { type: "string", minLength: 1, maxLength: 2048 },
		text: { type: "string", minLength: 1, maxLength: 4000 },
	},
} as const;

/**
 * The permission key and catalog operations of an agent tool, as the gateway knows it without an engine schema. zgw_aside
 * has its exact registration (its schema is ASIDE_PARAMETERS); an engine tool gets the legacy key, which the engine policy
 * matches by name like a migrated grant. Null for a tool that is not in `tools` (the agent tools unless the owner list is given).
 */
export function agentToolKey(name: string, tools: readonly { readonly name: string }[] = AGENT_TOOLS):
	{ readonly toolKey: ToolDescriptor["key"]; readonly operations: readonly string[] } | null {
	if (!tools.some((tool) => tool.name === name)) return null;
	const row = CATALOG.find((entry) => entry.exposedName === name && entry.sourceKind !== "mcp")!;
	const digest = name === "zgw_aside"
		? registrationDigest({ name, sourceKind: row.sourceKind, ownerId: row.ownerId, originalName: name, parameters: ASIDE_PARAMETERS })
		: "legacy:unbound";
	return { toolKey: { sourceKind: row.sourceKind, ownerId: row.ownerId, originalName: name, registrationDigest: digest }, operations: row.operations };
}

/**
 * The request identity of a call the engine held: the catalog source and owner by exposed name (an unlisted tool stays
 * opaque under its own source) and the catalog operation the call needs. MCP names are never resolved by exposed name.
 */
export function heldToolRequest(tool: { readonly name: string; readonly parameters: unknown; readonly sourceKind?: ToolSourceKind; readonly sourceInfo?: EngineToolInfo["sourceInfo"];
	readonly identity?: EngineToolInfo["identity"] }, args: unknown): { readonly toolKey: ToolDescriptor["key"]; readonly operation: string } {
	// With the engine's source info the key is the winning registration's (BC3); without it, the catalog row of the name (legacy).
	const known = CATALOG.find((row) => row.exposedName === tool.name && row.sourceKind !== "mcp");
	const descriptor = describeTool(tool.sourceInfo !== undefined ? registrationOf({ name: tool.name, parameters: tool.parameters, sourceInfo: tool.sourceInfo, identity: tool.identity })
		: { name: tool.name, sourceKind: known?.sourceKind ?? tool.sourceKind ?? "extension", ownerId: known?.ownerId ?? "unknown", originalName: tool.name, parameters: tool.parameters });
	const asked = tool.name === "zgw_aside" && args !== null && typeof args === "object" ? (args as { operation?: unknown }).operation : undefined;
	const mapped = typeof asked === "string" && Object.hasOwn(ASIDE_OPERATIONS, asked) ? ASIDE_OPERATIONS[asked]! : null;
	const operation = mapped !== null && descriptor.operations.includes(mapped) ? mapped : descriptor.operations[0]!;
	return { toolKey: descriptor.key, operation };
}

export interface AuthorizeInput {
	readonly descriptor: ToolDescriptor;
	readonly grant: ToolGrant | null;
	readonly access: AgentAccessView;
	readonly operation: string;
	readonly role: "agent" | "work";
}

export function authorizeTool(input: AuthorizeInput): AuthorizationOutcome {
	const { descriptor, grant, access, operation } = input;
	if (access.accessState !== "open") return { decision: "deny", reason: "agent_access_blocked" };
	if (!descriptor.grantable) return { decision: "deny", reason: "not_grantable" };
	// A role tool is authorized by the role alone: its role runs it without a grant, and no grant lets another role in.
	if (descriptor.roleOnly !== null && descriptor.roleOnly !== input.role) return { decision: "deny", reason: "role_only" };
	if (!descriptor.operations.includes(operation)) return { decision: "deny", reason: "unknown_operation" };
	if (descriptor.bootstrap || descriptor.roleOnly !== null) return { decision: "allow" };
	if (grant === null) return { decision: "deny", reason: "no_grant" };
	if (grant.agentId !== access.agentId) return { decision: "deny", reason: "grant_agent_mismatch" };
	if (grant.incarnation !== access.lifecycleEpoch) return { decision: "deny", reason: "lifecycle_epoch_mismatch" };
	if (grant.authorityEpoch !== access.authorityEpoch) return { decision: "deny", reason: "authority_epoch_mismatch" };
	if (grant.state !== "active") return { decision: "deny", reason: "grant_not_active" };
	const reconcile = reconcileGrant(grant, descriptor);
	if (reconcile.state === "unrelated") return { decision: "deny", reason: "grant_tool_mismatch" };
	if (reconcile.state === "suspended") return { decision: "hold", reason: "tool_changed" };
	if (!grant.operations.includes(operation)) return { decision: "deny", reason: "operation_not_granted" };
	return readyOutcome(descriptor);
}

/** A granted call still needs an enforcing adapter for its class; without one it is refused, never run unrestricted. */
function readyOutcome(descriptor: ToolDescriptor): AuthorizationOutcome {
	if (!descriptor.adapterReady) return { decision: "deny", reason: "adapter_not_ready" };
	return { decision: "allow" };
}

export interface CallInput extends Omit<AuthorizeInput, "descriptor"> {
	readonly tool: RegisteredToolMeta;
	/** Resolved inner tool of a proxy/nested call; null when it could not be resolved. */
	readonly target: RegisteredToolMeta | null;
}

/** A proxy exposure never grants anything itself: the inner tool is checked as if called directly. */
export function authorizeCall(input: CallInput): AuthorizationOutcome {
	const outer = describeTool(input.tool);
	if (outer.restrictionAdapter !== "mcp_proxy") return authorizeTool({ ...input, descriptor: outer });
	if (input.target === null) return { decision: "deny", reason: "proxy_target_unresolved" };
	return authorizeTool({ ...input, descriptor: describeTool(input.target) });
}
