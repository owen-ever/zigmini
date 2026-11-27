import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import * as adapters from "../../host/omo-bridge/agent-tool-adapters.ts";
import * as catalog from "../../src/agent/tool-catalog.ts";
import { disposeSetups, GUARDS, meta, setup } from "./agent-tool-adapters.guards.ts";

afterAll(disposeSetups);

const modules = { adapters, catalog };
for (const guard of GUARDS) test(`agent tool adapters guard: ${guard.name}`, () => guard.run(modules));

const why = (o: adapters.AdapterOutcome) => (o.decision === "allow" ? "allow" : o.reason);

test("file find and grep default to the work root and need a grant covering it", () => {
	const s = setup(modules);
	const narrow = s.ctx([s.grant(meta("grep"), ["read"], [`path:${join(s.root, "notes")}`])]);
	expect(why(s.adapters.authorize(narrow, { tool: meta("grep"), operation: "read", args: { pattern: "x" } }))).toBe("scope_not_granted");
	expect(why(s.adapters.authorize(narrow, { tool: meta("grep"), operation: "read", args: { pattern: "x", path: "notes" } }))).toBe("allow");
});

test("a read grant never allows the write operation of the same folder", () => {
	const s = setup(modules);
	const ctx = s.ctx([s.grant(meta("write"), ["read"], [`path:${s.root}`])]);
	expect(why(s.adapters.authorize(ctx, { tool: meta("write"), operation: "write", args: { path: "notes/a.md" } }))).toBe("operation_not_granted");
});

test("a NUL byte or a missing path is an invalid target", () => {
	const s = setup(modules);
	const ctx = s.ctx([s.grant(meta("read"), ["read"], ["path:/"])]);
	expect(why(s.adapters.authorize(ctx, { tool: meta("read"), operation: "read", args: { path: "a\0b" } }))).toBe("invalid_target");
	expect(why(s.adapters.authorize(ctx, { tool: meta("read"), operation: "read", args: { path: 5 } }))).toBe("invalid_target");
});

test("a grant from another agent, lifecycle or authority epoch does not count", () => {
	const s = setup(modules);
	const call = { tool: meta("read"), operation: "read", args: { path: "notes/a.md" } };
	const base = s.grant(meta("read"), ["read"], [`path:${s.root}`]);
	expect(why(s.adapters.authorize(s.ctx([{ ...base, agentId: "ag-2" }]), call))).toBe("grant_agent_mismatch");
	expect(why(s.adapters.authorize(s.ctx([{ ...base, incarnation: 2 }]), call))).toBe("lifecycle_epoch_mismatch");
	expect(why(s.adapters.authorize(s.ctx([{ ...base, authorityEpoch: 6 }]), call))).toBe("authority_epoch_mismatch");
});

test("a changed tool registration holds instead of allowing", () => {
	const s = setup(modules);
	const grant = s.grant(meta("read"), ["read"], [`path:${s.root}`]);
	const changed = { ...grant, toolKey: { ...grant.toolKey, registrationDigest: "old" } };
	expect(s.adapters.authorize(s.ctx([changed]), { tool: meta("read"), operation: "read", args: { path: "notes/a.md" } })).toEqual({ decision: "hold", reason: "tool_changed" });
});

test("run refuses a held grant without executing", async () => {
	const s = setup(modules);
	const grant = s.grant(meta("read"), ["read"], [`path:${s.root}`]);
	const ctx = s.ctx([{ ...grant, toolKey: { ...grant.toolKey, registrationDigest: "old" } }]);
	await expect(s.read(ctx, "notes/a.md")).rejects.toMatchObject({ reason: "grant_not_active" });
	expect(s.io.reads).toBe(0);
});

test("web_search sends a query only to the granted provider", () => {
	const s = setup(modules);
	const ctx = s.ctx([s.grant(meta("web_search"), ["search"], ["provider:engine/web_search"])]);
	expect(why(s.adapters.authorize(ctx, { tool: meta("web_search"), operation: "search", args: { query: "bun" } }))).toBe("allow");
	expect(why(s.adapters.authorize(ctx, { tool: meta("web_search"), operation: "search", args: {} }))).toBe("invalid_target");
	expect(why(s.adapters.authorize(s.ctx([]), { tool: meta("web_search"), operation: "search", args: { query: "bun" } }))).toBe("no_grant");
});

