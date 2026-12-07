import { afterAll, expect, test } from "bun:test";
import * as adapters from "../../host/omo-bridge/agent-tool-adapters.ts";
import * as catalog from "../../src/agent/tool-catalog.ts";
import * as delivery from "../../src/agent/tool-delivery.ts";
import { GUARDS as T01_GUARDS, gatewayTool, harness, inRegistry, mcpTool, real } from "./agent-isolation-t01.guards.ts";
import { GUARDS } from "./agent-tool-catalog.guards.ts";
import { disposeSetups } from "./agent-tool-adapters.guards.ts";

afterAll(disposeSetups);

for (const guard of GUARDS) test(`agent tool catalog guard: ${guard.name}`, () => guard.run(catalog));
for (const guard of T01_GUARDS) test(`agent isolation guard: ${guard.name}`, () => guard.run({ adapters, catalog, delivery }));

const CATALOG_83 = [
	"read", "grep", "find", "glob", "ls", "edit", "write", "apply_patch", "bash", "powershell", "eval",
	"bash_output", "bash_input", "bash_resize", "kill_bash", "monitor", "web_search", "$web_search", "webfetch",
	"generate_image", "read_video", "look_at", "show_html_page",
	"lsp_diagnostics", "lsp_goto_definition", "lsp_find_references", "lsp_symbols", "lsp_prepare_rename", "lsp_rename",
	"mcp_context7_query-docs", "mcp_context7_resolve-library-id", "mcp_grep_app_searchGitHub",
	"mcp__ast_grep_rewrite", "mcp__ast_grep_scan", "mcp__ast_grep_search",
	"computer", "omo_browser_bridge", "omo_desktop_toolkit",
	"task", "task_send", "task_cancel", "task_output", "workflow", "workpool", "team_create", "team_delete",
	"task_create", "task_get", "task_list", "task_update",
	"thread_create", "thread_list", "thread_read", "thread_send", "thread_interrupt", "thread_handoff", "thread_rename",
	"thread_set_model", "thread_set_reasoning", "thread_bind", "thread_unbind", "thread_rebind", "thread_bindings",
	"thread_report", "thread_outbox", "thread_outbox_ack", "thread_answer",
	"todo", "create_goal", "update_goal", "get_goal", "schedule_wakeup", "schedule_prompt",
	"onboarding_session_history", "onboarding_understand", "onboarding_memory_apply", "memory",
	"list_relocation_targets", "relocate_session", "request_user_input", "ask_user_question", "tool_search", "zgw_work_report",
];

test("the catalog classifies all 83 catalog.md names, agent history and the four baseline extras", () => {
	expect(new Set(CATALOG_83).size).toBe(83);
	const names = catalog.CATALOG.map((entry) => entry.exposedName);
	for (const name of [...CATALOG_83, "zgw_agent_history_search", "mcp_list_resources", "mcp_read_resource", "web_search_exa", "zgw_attachment_read"])
		expect(names).toContain(name);
	for (const entry of catalog.CATALOG) {
		expect(entry.operations.length).toBeGreaterThan(0);
		expect(["read", "local_write", "external_write", "execution", "control"]).toContain(entry.effect);
	}
});

test("process and code execution tools are classified as execution, never opaque", () => {
	for (const name of ["bash", "powershell", "eval", "monitor"]) {
		const d = catalog.describeTool({ name, sourceKind: "builtin", ownerId: "engine", originalName: name, parameters: {} });
		expect(d.effect).toBe("execution");
		expect(d.opaque).toBe(false);
	}
});

test("agent history search is classified but default-deny and not a bootstrap tool", () => {
	const d = catalog.describeTool({ name: "zgw_agent_history_search", sourceKind: "gateway", ownerId: "gateway", originalName: "zgw_agent_history_search", parameters: {} });
	expect(d.kind).toBe("agent_history");
	expect(d.bootstrap).toBe(false);
	expect(catalog.authorizeTool({ descriptor: d, grant: null, access: { agentId: "a", lifecycleEpoch: 1, accessState: "open", authorityEpoch: 1, policyRevision: 1 }, operation: "search", role: "agent" }))
		.toEqual({ decision: "deny", reason: "no_grant" });
});

