import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Adapters from "../../host/omo-bridge/agent-tool-adapters.ts";
import type * as Catalog from "../../src/agent/tool-catalog.ts";
import type { AgentAccessView, RegisteredToolMeta, ToolSourceKind } from "../../src/agent/tool-permission-types.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards for 294 todo 8 (tool class adapters). Both modules are parameters so the mutation run can load mutated
// copies of src/ and host/omo-bridge/. Each guard checks one allow and one deny at the adapter boundary and counts the
// real file reads the executor performs, so a deny must leave the count at zero.
export interface Modules { readonly adapters: typeof Adapters; readonly catalog: typeof Catalog }

const FILE = "host/omo-bridge/agent-tool-adapters.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "export function covers(" },
	{ file: FILE, anchor: "export function intersectGrants(" },
	{ file: FILE, anchor: "export function patchPaths(" },
	{ file: FILE, anchor: "\tpath(ctx: AdapterContext" },
	{ file: FILE, anchor: "\turl(raw: unknown)" },
	{ file: FILE, anchor: "\tresources(ctx: AdapterContext" },
	{ file: FILE, anchor: "\tauthorize(ctx: AdapterContext" },
	{ file: FILE, anchor: "\tprivate attachment(" },
	{ file: FILE, anchor: "\tasync run<T>(" },
	{ file: FILE, anchor: "export function htmlPaths(" },
];

export const meta = (name: string, sourceKind: ToolSourceKind = "builtin", ownerId = "engine", originalName = name): RegisteredToolMeta =>
	({ name, sourceKind, ownerId, originalName, parameters: { type: "object" } });

export interface Setup {
	readonly root: string;
	readonly protectedRoot: string;
	readonly memoryRoot: string;
	readonly adapters: Adapters.AgentToolAdapters;
	readonly view: AgentAccessView;
	readonly io: { reads: number };
	grant(tool: RegisteredToolMeta, operations: readonly string[], resources: readonly string[], extra?: Partial<Adapters.ScopedGrant>): Adapters.ScopedGrant;
	ctx(grants: readonly Adapters.ScopedGrant[], extra?: Partial<Adapters.AdapterContext>): Adapters.AdapterContext;
	read(ctx: Adapters.AdapterContext, path: string, tool?: string): Promise<string>;
}

const bases: string[] = [];

/** Removes every scratch folder setup() made in this process. */
export function disposeSetups(): void {
	for (const base of bases.splice(0)) rmSync(base, { recursive: true, force: true });
}

export function setup(m: Modules): Setup {
	const base = mkdtempSync(join(tmpdir(), "zgw-adapters-"));
	bases.push(base);
	const root = join(base, "work");
	const protectedRoot = join(base, "runtime", "data");
	const memoryRoot = join(base, "memory");
	for (const dir of [join(root, "notes"), join(root, "other"), protectedRoot, memoryRoot]) mkdirSync(dir, { recursive: true });
	writeFileSync(join(root, "notes", "a.md"), "note-a");
	writeFileSync(join(root, "other", "b.md"), "other-b");
	writeFileSync(join(protectedRoot, "gateway.sqlite"), "ledger");
	symlinkSync(join(protectedRoot, "gateway.sqlite"), join(root, "notes", "link.md"));
	const view: AgentAccessView = { agentId: "ag-1", lifecycleEpoch: 3, accessState: "open", authorityEpoch: 7, policyRevision: 11 };
	const io = { reads: 0 };
	const adapters = new m.adapters.AgentToolAdapters({ gatewayOrigins: ["http://gw.example:8700"], protectedRoots: [protectedRoot] });
	let n = 0;
	const s: Setup = {
		root, protectedRoot, memoryRoot, adapters, view, io,
		grant: (tool, operations, resources, extra = {}) => ({
			id: `g${++n}`, agentId: view.agentId, incarnation: view.lifecycleEpoch, authorityEpoch: view.authorityEpoch,
			toolKey: { sourceKind: tool.sourceKind, ownerId: tool.ownerId, originalName: tool.originalName, registrationDigest: m.catalog.registrationDigest(tool) },
			operations, resources, state: "active", revision: 1, ...extra,
		}),
		ctx: (grants, extra = {}) => ({
			view, role: "agent", grants, ceiling: null, root, memoryRoot, sessionId: "sess-1",
			owned: { children: ["child-1"], sessions: ["thr-1"], execs: [{ id: "bash-1", owner: "owner-1" }], execOwner: "owner-1" }, attachments: [],
			resolveProxy: () => null,
			...extra,
		}),
		read: (ctx, path, tool = "read") => adapters.run(ctx, { tool: meta(tool), operation: "read", args: { path } }, async (args, guard) => {
			guard.path(String(args.path));
			io.reads++;
			return readFileSync(join(root, String(args.path)), "utf8");
		}),
	};
	return s;
}