test("webfetch refuses non-http schemes and credential paths", () => {
	const s = setup(modules);
	const ctx = s.ctx([s.grant(meta("webfetch"), ["fetch"], ["origin:https://docs.example"])]);
	const call = (url: string) => why(s.adapters.authorize(ctx, { tool: meta("webfetch"), operation: "fetch", args: { url } }));
	expect(call("file:///etc/passwd")).toBe("invalid_target");
	expect(call("https://docs.example/login")).toBe("protected_origin");
});

test("MCP resources are limited to the granted server", () => {
	const s = setup(modules);
	const ctx = s.ctx([s.grant(meta("mcp_read_resource"), ["read"], ["mcp:context7"])]);
	expect(why(s.adapters.authorize(ctx, { tool: meta("mcp_read_resource"), operation: "read", args: { server: "context7", uri: "x" } }))).toBe("allow");
	expect(why(s.adapters.authorize(ctx, { tool: meta("mcp_read_resource"), operation: "read", args: { server: "other", uri: "x" } }))).toBe("scope_not_granted");
});

test("MCP AST rewrite checks the real target paths", () => {
	const s = setup(modules);
	// The bundled ast-grep server is named _ast_grep (omo-ai registerMcpServer; E1 dispatch operation ["_ast_grep","rewrite"]).
	const tool = meta("mcp__ast_grep_rewrite", "mcp", "_ast_grep", "rewrite");
	const ctx = s.ctx([s.grant(tool, ["write"], [`path:${join(s.root, "notes")}`])]);
	expect(why(s.adapters.authorize(ctx, { tool, operation: "write", args: { paths: ["notes/a.md"] } }))).toBe("allow");
	expect(why(s.adapters.authorize(ctx, { tool, operation: "write", args: { paths: ["notes/a.md", "other/b.md"] } }))).toBe("scope_not_granted");
});

test("an unclassified tool is opaque: its grant covers exactly the approved arguments, with no action ticket", () => {
	const s = setup(modules);
	const tool = meta("mystery", "extension", "ext-1");
	const args = { a: 1 };
	const ctx = s.ctx([s.grant(tool, ["invoke_exact"], [`args:${adapters.argsDigest(args)}`])]);
	expect(why(s.adapters.authorize(ctx, { tool, operation: "invoke_exact", args: { a: 2 } }))).toBe("scope_not_granted");
	expect(why(s.adapters.authorize(ctx, { tool, operation: "invoke_exact", args }))).toBe("allow");
});

test("look_at reads a local image only inside its grant and a URL only from a granted origin", () => {
	const s = setup(modules);
	const ctx = s.ctx([s.grant(meta("look_at"), ["inspect"], [`path:${join(s.root, "notes")}`, "provider:engine/look_at"])]);
	expect(why(s.adapters.authorize(ctx, { tool: meta("look_at"), operation: "inspect", args: { path: "notes/a.md" } }))).toBe("allow");
	expect(why(s.adapters.authorize(ctx, { tool: meta("look_at"), operation: "inspect", args: { path: "other/b.md" } }))).toBe("scope_not_granted");
	expect(why(s.adapters.authorize(ctx, { tool: meta("look_at"), operation: "inspect", args: { image: "https://img.example/a.png" } }))).toBe("scope_not_granted");
});

test("show_html_page cannot embed a file outside the grant", () => {
	const s = setup(modules);
	const ctx = s.ctx([s.grant(meta("show_html_page"), ["display"], ["display:self", `path:${join(s.root, "notes")}`])]);
	const show = (html: string) => why(s.adapters.authorize(ctx, { tool: meta("show_html_page"), operation: "display", args: { html } }));
	expect(show(`<img src="${join(s.root, "notes", "a.md")}">`)).toBe("allow");
	expect(show(`<img src="${join(s.root, "other", "b.md")}">`)).toBe("scope_not_granted");
	expect(show(`<img src="${join(s.protectedRoot, "gateway.sqlite")}">`)).toBe("protected_path");
});

test("memory read_self is limited to the own identity", () => {
	const s = setup(modules);
	const tool = meta("onboarding_session_history");
	expect(why(s.adapters.authorize(s.ctx([s.grant(tool, ["read_self"], ["memory:ag-1"])]), { tool, operation: "read_self", args: {} }))).toBe("allow");
	expect(why(s.adapters.authorize(s.ctx([s.grant(tool, ["read_self"], ["memory:ag-2"])]), { tool, operation: "read_self", args: {} }))).toBe("scope_not_granted");
});