test("only the control plane is bootstrap: read, write, todo and history are not", () => {
	const bootstrap = catalog.CATALOG.filter((entry) => entry.bootstrap).map((entry) => entry.exposedName).sort();
	expect(bootstrap).toEqual(["ask_user_question", "zgw_tool_catalog", "zgw_tool_request", "zgw_tool_status"]);
});

test("an unknown tool is opaque, exact-invoke only and denied", () => {
	const d = catalog.describeTool({ name: "brand_new", sourceKind: "extension", ownerId: "x", originalName: "brand_new", parameters: {} });
	expect(d.opaque).toBe(true);
	expect(d.kind).toBe("unclassified");
	expect(d.operations).toEqual(["invoke_exact"]);
	expect(d.effect).toBe("external_write");
});

test("the registration digest ignores the exposed display name and key order but not the server", () => {
	const base = { sourceKind: "mcp" as const, ownerId: "context7", originalName: "query-docs", parameters: { a: 1, b: { c: 2 } } };
	const one = catalog.describeTool({ ...base, name: "mcp_context7_query-docs" });
	const two = catalog.describeTool({ ...base, name: "renamed", parameters: { b: { c: 2 }, a: 1 } });
	const other = catalog.describeTool({ ...base, name: "mcp_context7_query-docs", ownerId: "context8" });
	expect(two.registrationDigest).toBe(one.registrationDigest);
	expect(other.registrationDigest).not.toBe(one.registrationDigest);
	expect(one.key.registrationDigest).toBe(one.registrationDigest);
});

test("a grant for an older schema stays held after restart until reconfirmed, across every operation", () => {
	const meta = (p: unknown) => ({ name: "write", sourceKind: "builtin" as const, ownerId: "engine", originalName: "write", parameters: p });
	const old = catalog.describeTool(meta({ v: 1 }));
	const grant = { id: "g", agentId: "a", incarnation: 1, authorityEpoch: 1, toolKey: old.key, operations: ["write"], state: "active" as const, revision: 1 };
	const now = catalog.describeTool(meta({ v: 2 }));
	const access = { agentId: "a", lifecycleEpoch: 1, accessState: "open" as const, authorityEpoch: 1, policyRevision: 1 };
	expect(catalog.authorizeTool({ descriptor: now, grant, access, operation: "write", role: "agent" })).toEqual({ decision: "hold", reason: "tool_changed" });
	expect(catalog.authorizeTool({ descriptor: catalog.describeTool(meta({ v: 1 })), grant, access, operation: "write", role: "agent" })).toEqual({ decision: "allow" });
});