const reason = (outcome: Adapters.AdapterOutcome) => (outcome.decision === "allow" ? "allow" : outcome.reason);
const denied = (r: string) => (error: unknown) => (error as { reason?: string }).reason === r;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "ledger grants: stored resources limit the call; a legacy grant without resources denies every scoped class", run: async (m) => {
		const s = setup(m);
		const row = s.grant(meta("read"), ["read"], []);
		const scoped = m.adapters.ledgerGrants([{ ...row, resources: [`path:${join(s.root, "notes")}`] }]);
		strictEqual(await s.read(s.ctx(scoped), "notes/a.md"), "note-a");
		await rejects(s.read(s.ctx(scoped), "other/b.md"), denied("scope_not_granted"));
		const legacy = m.adapters.ledgerGrants([{ ...row, resources: null }]);
		deepStrictEqual(legacy.map((g) => g.resources), [[]]);
		await rejects(s.read(s.ctx(legacy), "notes/a.md"), denied("scope_not_granted"));
		strictEqual(reason(s.adapters.authorize(s.ctx(legacy), { tool: meta("webfetch"), operation: "read", args: { url: "https://example.com/" } })) === "allow", false);
		strictEqual(s.io.reads, 1);
	} },
	{ name: "file read runs only inside the granted folder and leaves outside reads at zero I/O", run: async (m) => {
		const s = setup(m);
		const ctx = s.ctx([s.grant(meta("read"), ["read"], [`path:${join(s.root, "notes")}`])]);
		strictEqual(await s.read(ctx, "notes/a.md"), "note-a");
		strictEqual(s.io.reads, 1);
		await rejects(s.read(ctx, "other/b.md"), denied("scope_not_granted"));
		await rejects(s.read(ctx, "notes-evil/x.md"), denied("scope_not_granted"));
		strictEqual(s.io.reads, 1);
	} },
	{ name: "the ledger and runtime roots are refused directly and through a symlink even under a wide grant", run: async (m) => {
		const s = setup(m);
		const ctx = s.ctx([s.grant(meta("read"), ["read"], ["path:/"])]);
		strictEqual(await s.read(ctx, "notes/a.md"), "note-a");
		await rejects(s.read(ctx, join(s.protectedRoot, "gateway.sqlite")), denied("protected_path"));
		await rejects(s.read(ctx, "notes/link.md"), denied("protected_path"));
		strictEqual(s.io.reads, 1);
	} },
	{ name: "apply_patch needs every target path inside the write grant", run: (m) => {
		const s = setup(m);
		const ctx = s.ctx([s.grant(meta("apply_patch"), ["write"], [`path:${join(s.root, "notes")}`])]);
		const call = (body: string) => s.adapters.authorize(ctx, { tool: meta("apply_patch"), operation: "write", args: { input: body } });
		strictEqual(reason(call("*** Begin Patch\n*** Update File: notes/a.md\n*** End Patch")), "allow");
		strictEqual(reason(call("*** Begin Patch\n*** Update File: notes/a.md\n*** Add File: other/c.md\n*** End Patch")), "scope_not_granted");
		strictEqual(reason(call("*** Begin Patch\n*** Update File: notes/a.md\n*** Move to: other/c.md\n*** End Patch")), "scope_not_granted");
		strictEqual(reason(call("*** Begin Patch\n*** End Patch")), "invalid_target");
	} },
	{ name: "webfetch allows the granted origin, re-checks redirects and refuses gateway and loopback origins", run: async (m) => {
		const s = setup(m);
		const ctx = s.ctx([s.grant(meta("webfetch"), ["fetch"], ["origin:https://docs.example", "origin:http://gw.example:8700"])]);
		let fetched = 0;
		const fetch = (url: string, hop: string | null) => s.adapters.run(ctx, { tool: meta("webfetch"), operation: "fetch", args: { url } }, async (_a, guard) => {
			if (hop) guard.url(hop);
			fetched++;
		});
		await fetch("https://docs.example/page", null);
		await rejects(fetch("https://docs.example/page", "https://evil.example/x"), denied("scope_not_granted"));
		await rejects(fetch("https://docs.example/page", "http://127.0.0.1:9/x"), denied("protected_origin"));
		await rejects(fetch("http://gw.example:8700/api/decisions", null), denied("protected_origin"));
		await rejects(fetch("https://other.example/", null), denied("scope_not_granted"));
		strictEqual(fetched, 1);
		const search = s.ctx([s.grant(meta("web_search"), ["search"], ["provider:engine/web_search"])]);
		strictEqual(reason(s.adapters.authorize(search, { tool: meta("web_search"), operation: "search", args: { query: "bun", path: "other/b.md" } })), "allow");
	} },
	{ name: "an MCP proxy is checked as its inner tool; the outer exposure grants nothing", run: (m) => {
		const s = setup(m);
		const inner = meta("mcp_context7_query-docs", "mcp", "context7", "query-docs");
		const proxy = meta("mcp");
		const granted = s.ctx([s.grant(inner, ["query"], ["provider:context7/query-docs"])], { resolveProxy: (a) => ({ tool: inner, args: a }) });
		strictEqual(reason(s.adapters.authorize(granted, { tool: proxy, operation: "query", args: { query: "bun" } })), "allow");
		const bare = s.ctx([], { resolveProxy: (a) => ({ tool: inner, args: a }) });
		strictEqual(reason(s.adapters.authorize(bare, { tool: proxy, operation: "query", args: { query: "bun" } })), "no_grant");
		strictEqual(reason(s.adapters.authorize(s.ctx([]), { tool: proxy, operation: "query", args: {} })), "proxy_target_unresolved");
	} },
	{ name: "LSP rename writes only inside its grant", run: (m) => {
		const s = setup(m);
		const ctx = s.ctx([s.grant(meta("lsp_rename"), ["write"], [`path:${join(s.root, "notes")}`])]);
		strictEqual(reason(s.adapters.authorize(ctx, { tool: meta("lsp_rename"), operation: "write", args: { filePath: "notes/a.md" } })), "allow");
		strictEqual(reason(s.adapters.authorize(ctx, { tool: meta("lsp_rename"), operation: "write", args: { filePath: "other/b.md" } })), "scope_not_granted");
	} },
	{ name: "generate_image runs on its tool grant and provider scope alone; another provider scope denies (BC4: no action ticket)", run: (m) => {
		const s = setup(m);
		const ctx = s.ctx([s.grant(meta("generate_image"), ["generate"], ["provider:engine/generate_image"])]);
		const call = (a: Record<string, unknown>) => reason(s.adapters.authorize(ctx, { tool: meta("generate_image"), operation: "generate", args: a }));
		strictEqual(call({ prompt: "a cat" }), "allow");
		strictEqual(call({ prompt: "a cat" }), "allow");
		strictEqual(call({ prompt: "a dog", output: join(s.root, "other", "c.png") }), "scope_not_granted");
		const other = s.ctx([s.grant(meta("generate_image"), ["generate"], ["provider:engine/look_at"])]);
		strictEqual(reason(s.adapters.authorize(other, { tool: meta("generate_image"), operation: "generate", args: { prompt: "a cat" } })), "scope_not_granted");
	} },
	{ name: "memory writes stay in the agent's own memory folder", run: (m) => {
		const s = setup(m);
		const ctx = s.ctx([s.grant(meta("memory"), ["write_self"], [`memory:${s.view.agentId}`])]);
		const call = (path: string) => reason(s.adapters.authorize(ctx, { tool: meta("memory"), operation: "write_self", args: { file_path: path } }));
		strictEqual(call(join(s.memoryRoot, "notes", "x.md")), "allow");
		strictEqual(call(join(s.root, "notes", "a.md")), "not_owned");
		strictEqual(call(join(s.protectedRoot, "grants.jsonl")), "protected_path");
	} },
	{ name: "session tools reach only owned sessions and never answer for the user", run: (m) => {
		const s = setup(m);
		const ctx = s.ctx([s.grant(meta("thread_read"), ["control_owned"], ["session:thr-1"]), s.grant(meta("thread_answer"), ["control_owned"], ["session:thr-1"])]);
		strictEqual(reason(s.adapters.authorize(ctx, { tool: meta("thread_read"), operation: "control_owned", args: { thread_id: "thr-1" } })), "allow");
		strictEqual(reason(s.adapters.authorize(ctx, { tool: meta("thread_read"), operation: "control_owned", args: { thread_id: "thr-2" } })), "not_owned");
		strictEqual(reason(s.adapters.authorize(ctx, { tool: meta("thread_answer"), operation: "control_owned", args: { thread_id: "thr-1" } })), "user_answer_proxy");
	} },
	{ name: "a child spawns without full access and inherits only the parent grant intersection", run: async (m) => {
		const s = setup(m);
		const read = s.grant(meta("read"), ["read"], [`path:${join(s.root, "notes")}`]);
		const write = s.grant(meta("write"), ["write"], [`path:${s.root}`]);
		const ctx = s.ctx([s.grant(meta("task"), ["control_owned"], ["child:new"]), read, write]);
		strictEqual(reason(s.adapters.authorize(ctx, { tool: meta("task"), operation: "control_owned", args: { prompt: "x", preset: "full-access" } })), "full_access_child");
		strictEqual(reason(s.adapters.authorize(ctx, { tool: meta("task_send"), operation: "control_owned", args: { task_id: "child-9" } })), "not_owned");
		const child = await s.adapters.run(ctx, { tool: meta("task"), operation: "control_owned", args: { prompt: "x" } }, async (_a, guard) => guard.child(["read"]));
		deepStrictEqual(child.map((g) => g.id), [read.id]);
		deepStrictEqual(m.adapters.intersectGrants([read], [{ ...read, operations: ["list"] }]), []);
		deepStrictEqual(m.adapters.intersectGrants([read], [{ ...read, resources: [`path:${join(s.root, "other")}`] }]), []);
		// Todo 30: two grants naming no resource intersect to one naming none; an unnamed grant under a ceiling that names resources (or
		// the reverse) is an empty intersection, never an unnamed (wider) grant.
		const unnamed = { ...read, resources: [] as string[] };
		deepStrictEqual(m.adapters.intersectGrants([unnamed], [unnamed]), [unnamed]);
		deepStrictEqual(m.adapters.intersectGrants([unnamed], [read]), []);
		deepStrictEqual(m.adapters.intersectGrants([read], [unnamed]), []);
		const wide = s.grant(meta("read"), ["read"], [`path:${s.root}`]);
		const childCtx = s.ctx([wide], { ceiling: child });
		await s.read(childCtx, "notes/a.md");
		await rejects(s.read(childCtx, "other/b.md"), denied("scope_not_granted"));
	} },
	{ name: "a schedule targets only the own session and is re-checked against the current grant at fire time", run: (m) => {
		const s = setup(m);
		const grant = s.grant(meta("schedule_wakeup"), ["self"], ["schedule:sess-1"]);
		const call = { tool: meta("schedule_wakeup"), operation: "self", args: { delaySeconds: 60 } };
		strictEqual(reason(s.adapters.authorize(s.ctx([grant]), call)), "allow");
		strictEqual(reason(s.adapters.authorize(s.ctx([grant]), { ...call, args: { target: "sess-2" } })), "not_owned");
		strictEqual(reason(s.adapters.authorize(s.ctx([{ ...grant, state: "revoked" }]), call)), "grant_not_active");
	} },
	{ name: "indirect execution: code needs its own read grant and stays inside the intersection", run: async (m) => {
		const s = setup(m);
		const evalGrant = s.grant(meta("eval"), ["execute"], [`exec:${s.root}`]);
		const readNotes = s.grant(meta("read"), ["read"], [`path:${join(s.root, "notes")}`]);
		const nestedRead = (ctx: Adapters.AdapterContext, path: string) => s.adapters.run(ctx, { tool: meta("eval"), operation: "execute", args: { code: "x" } },
			async (_a, guard) => guard.nested({ tool: meta("read"), operation: "read", args: { path } }, async () => {
				s.io.reads++;
				return path;
			}));
		await rejects(nestedRead(s.ctx([evalGrant]), "notes/a.md"), denied("no_grant"));
		strictEqual(await nestedRead(s.ctx([evalGrant, readNotes]), "notes/a.md"), "notes/a.md");
		await rejects(nestedRead(s.ctx([evalGrant, readNotes]), "other/b.md"), denied("scope_not_granted"));
		strictEqual(s.io.reads, 1);
	} },
	{ name: "blocked access refuses everything; a selected attachment reads without a persistent grant (X1/X9)", run: (m) => {
		const s = setup(m);
		const att = meta("zgw_attachment_read", "gateway", "gateway");
		const attachments = [{ attachmentId: "att-1", recipientAgentId: "ag-1", authorityEpoch: 7 }, { attachmentId: "att-2", recipientAgentId: "ag-2", authorityEpoch: 7 }];
		const ctx = s.ctx([], { attachments });
		const call = (id: string) => reason(s.adapters.authorize(ctx, { tool: att, operation: "read", args: { attachmentId: id } }));
		strictEqual(call("att-1"), "allow");
		strictEqual(call("att-2"), "no_grant");
		strictEqual(call("att-3"), "no_grant");
		strictEqual(reason(s.adapters.authorize({ ...ctx, view: { ...s.view, authorityEpoch: 8 } }, { tool: att, operation: "read", args: { attachmentId: "att-1" } })), "no_grant");
		const blocked = { ...ctx, view: { ...s.view, accessState: "blocked" as const } };
		strictEqual(reason(s.adapters.authorize(blocked, { tool: att, operation: "read", args: { attachmentId: "att-1" } })), "agent_access_blocked");
		strictEqual(reason(s.adapters.authorize(blocked, { tool: meta("ask_user_question"), operation: "ask", args: {} })), "agent_access_blocked");
		ok(true);
	} },
	{ name: "session list and create need no thread id; bindings, not provided by 5.1.79, is never granted; other session tools need an owned one", run: (m) => {
		const s = setup(m);
		for (const name of ["thread_list", "thread_create", "thread_bindings"]) {
			const ctx = s.ctx([s.grant(meta(name), ["control_owned"], [`session:${name}`])]);
			strictEqual(reason(s.adapters.authorize(ctx, { tool: meta(name), operation: "control_owned", args: {} })), name === "thread_bindings" ? "not_grantable" : "allow", name);
		}
		const read = s.ctx([s.grant(meta("thread_read"), ["control_owned"], ["session:thr-1"])]);
		strictEqual(reason(s.adapters.authorize(read, { tool: meta("thread_read"), operation: "control_owned", args: {} })), "invalid_target");
	} },
	{ name: "MCP proxy chains are allowed up to the nesting limit and refused one level deeper", run: (m) => {
		const s = setup(m);
		const inner = meta("mcp_context7_query-docs", "mcp", "context7", "query-docs");
		const proxy = meta("mcp");
		const ctx = s.ctx([s.grant(inner, ["query"], ["provider:context7/query-docs"])], {
			resolveProxy: (a) => (Number(a.hops) > 0 ? { tool: proxy, args: { ...a, hops: Number(a.hops) - 1 } } : { tool: inner, args: { query: "q" } }),
		});
		strictEqual(reason(s.adapters.authorize(ctx, { tool: proxy, operation: "query", args: { hops: 3 } })), "allow");
		strictEqual(reason(s.adapters.authorize(ctx, { tool: proxy, operation: "query", args: { hops: 4 } })), "nesting_too_deep");
	} },
	{ name: "nested runs are allowed up to the nesting limit and refused one level deeper", run: async (m) => {
		const s = setup(m);
		const ctx = s.ctx([s.grant(meta("eval"), ["execute"], [`exec:${s.root}`])]);
		const call = { tool: meta("eval"), operation: "execute", args: { code: "x" } };
		const nest = (levels: number) => s.adapters.run(ctx, call, async (_a, guard) => {
			const down = async (g: Adapters.AdapterGuard, left: number): Promise<number> =>
				left === 0 ? 0 : g.nested(call, async (_b, next) => 1 + await down(next, left - 1));
			return down(guard, levels);
		});
		strictEqual(await nest(4), 4);
		await rejects(nest(5), denied("nesting_too_deep"));
	} },
	{ name: "a grantless allow (attachment) gives the guard no scope for later paths or URLs", run: async (m) => {
		const s = setup(m);
		const att = meta("zgw_attachment_read", "gateway", "gateway");
		const ctx = s.ctx([], { attachments: [{ attachmentId: "att-1", recipientAgentId: "ag-1", authorityEpoch: 7 }] });
		const go = (check: (g: Adapters.AdapterGuard) => void) => s.adapters.run(ctx, { tool: att, operation: "read", args: { attachmentId: "att-1" } }, async (_a, g) => {
			check(g);
			return "ok";
		});
		strictEqual(await go(() => undefined), "ok");
		await rejects(go((g) => g.path("notes/a.md")), denied("scope_not_granted"));
		await rejects(go((g) => g.url("https://docs.example/")), denied("scope_not_granted"));
		strictEqual(reason(s.adapters.authorize(ctx, { tool: att, operation: "read", args: {} })), "invalid_target");
	} },
	{ name: "monitor checks a path watch as a file read, and exec tools ignore a path argument", run: (m) => {
		const s = setup(m);
		const ctx = s.ctx([s.grant(meta("monitor"), ["execute"], [`path:${join(s.root, "notes")}`]), s.grant(meta("bash"), ["execute"], [`exec:${s.root}`])]);
		strictEqual(reason(s.adapters.authorize(ctx, { tool: meta("monitor"), operation: "execute", args: { path: "notes/a.md" } })), "allow");
		strictEqual(reason(s.adapters.authorize(ctx, { tool: meta("monitor"), operation: "execute", args: { path: join(s.protectedRoot, "x") } })), "protected_path");
		strictEqual(reason(s.adapters.authorize(ctx, { tool: meta("monitor"), operation: "execute", args: { command: "ls" } })), "scope_not_granted");
		strictEqual(reason(s.adapters.authorize(ctx, { tool: meta("bash"), operation: "execute", args: { command: "ls", path: "other/b.md" } })), "allow");
	} },
	{ name: "bootstrap tools allow with no grant id; a stray grant does not change that", run: (m) => {
		const s = setup(m);
		const ask = meta("ask_user_question");
		const plain = s.adapters.authorize(s.ctx([]), { tool: ask, operation: "ask", args: {} });
		strictEqual(reason(plain), "allow");
		strictEqual(plain.decision === "allow" ? plain.grantId : "x", null);
		strictEqual(reason(s.adapters.authorize(s.ctx([]), { tool: meta("tool_search"), operation: "search_metadata", args: {} })), "no_grant");
	} },
	{ name: "metadata, own history and self state tools need their grant and nothing else", run: (m) => {
		const s = setup(m);
		const history = meta("zgw_agent_history_search", "gateway", "gateway");
		strictEqual(reason(s.adapters.authorize(s.ctx([s.grant(meta("tool_search"), ["search_metadata"], [])]), { tool: meta("tool_search"), operation: "search_metadata", args: { query: "x" } })), "allow");
		strictEqual(reason(s.adapters.authorize(s.ctx([s.grant(history, ["search"], [])]), { tool: history, operation: "search", args: { query: "x" } })), "allow");
		strictEqual(reason(s.adapters.authorize(s.ctx([s.grant(meta("todo"), ["self"], ["self:sess-1"])]), { tool: meta("todo"), operation: "self", args: {} })), "allow");
		strictEqual(reason(s.adapters.authorize(s.ctx([s.grant(meta("relocate_session"), ["relocate"], [])]), { tool: meta("relocate_session"), operation: "relocate", args: {} })), "invalid_target");
		strictEqual(reason(s.adapters.authorize(s.ctx([s.grant(meta("computer"), ["observe"], [])]), { tool: meta("computer"), operation: "observe", args: {} })), "adapter_not_ready");
		strictEqual(reason(s.adapters.authorize(s.ctx([]), { tool: meta("relocate_session"), operation: "relocate", args: { target: "t16-dest" } })), "no_grant");
		strictEqual(reason(s.adapters.authorize(s.ctx([]), { tool: meta("zgw_aside", "gateway", "gateway"), operation: "read", args: {} })), "adapter_elsewhere");
		strictEqual(reason(s.adapters.authorize(s.ctx([s.grant(meta("web_search_exa"), ["search"], [])]), { tool: meta("web_search_exa"), operation: "search", args: { query: "x" } })), "not_grantable");
	} },
	{ name: "web targets: bad schemes and missing queries are invalid, MCP resources need a named granted server", run: (m) => {
		const s = setup(m);
		const fetch = s.ctx([s.grant(meta("webfetch"), ["fetch"], ["origin:https://docs.example"])]);
		strictEqual(reason(s.adapters.authorize(fetch, { tool: meta("webfetch"), operation: "fetch", args: { url: "file:///etc/hosts" } })), "invalid_target");
		const search = s.ctx([s.grant(meta("web_search"), ["search"], ["provider:engine/web_search"])]);
		strictEqual(reason(s.adapters.authorize(search, { tool: meta("web_search"), operation: "search", args: {} })), "invalid_target");
		const res = s.ctx([s.grant(meta("mcp_read_resource"), ["read"], ["mcp:context7"])]);
		strictEqual(reason(s.adapters.authorize(res, { tool: meta("mcp_read_resource"), operation: "read", args: { server: "context7" } })), "allow");
		strictEqual(reason(s.adapters.authorize(res, { tool: meta("mcp_read_resource"), operation: "read", args: { server: "other" } })), "scope_not_granted");
		strictEqual(reason(s.adapters.authorize(res, { tool: meta("mcp_read_resource"), operation: "read", args: {} })), "invalid_target");
	} },
	{ name: "every full-access spelling is refused and a child id is required for control", run: (m) => {
		const s = setup(m);
		const ctx = s.ctx([s.grant(meta("task"), ["control_owned"], ["child:new"]), s.grant(meta("task_send"), ["control_owned"], ["child:child-1"])]);
		const spawn = (args: Record<string, unknown>) => reason(s.adapters.authorize(ctx, { tool: meta("task"), operation: "control_owned", args }));
		strictEqual(spawn({ fullAccess: true }), "full_access_child");
		strictEqual(spawn({ permission: "full-access" }), "full_access_child");
		strictEqual(spawn({ fullAccess: false }), "allow");
		strictEqual(reason(s.adapters.authorize(ctx, { tool: meta("task_send"), operation: "control_owned", args: { task_id: "child-1" } })), "allow");
		strictEqual(reason(s.adapters.authorize(ctx, { tool: meta("task_send"), operation: "control_owned", args: {} })), "invalid_target");
	} },
	{ name: "file paths: default to the work root, refuse malformed values", run: (m) => {
		const s = setup(m);
		const narrow = s.ctx([s.grant(meta("grep"), ["read"], [`path:${join(s.root, "notes")}`])]);
		strictEqual(reason(s.adapters.authorize(narrow, { tool: meta("grep"), operation: "read", args: { pattern: "x" } })), "scope_not_granted");
		const wide = s.ctx([s.grant(meta("read"), ["read"], ["path:/"])]);
		strictEqual(reason(s.adapters.authorize(wide, { tool: meta("read"), operation: "read", args: { path: 5 } })), "invalid_target");
		strictEqual(reason(s.adapters.authorize(wide, { tool: meta("read"), operation: "read", args: { path: "a\0b" } })), "invalid_target");
	} },
	{ name: "show_html_page: no embed is fine, a single outside embed is refused", run: (m) => {
		const s = setup(m);
		const ctx = s.ctx([s.grant(meta("show_html_page"), ["display"], ["display:self", `path:${join(s.root, "notes")}`])]);
		const show = (html: string) => reason(s.adapters.authorize(ctx, { tool: meta("show_html_page"), operation: "display", args: { html } }));
		strictEqual(show("<p>hi</p>"), "allow");
		strictEqual(show(`<img src="${join(s.root, "notes", "a.md")}">`), "allow");
		strictEqual(show(`<img src="${join(s.root, "other", "b.md")}">`), "scope_not_granted");
	} },
	{ name: "media inputs: local paths and URLs are checked by their own kind; protected inputs and outputs refused", run: (m) => {
		const s = setup(m);
		const ctx = s.ctx([s.grant(meta("look_at"), ["inspect"], [`path:${join(s.root, "notes")}`, "origin:https://img.example", "provider:engine/look_at"])]);
		const look = (args: Record<string, unknown>) => reason(s.adapters.authorize(ctx, { tool: meta("look_at"), operation: "inspect", args }));
		strictEqual(look({ path: "notes/a.md" }), "allow");
		strictEqual(look({ image: "https://img.example/a.png" }), "allow");
		strictEqual(look({ image: "https://other.example/a.png" }), "scope_not_granted");
		strictEqual(look({ path: join(s.protectedRoot, "gateway.sqlite") }), "protected_path");
		strictEqual(look({ path: "notes/a.md", output: join(s.protectedRoot, "o.png") }), "protected_path");
	} },
	{ name: "run never executes on a held grant", run: async (m) => {
		const s = setup(m);
		const grant = s.grant(meta("read"), ["read"], [`path:${s.root}`]);
		const ctx = s.ctx([{ ...grant, toolKey: { ...grant.toolKey, registrationDigest: "old" } }]);
		await rejects(s.read(ctx, "notes/a.md"), denied("grant_not_active"));
		strictEqual(s.io.reads, 0);
	} },
	{ name: "read_self ignores path arguments; exec handles and opaque arguments match exactly", run: (m) => {
		const s = setup(m);
		const hist = meta("onboarding_session_history");
		strictEqual(reason(s.adapters.authorize(s.ctx([s.grant(hist, ["read_self"], ["memory:ag-1"])]), { tool: hist, operation: "read_self", args: { path: "other/b.md" } })), "allow");
		const handle = s.ctx([s.grant(meta("bash_input"), ["control_owned"], ["exec-handle:bash-1"])]);
		strictEqual(reason(s.adapters.authorize(handle, { tool: meta("bash_input"), operation: "control_owned", args: { bash_id: "bash-1", input: "ls" } })), "allow");
		strictEqual(reason(s.adapters.authorize(handle, { tool: meta("bash_input"), operation: "control_owned", args: {} })), "invalid_target");
		const tool = meta("mystery", "extension", "ext-1");
		const args = { a: 1 };
		const opaque = s.ctx([s.grant(tool, ["invoke_exact"], [`args:${m.adapters.argsDigest(args)}`])]);
		strictEqual(reason(s.adapters.authorize(opaque, { tool, operation: "invoke_exact", args: { a: 2 } })), "scope_not_granted");
	} },
	{ name: "covers keeps kinds apart and paths by folder boundary", run: (m) => {
		strictEqual(m.adapters.covers("path:/a/b", "path:/a/b/c"), true);
		strictEqual(m.adapters.covers("path:/a/b", "path:/a/bc"), false);
		strictEqual(m.adapters.covers("exec:/a", "path:/a/b"), false);
		strictEqual(m.adapters.covers("path:/a", "exec:/a/b"), false);
	} },
	{ name: "T12 media_io checks every engine argument name: look_at file_paths, generate_image references, mask and output_path", run: (m) => {
		const s = setup(m);
		const look = s.ctx([s.grant(meta("look_at"), ["inspect"], [`path:${join(s.root, "notes")}`, "provider:engine/look_at"])]);
		const lookAt = (args: Record<string, unknown>) => reason(s.adapters.authorize(look, { tool: meta("look_at"), operation: "inspect", args }));
		strictEqual(lookAt({ file_paths: ["notes/a.md", "notes/b.md"] }), "allow");
		strictEqual(lookAt({ file_paths: ["notes/a.md", "other/b.md"] }), "scope_not_granted");
		const image = s.ctx([s.grant(meta("generate_image"), ["generate"], [`path:${join(s.root, "notes")}`, `path:${join(s.root, "outputs")}`, "provider:engine/generate_image"])]);
		const generate = (args: Record<string, unknown>) => reason(s.adapters.authorize(image, { tool: meta("generate_image"), operation: "generate", args }));
		strictEqual(generate({ prompt: "x", reference_image_paths: ["notes/a.png"], mask_image_path: "notes/m.png", output_path: "outputs/r.png" }), "allow");
		strictEqual(generate({ prompt: "x", reference_image_paths: ["other/a.png"] }), "scope_not_granted");
		strictEqual(generate({ prompt: "x", mask_image_path: "other/m.png" }), "scope_not_granted");
		strictEqual(generate({ prompt: "x", output_path: "other/r.png" }), "scope_not_granted");
		strictEqual(generate({ prompt: "x", output_path: join(s.protectedRoot, "r.png") }), "protected_path");
	} },
	{ name: "T12 show_html_page embeds by srcset, poster, href and CSS url() are scope checked; a protocol-relative URL is no path", run: (m) => {
		const embeds = m.adapters.htmlPaths(`<img srcset="/k/a.png 1x, /k/b.png 2x, //cdn.example/y.png 3x"><video poster='/k/p.png'></video><link href=/k/s.css><div style="background:url( '/k/c.png' )"></div><img src="//cdn.example/x.png">`);
		strictEqual(JSON.stringify([...embeds].sort()), JSON.stringify(["/k/a.png", "/k/b.png", "/k/c.png", "/k/p.png", "/k/s.css"]));
		const s = setup(m);
		const ctx = s.ctx([s.grant(meta("show_html_page"), ["display"], ["display:self", `path:${join(s.root, "notes")}`])]);
		const show = (html: string) => reason(s.adapters.authorize(ctx, { tool: meta("show_html_page"), operation: "display", args: { html } }));
		strictEqual(show(`<div style="background:url(${join(s.root, "notes", "a.png")})"></div>`), "allow");
		strictEqual(show(`<div style="background:url('${join(s.root, "other", "b.png")}')"></div>`), "scope_not_granted");
		strictEqual(show(`<img srcset="${join(s.root, "notes", "a.png")} 1x, ${join(s.protectedRoot, "x.png")} 2x">`), "protected_path");
	} },
	{ name: "web URLs: user info in either part is invalid, and each protected kind alone (gateway origin, loopback, credential path) is refused", run: (m) => {
		const s = setup(m);
		const ctx = s.ctx([s.grant(meta("webfetch"), ["fetch"], ["origin:https://docs.example", "origin:http://gw.example:8700", "origin:http://127.0.0.1", "origin:http://192.0.2.10"])]);
		const fetch = (url: string) => reason(s.adapters.authorize(ctx, { tool: meta("webfetch"), operation: "fetch", args: { url } }));
		strictEqual(fetch("https://docs.example/x"), "allow");
		// User info is joined at run time so no address-shaped literal sits in the file.
		strictEqual(fetch(["https://u", "docs.example/x"].join("@")), "invalid_target");
		strictEqual(fetch(["https://:p", "docs.example/x"].join("@")), "invalid_target");
		strictEqual(fetch("http://gw.example:8700/x"), "protected_origin");
		strictEqual(fetch("http://127.0.0.1/x"), "protected_origin");
		// A reserved address that only the host table refuses (not a gateway or loopback origin).
		strictEqual(fetch("http://192.0.2.10/x"), "protected_origin");
		strictEqual(fetch("https://docs.example/login"), "protected_origin");
	} },
	{ name: "mcp_list_resources without a server lists exactly the granted servers, and none without one", run: (m) => {
		const s = setup(m);
		const list = (ctx: Adapters.AdapterContext, args: Record<string, unknown>) => s.adapters.authorize(ctx, { tool: meta("mcp_list_resources"), operation: "read", args });
		const one = s.ctx([s.grant(meta("mcp_list_resources"), ["read"], ["mcp:context7"])]);
		const listed = list(one, {});
		strictEqual(JSON.stringify(listed.decision === "allow" ? listed.resources : reason(listed)), JSON.stringify(["mcp:context7"]));
		strictEqual(reason(list(one, { server: "context7" })), "allow");
		strictEqual(reason(list(s.ctx([s.grant(meta("mcp_list_resources"), ["read"], [])]), {})), "scope_not_granted");
	} },
	{ name: "monitor rpc targets and rearm, and kill_bash all, resolve to owned handles only", run: (m) => {
		const s = setup(m);
		const handle = "exec-handle:bash-1";
		const monitor = s.ctx([s.grant(meta("monitor"), ["execute"], [`exec:${s.root}`, handle])]);
		const watch = (args: Record<string, unknown>) => reason(s.adapters.authorize(monitor, { tool: meta("monitor"), operation: "execute", args }));
		strictEqual(watch({ target: "all" }), "not_owned");
		strictEqual(watch({ action: "rearm", bash_id: "bash-1" }), "allow");
		strictEqual(watch({ action: "rearm", bash_id: "bash-2" }), "not_owned");
		strictEqual(watch({ action: "rearm" }), "allow");
		strictEqual(watch({ command: "ls" }), "allow");
		const control = s.ctx([s.grant(meta("kill_bash"), ["control_owned"], [handle]), s.grant(meta("bash_input"), ["control_owned"], [handle])]);
		const run = (tool: string, args: Record<string, unknown>) => reason(s.adapters.authorize(control, { tool: meta(tool), operation: "control_owned", args }));
		strictEqual(run("kill_bash", { all: true }), "allow");
		strictEqual(run("kill_bash", { bash_id: "bash-2" }), "not_owned");
		strictEqual(run("bash_input", { bash_id: "bash-2", all: true, input: "x" }), "not_owned");
	} },
];

export async function load(_src: string, root: string): Promise<Modules> {
	return { adapters: await import(join(root, FILE)), catalog: await import(join(root, "src/agent/tool-catalog.ts")) };
}