test("exec handles and their input need an owned handle", () => {
	const s = setup(modules);
	const ctx = s.ctx([s.grant(meta("bash_input"), ["control_owned"], ["exec-handle:bash-1"])]);
	expect(why(s.adapters.authorize(ctx, { tool: meta("bash_input"), operation: "control_owned", args: { bash_id: "bash-1", input: "ls" } }))).toBe("allow");
	expect(why(s.adapters.authorize(ctx, { tool: meta("bash_input"), operation: "control_owned", args: { bash_id: "bash-2", input: "ls" } }))).toBe("not_owned");
});

test("a monitor path watch is a file read check", () => {
	const s = setup(modules);
	const ctx = s.ctx([s.grant(meta("monitor"), ["execute"], [`path:${join(s.root, "notes")}`])]);
	expect(why(s.adapters.authorize(ctx, { tool: meta("monitor"), operation: "execute", args: { path: "notes/a.md" } }))).toBe("allow");
	expect(why(s.adapters.authorize(ctx, { tool: meta("monitor"), operation: "execute", args: { path: join(s.protectedRoot, "x") } }))).toBe("protected_path");
});

test("browser tools without an adapter say so instead of looking granted, and work-only tools stay work-only", () => {
	const s = setup(modules);
	const ctx = s.ctx([s.grant(meta("computer"), ["observe"], ["browser:t1"])]);
	expect(why(s.adapters.authorize(ctx, { tool: meta("computer"), operation: "observe", args: {} }))).toBe("adapter_not_ready");
	const report = meta("zgw_work_report", "gateway", "gateway");
	expect(why(s.adapters.authorize(s.ctx([s.grant(report, ["report"], [])]), { tool: report, operation: "report", args: {} }))).toBe("role_only");
});

test("T01 B-A19: the internal search provider runs zero times even with a grant", async () => {
	const s = setup(modules);
	const exa = meta("web_search_exa");
	let runs = 0;
	const ctx = s.ctx([s.grant(exa, ["search"], ["provider:engine/web_search_exa"])]);
	await expect(s.adapters.run(ctx, { tool: exa, operation: "search", args: { query: "bun" } }, async () => { runs++; })).rejects.toMatchObject({ reason: "not_grantable" });
	expect(runs).toBe(0);
});

test("T01/T16: a relocation tool is grantable (never not_grantable) and moves only to a destination its grant names", () => {
	const s = setup(modules);
	const tool = meta("relocate_session");
	expect(why(s.adapters.authorize(s.ctx([s.grant(tool, ["relocate"], [])]), { tool, operation: "relocate", args: {} }))).toBe("invalid_target");
	expect(why(s.adapters.authorize(s.ctx([s.grant(tool, ["relocate"], [])]), { tool, operation: "relocate", args: { target: "t16-dest" } }))).toBe("scope_not_granted");
	expect(why(s.adapters.authorize(s.ctx([]), { tool, operation: "relocate", args: { target: "t16-dest" } }))).toBe("no_grant");
});

test("bootstrap control tools need no grant while access is open", () => {
	const s = setup(modules);
	expect(why(s.adapters.authorize(s.ctx([]), { tool: meta("ask_user_question"), operation: "ask", args: {} }))).toBe("allow");
});

test("intersectGrants keeps the narrower path and drops tools only one side has", () => {
	const s = setup(modules);
	const wide = s.grant(meta("read"), ["read", "list"], [`path:${s.root}`]);
	const narrow = s.grant(meta("read"), ["read"], [`path:${join(s.root, "notes")}`]);
	const other = s.grant(meta("write"), ["write"], [`path:${s.root}`]);
	const out = adapters.intersectGrants([wide, other], [narrow]);
	expect(out.map((g) => [g.toolKey.originalName, g.operations, g.resources])).toEqual([["read", ["read"], [`path:${join(s.root, "notes")}`]]]);
});

test("nested MCP proxies deeper than the limit are refused", () => {
	const s = setup(modules);
	const proxy = meta("mcp");
	const ctx = s.ctx([], { resolveProxy: (a) => ({ tool: proxy, args: a }) });
	expect(why(s.adapters.authorize(ctx, { tool: proxy, operation: "invoke", args: {} }))).toBe("nesting_too_deep");
});

test("covers treats a path prefix by folder boundary and other kinds exactly", () => {
	expect(adapters.covers("path:/a/b", "path:/a/b/c")).toBe(true);
	expect(adapters.covers("path:/a/b", "path:/a/bc")).toBe(false);
	expect(adapters.covers("origin:https://a.example", "origin:https://a.example.evil")).toBe(false);
});
