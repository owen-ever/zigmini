import { expect, test } from "bun:test";
import * as catalog from "../../src/agent/tool-catalog.ts";
import { GUARDS } from "./agent-tool-catalog.guards.ts";

for (const guard of GUARDS) test(`agent tool catalog guard: ${guard.name}`, () => guard.run(catalog));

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

test("a grant for a different agent is never used", () => {
	const meta = { name: "read", sourceKind: "builtin" as const, ownerId: "engine", originalName: "read", parameters: {} };
	const d = catalog.describeTool(meta);
	const grant = { id: "g", agentId: "other", incarnation: 1, authorityEpoch: 1, toolKey: d.key, operations: ["read"], state: "active" as const, revision: 1 };
	expect(catalog.authorizeTool({ descriptor: d, grant, access: { agentId: "a", lifecycleEpoch: 1, accessState: "open", authorityEpoch: 1, policyRevision: 1 }, operation: "read", role: "agent" }))
		.toEqual({ decision: "deny", reason: "grant_agent_mismatch" });
});