// tool-inventory.md T001-T093 of the audit (dev cec84975): name, owner, kind, restriction adapter and operations.
const AUDITED_93: readonly [string, string, string, string, readonly string[]][] = [
	["read", "builtin/engine", "file_read", "path_scope", ["read", "list"]],
	["grep", "builtin/engine", "file_read", "path_scope", ["read", "list"]],
	["find", "builtin/engine", "file_read", "path_scope", ["read", "list"]],
	["glob", "builtin/engine", "file_read", "path_scope", ["read", "list"]],
	["ls", "builtin/engine", "file_read", "path_scope", ["read", "list"]],
	["edit", "builtin/engine", "file_write", "path_scope", ["write"]],
	["write", "builtin/engine", "file_write", "path_scope", ["write"]],
	["apply_patch", "builtin/engine", "file_write", "path_scope", ["write"]],
	["bash", "builtin/engine", "exec", "restricted_exec", ["execute"]],
	["powershell", "builtin/engine", "exec", "restricted_exec", ["execute"]],
	["eval", "builtin/engine", "exec", "restricted_exec", ["execute"]],
	["monitor", "builtin/engine", "exec", "restricted_exec", ["execute"]],
	["bash_output", "builtin/engine", "exec_control", "owned_exec_handle", ["control_owned"]],
	["bash_input", "builtin/engine", "exec_control", "owned_exec_handle", ["control_owned"]],
	["bash_resize", "builtin/engine", "exec_control", "owned_exec_handle", ["control_owned"]],
	["kill_bash", "builtin/engine", "exec_control", "owned_exec_handle", ["control_owned"]],
	["web_search", "builtin/engine", "web", "web_origin", ["search"]],
	["$web_search", "builtin/engine", "web", "web_origin", ["search"]],
	["webfetch", "builtin/engine", "web", "web_origin", ["fetch"]],
	["generate_image", "builtin/engine", "media", "media_io", ["generate"]],
	["read_video", "builtin/engine", "media", "media_io", ["inspect"]],
	["look_at", "builtin/engine", "media", "media_io", ["inspect"]],
	["show_html_page", "builtin/engine", "display", "display_surface", ["display"]],
	["lsp_diagnostics", "builtin/engine", "lsp", "path_scope", ["read"]],
	["lsp_goto_definition", "builtin/engine", "lsp", "path_scope", ["read"]],
	["lsp_find_references", "builtin/engine", "lsp", "path_scope", ["read"]],
	["lsp_symbols", "builtin/engine", "lsp", "path_scope", ["read"]],
	["lsp_prepare_rename", "builtin/engine", "lsp", "path_scope", ["read"]],
	["lsp_rename", "builtin/engine", "lsp", "path_scope", ["write"]],
	["computer", "builtin/engine", "browser", "browser_target", ["observe", "act"]],
	["omo_browser_bridge", "builtin/engine", "browser", "browser_target", ["observe", "act"]],
	["omo_desktop_toolkit", "builtin/engine", "browser", "browser_target", ["observe", "act"]],
	["task", "builtin/engine", "subtask", "owned_child", ["control_owned"]],
	["task_send", "builtin/engine", "subtask", "owned_child", ["control_owned"]],
	["task_cancel", "builtin/engine", "subtask", "owned_child", ["control_owned"]],
	["task_output", "builtin/engine", "subtask", "owned_child", ["control_owned"]],
	["workflow", "builtin/engine", "subtask", "owned_child", ["control_owned"]],
	["workpool", "builtin/engine", "subtask", "owned_child", ["control_owned"]],
	["team_create", "builtin/engine", "subtask", "owned_child", ["control_owned"]],
	["team_delete", "builtin/engine", "subtask", "owned_child", ["control_owned"]],
	["task_create", "builtin/engine", "subtask", "owned_child", ["control_owned"]],
	["task_get", "builtin/engine", "subtask", "owned_child", ["control_owned"]],
	["task_list", "builtin/engine", "subtask", "owned_child", ["control_owned"]],
	["task_update", "builtin/engine", "subtask", "owned_child", ["control_owned"]],
	["thread_create", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_list", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_read", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_send", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_interrupt", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_handoff", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_rename", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_set_model", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_set_reasoning", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_bind", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_unbind", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_rebind", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_bindings", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_report", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_outbox", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_outbox_ack", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["thread_answer", "builtin/engine", "session", "owned_session", ["control_owned"]],
	["todo", "builtin/engine", "self_state", "self_state", ["self"]],
	["create_goal", "builtin/engine", "self_state", "self_state", ["self"]],
	["update_goal", "builtin/engine", "self_state", "self_state", ["self"]],
	["get_goal", "builtin/engine", "self_state", "self_state", ["self"]],
	["schedule_wakeup", "builtin/engine", "self_state", "self_state", ["self"]],
	["schedule_prompt", "builtin/engine", "self_state", "self_state", ["self"]],
	["onboarding_session_history", "builtin/engine", "memory", "self_identity", ["read_self"]],
	["onboarding_understand", "builtin/engine", "memory", "self_identity", ["read_self"]],
	["onboarding_memory_apply", "builtin/engine", "memory", "self_identity", ["write_self"]],
	["memory", "builtin/engine", "memory", "self_identity", ["write_self"]],
	["list_relocation_targets", "builtin/engine", "relocation", "relocation_target", ["relocate"]],
	["relocate_session", "builtin/engine", "relocation", "relocation_target", ["relocate"]],
	["request_user_input", "builtin/engine", "communication", "metadata_only", ["ask"]],
	["tool_search", "builtin/engine", "discovery", "metadata_only", ["search_metadata"]],
	["mcp_list_resources", "builtin/engine", "mcp_resource", "mcp_resource", ["read"]],
	["mcp_read_resource", "builtin/engine", "mcp_resource", "mcp_resource", ["read"]],
	["ask_user_question", "builtin/engine", "communication", "metadata_only", ["ask"]],
	["web_search_exa", "builtin/engine", "web", "not_grantable", ["search"]],
	["mcp", "builtin/engine", "mcp_proxy", "mcp_proxy", ["invoke"]],
	["mcp_context7_query-docs", "mcp/context7", "mcp_docs", "web_origin", ["query"]],
	["mcp_context7_resolve-library-id", "mcp/context7", "mcp_docs", "web_origin", ["query"]],
	["mcp_grep_app_searchGitHub", "mcp/grep_app", "mcp_docs", "web_origin", ["query"]],
	["mcp__ast_grep_scan", "mcp/_ast_grep", "mcp_ast", "path_scope", ["read"]],
	["mcp__ast_grep_search", "mcp/_ast_grep", "mcp_ast", "path_scope", ["read"]],
	["mcp__ast_grep_rewrite", "mcp/_ast_grep", "mcp_ast", "path_scope", ["write"]],
	["zgw_work_report", "gateway/gateway", "work_role", "role_only", ["report"]],
	["zgw_agent_history_search", "gateway/gateway", "agent_history", "own_history", ["search"]],
	["zgw_attachment_read", "gateway/gateway", "attachment", "attachment_selection", ["read"]],
	["zgw_aside", "gateway/gateway", "browser", "browser_target", ["read", "view", "list", "open_owned", "navigate", "click", "fill", "close"]],
	["zgw_tool_catalog", "gateway/gateway", "bootstrap", "metadata_only", ["list_metadata"]],
	["zgw_tool_request", "gateway/gateway", "bootstrap", "metadata_only", ["request"]],
	["zgw_tool_status", "gateway/gateway", "bootstrap", "metadata_only", ["status_self"]],
];

/**
 * The registration each audited tool has: the real E2 registration (agent-isolation-t01.registry.json, checked against a live
 * engine by test/contract/agent-tool-registry.contract.test.ts) for the 78 names E2 registers; for the 11 the engine registry never
 * lists, the shape their registrar gives them (gateway bridge files with -e; the MCP extension's resource and proxy tools; the
 * websearch extension's internal Exa provider name); for the 4 that 5.1.79 no longer registers, the omo-ai plugin registration
 * they had on E1.
 */
const registered = (name: string, owner: string) => {
	if (inRegistry(name)) return real(name);
	if (NOT_PROVIDED_5179.includes(name)) return harness(name, { type: "object" }, real("task").sourceInfo!.path as string, real("task").sourceInfo!.baseDir as string);
	if (owner === "gateway/gateway") return gatewayTool({ adapters, catalog, delivery }, name, { type: "object" }, name === "zgw_work_report" ? "task-control.ts" : "agent-control.ts");
	if (owner.startsWith("mcp/")) {
		const row = catalog.CATALOG.find((entry) => entry.exposedName === name)!;
		return mcpTool(row.ownerId, row.originalName);
	}
	return harness(name, { type: "object" }, name === "web_search_exa" ? "<builtin:websearch>" : "<builtin:mcp>");
};

/** The audited names the engine registry does not list in an isolated session, on E1 and E2 alike (the gateway, MCP and websearch registrars). */
const NOT_IN_ENGINE_REGISTRY = ["mcp_list_resources", "mcp_read_resource", "web_search_exa", "mcp", "zgw_work_report", "zgw_agent_history_search", "zgw_attachment_read",
	"zgw_aside", "zgw_tool_catalog", "zgw_tool_request", "zgw_tool_status"];
/** T054-T057: audited, registered by E1, not provided by 5.1.79 (operator decision 2026-11-21, command_seq 64). */
const NOT_PROVIDED_5179 = ["thread_bind", "thread_unbind", "thread_rebind", "thread_bindings"];

test("T01-H: all 93 audited declarations registered from their real origins match the audit's name, owner, class, adapter and operations", () => {
	expect(AUDITED_93.length).toBe(93);
	expect(AUDITED_93.filter(([name]) => !inRegistry(name)).map(([name]) => name)).toEqual([...NOT_PROVIDED_5179, ...NOT_IN_ENGINE_REGISTRY]);
	expect(catalog.NOT_PROVIDED_TOOLS).toEqual(NOT_PROVIDED_5179);
	const seen = new Set<string>();
	for (const [name, owner, kind, adapter, operations] of AUDITED_93) {
		const info = registered(name, owner);
		const d = catalog.describeTool(catalog.registrationOf(info));
		expect({ name, owner: `${d.key.sourceKind}/${d.key.ownerId}`, kind: d.kind as string, adapter: d.restrictionAdapter as string, operations: d.operations, opaque: d.opaque })
			.toEqual({ name, owner, kind, adapter, operations, opaque: false });
		expect(d.availability === "not_provided").toBe(NOT_PROVIDED_5179.includes(name));
		seen.add(name);
	}
	const contract = catalog.toolContract();
	expect(contract.filter((row) => !seen.has(row.name)).map((row) => [row.name, row.route]))
		.toEqual([["thread_close", "adapter"], ["thread_archive", "adapter"], ["js_kernel_guard", "role_only"], ["zgw_merge", "role_only"]]);
	for (const row of contract) expect(["adapter", "proxy", "role_only", "not_grantable"]).toContain(row.route);
});

// T094-T096 of the crosswalk: the tools OMO 5.1.79 adds (operator decision 2026-11-21, command_seq 64), with their audit-style class.
const NEW_IN_5179: readonly [string, string, string, string, string, readonly string[]][] = [
	["T094", "thread_close", "builtin/engine", "session", "owned_thread", ["control_owned"]],
	["T095", "thread_archive", "builtin/engine", "session", "owned_thread", ["control_owned"]],
	["T096", "js_kernel_guard", "builtin/engine", "exec", "role_only", ["execute"]],
];

test("T01-H 5.1.79: each of the 96 rows (93 audited + 3 new) is one route, an intended role or provider prohibition, or not provided by 5.1.79", () => {
	const contract = catalog.toolContract();
	const outcome: Record<string, string> = {};
	for (const [, name, owner, kind, adapter, operations] of NEW_IN_5179) {
		const d = catalog.describeTool(catalog.registrationOf(real(name)));
		expect({ name, owner: `${d.key.sourceKind}/${d.key.ownerId}`, kind: d.kind as string, adapter: d.restrictionAdapter as string, operations: d.operations, opaque: d.opaque,
			availability: d.availability }).toEqual({ name, owner, kind, adapter, operations, opaque: false, availability: "registered" });
	}
	for (const name of [...AUDITED_93.map(([audited]) => audited), ...NEW_IN_5179.map(([, added]) => added)]) {
		const rows = contract.filter((row) => row.name === name);
		expect(rows.length).toBe(1);
		const row = rows[0]!;
		outcome[name] = row.availability === "not_provided" ? "not_provided" : row.route === "role_only" || row.route === "not_grantable" ? "prohibited" : "route";
	}
	expect(Object.keys(outcome).length).toBe(96);
	const by = (value: string) => Object.entries(outcome).filter(([, kind]) => kind === value).map(([name]) => name);
	expect(by("not_provided")).toEqual(NOT_PROVIDED_5179);
	// Todo 30 (bug 549): the engine browser and desktop tools have no enforcing adapter and are prohibited until one exists.
	expect(by("prohibited")).toEqual(["computer", "omo_browser_bridge", "omo_desktop_toolkit", "web_search_exa", "zgw_work_report", "js_kernel_guard"]);
	expect(by("route").length).toBe(86);
	// The new session tools are grantable through their adapter route, ready since todo 16 (owned threads only); the role tool is never requestable.
	expect(contract.filter((row) => ["thread_close", "thread_archive", "js_kernel_guard"].includes(row.name)).map((row) => [row.name, row.route, row.adapterReady, row.requestable]))
		.toEqual([["thread_close", "adapter", true, false], ["thread_archive", "adapter", true, false], ["js_kernel_guard", "role_only", true, false]]);
});

test("T01-H: conditional x_search and provider-native transforms are separate capabilities, never one of the 93", () => {
	const x = catalog.describeTool(catalog.registrationOf(harness("x_search", { type: "object" }, real("task").sourceInfo!.path as string, real("task").sourceInfo!.baseDir as string)));
	expect([x.kind, x.effect, x.restrictionAdapter, x.availability, x.opaque, x.adapterReady]).toEqual(["web", "read", "web_origin", "conditional", false, true]);
	expect(catalog.authorizeTool({ descriptor: x, grant: null, access: { agentId: "a", lifecycleEpoch: 1, accessState: "open", authorityEpoch: 1, policyRevision: 1 }, operation: "search", role: "agent" }))
		.toEqual({ decision: "deny", reason: "no_grant" });
	expect(catalog.toolContract().map((row) => row.name)).not.toContain("x_search");
	const provider = catalog.PROVIDER_CAPABILITIES;
	expect(provider.map((row) => row.id)).toEqual(["P01", "P02", "P03", "P04", "P05", "P06", "P07", "P08", "P09", "P10"]);
	const names = new Set(catalog.CATALOG.filter((row) => row.sourceKind === "builtin").map((row) => row.exposedName));
	for (const row of provider) {
		expect(names.has(row.logicalTool)).toBe(true);
		expect([row.availability, row.adapterReady]).toEqual(["provider_native", false]);
	}
	expect(provider.find((row) => row.id === "P05")!.logicalTool).toBe("$web_search");
	expect(provider.find((row) => row.id === "P08")!.logicalTool).toBe("generate_image");
	expect(provider.find((row) => row.id === "P09")!.logicalTool).toBe("bash");
});

test("T01: the internal provider registered by the harness is classified and never grantable", () => {
	const d = catalog.describeTool(catalog.registrationOf(harness("web_search_exa", {}, "<builtin:websearch>")));
	expect([d.grantable, d.availability, d.restrictionAdapter, d.adapterReady]).toEqual([false, "internal_provider", "not_grantable", false]);
});

test("a grant for a different agent is never used", () => {
	const meta = { name: "read", sourceKind: "builtin" as const, ownerId: "engine", originalName: "read", parameters: {} };
	const d = catalog.describeTool(meta);
	const grant = { id: "g", agentId: "other", incarnation: 1, authorityEpoch: 1, toolKey: d.key, operations: ["read"], state: "active" as const, revision: 1 };
	expect(catalog.authorizeTool({ descriptor: d, grant, access: { agentId: "a", lifecycleEpoch: 1, accessState: "open", authorityEpoch: 1, policyRevision: 1 }, operation: "read", role: "agent" }))
		.toEqual({ decision: "deny", reason: "grant_agent_mismatch" });
});
