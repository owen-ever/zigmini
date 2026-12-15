import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Adapters from "../../host/omo-bridge/agent-tool-adapters.ts";
import type * as Execution from "../../host/omo-bridge/agent-execution.ts";
import type * as Control from "../../host/omo-bridge/agent-control.ts";
import type * as Catalog from "../../src/agent/tool-catalog.ts";
import type * as Delivery from "../../src/agent/tool-delivery.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { isBlocked, withAgent } from "../fixtures/agent-control.ts";
import { BINDING, CONTEXT, bind, managed, registry, row, tools } from "./agent-isolation-t02.guards.ts";

export interface Modules {
	readonly adapters: typeof Adapters; readonly execution: typeof Execution;
	readonly control: typeof Control; readonly catalog: typeof Catalog; readonly delivery: typeof Delivery;
}
/** The restricted code launch: project admission, argument and result scope, server selection. */
export const CODE_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-bridge/agent-tool-adapters.ts", anchor: "async apply(from: string, write: boolean)" },
	{ file: "host/omo-bridge/agent-tool-adapters.ts", anchor: "export function codeCallArgs(" },
	{ file: "host/omo-bridge/agent-tool-adapters.ts", anchor: "\tconst walk = (value: unknown): unknown => {", lines: 12 },
	{ file: "host/omo-bridge/agent-execution.ts", anchor: "export function codeInitialization(" },
	{ file: "host/omo-bridge/agent-execution.ts", anchor: "export function astGrepExecutable(" },
	{ file: "host/omo-bridge/agent-execution.ts", anchor: "function answersAsAstGrep(" },
];
/**
 * The exposure of granted tools (F3) bound to the granted registration (BC3, V1): the shared rule and its digest comparison, the policy
 * and push, agent-control's resolution with the tool_changed suspension and its tool_call refusal, and the engine's active-set source.
 */
export const EXPOSURE_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/tool-catalog.ts", anchor: "export function toolExposure(" },
	// Seven lines: its signature's object type closes on the first line, so the brace scan would stop there.
	{ file: "src/agent/tool-catalog.ts", anchor: "export function exposureOf(", lines: 7 },
	{ file: "src/agent/tool-delivery.ts", anchor: "\t\tif (sourceKind === \"mcp\") out.push(", lines: 1 },
	{ file: "src/agent/tool-delivery.ts", anchor: "export function grantedToolNames(" },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "function dispatchIdentity(" },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "function registeredAs(" },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "\tconst grantedNames = () =>" },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "\t\tif (!ready || !activeTools().includes(event.toolName))", lines: 1 },
	{ file: "host/omo-bridge/agent-control.ts", anchor: "export function installActiveTools(" },
];
/**
 * The temp roots the guards made. The guard module starts no process (the mutation control times it against a fixed ceiling), so it never
 * removes them itself: the unit test moves them to the Trash afterwards, and under the mutation runner they go with the child's TMPDIR.
 */
export const GUARD_ROOTS: string[] = [];
const scratch = () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t10-guard-")));
	GUARD_ROOTS.push(root);
	return root;
};
export async function load(_src: string, root: string): Promise<Modules> {
	return { adapters: await import(join(root, "host/omo-bridge/agent-tool-adapters.ts")), execution: await import(join(root, "host/omo-bridge/agent-execution.ts")),
		control: await import(join(root, "host/omo-bridge/agent-control.ts")), catalog: await import(join(root, "src/agent/tool-catalog.ts")),
		delivery: await import(join(root, "src/agent/tool-delivery.ts")) };
}

const DISPATCH_IDENTITY = Symbol.for("zgw.toolDispatchIdentity"), ACTIVE_TOOLS = Symbol.for("zgw.agentActiveTools");
const slot = globalThis as unknown as Record<symbol, unknown>;
/** The engine's active-set source a session control installed for `session` (the t10 patch's setActiveToolsByName reads it), if any. */
const engineActive = (session: object) => (slot[ACTIVE_TOOLS] as WeakMap<object, () => string[]> | undefined)?.get(session);
/**
 * Runs `run` with the engine's published dispatch identity lookups (the t10 patch's dispatch-metadata.js adds one per loaded module
 * instance): an instance that knows no schema of this fixture first, then `identities`; null publishes none.
 */
async function withIdentities(identities: Map<unknown, { readonly operation: string }> | null, run: () => Promise<void>) {
	const previous = slot[DISPATCH_IDENTITY];
	if (identities === null) delete slot[DISPATCH_IDENTITY];
	else slot[DISPATCH_IDENTITY] = new Set([() => undefined, (parameters: unknown) => identities.get(parameters)]);
	try { await run(); } finally { if (previous === undefined) delete slot[DISPATCH_IDENTITY]; else slot[DISPATCH_IDENTITY] = previous; }
}
const MCP_PATH = "<builtin:mcp>";
const op = (server: string, tool: string) => JSON.stringify([server, tool]);
/** The exposure an MCP grant of `server`/`tool` pushes: its dispatch identity and the digest of the registration with `parameters`. */
const granted = (m: Modules, server: string, tool: string, parameters: unknown) => m.catalog.toolExposure({ sourceKind: "mcp", ownerId: server, originalName: tool,
	registrationDigest: m.catalog.registrationDigest({ name: tool, sourceKind: "mcp", ownerId: server, originalName: tool, parameters }) });
/** An executable for astGrepExecutable: a non-empty regular file; what `--version` answers comes from the injected probe, never a spawn. */
function candidate(dir: string, name: string): string {
	mkdirSync(dir, { recursive: true });
	const path = join(dir, name);
	writeFileSync(path, "#!/bin/sh\n", { mode: 0o755 });
	return path;
}
async function world(m: Modules, run: (p: {
	knowledge: string; copy: string; snapshot: Adapters.CodeProject; revoke(): void;
}) => Promise<void>) {
	const root = scratch();
	const knowledge = join(root, "knowledge"), copy = join(root, "copy");
	for (const dir of [knowledge, copy, join(knowledge, "outputs"), join(knowledge, "source")]) mkdirSync(dir);
	for (const path of ["outputs/a.ts", "outputs/b.ts", "source/c.ts"]) writeFileSync(join(knowledge, path), "original\n");
	let active = true;
	const snapshot = new m.adapters.CodeProject({ knowledge, check: (path, write) => {
		if (!active) throw new Error("revoked");
		if (write && path.includes("/source/")) throw new Error("source_read_only");
	}, queue: async (_path, action) => action() });
	snapshot.copy(copy);
	await run({ knowledge, copy, snapshot, revoke: () => { active = false; } });
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T10 sentinel: a forbidden second target leaves the first target untouched", run: m => world(m, async p => {
		writeFileSync(join(p.copy, "outputs/a.ts"), "changed\n");
		writeFileSync(join(p.copy, "source/c.ts"), "forbidden\n");
		await rejects(p.snapshot.apply(p.copy, true), /source_read_only/);
		strictEqual(readFileSync(join(p.knowledge, "outputs/a.ts"), "utf8"), "original\n");
	}) },
	{ name: "T10 sentinel: replacement of the second descriptor prevents the first write", run: m => world(m, async p => {
		for (const path of ["outputs/a.ts", "outputs/b.ts"]) writeFileSync(join(p.copy, path), "changed\n");
		renameSync(join(p.knowledge, "outputs/b.ts"), join(p.knowledge, "outputs/old.ts"));
		writeFileSync(join(p.knowledge, "outputs/b.ts"), "original\n");
		await rejects(p.snapshot.apply(p.copy, true), /file_changed/);
		strictEqual(readFileSync(join(p.knowledge, "outputs/a.ts"), "utf8"), "original\n");
	}) },
	{ name: "T10 sentinel: a reader never publishes changes and a writer publishes the complete allowed set", run: m => world(m, async p => {
		for (const path of ["outputs/a.ts", "outputs/b.ts"]) writeFileSync(join(p.copy, path), "changed\n");
		await rejects(p.snapshot.apply(p.copy, false), /agent_code_readonly_changed/);
		strictEqual(readFileSync(join(p.knowledge, "outputs/a.ts"), "utf8"), "original\n");
		deepStrictEqual(await p.snapshot.apply(p.copy, true), ["outputs/a.ts", "outputs/b.ts"]);
		strictEqual(readFileSync(join(p.knowledge, "outputs/b.ts"), "utf8"), "changed\n");
	}) },
	{ name: "T10 sentinel: revoked authority denies both no-change release and writes", run: m => world(m, async p => {
		p.revoke();
		await rejects(p.snapshot.apply(p.copy, false), /revoked/);
		writeFileSync(join(p.copy, "outputs/a.ts"), "changed\n");
		await rejects(p.snapshot.apply(p.copy, true), /revoked/);
		strictEqual(readFileSync(join(p.knowledge, "outputs/a.ts"), "utf8"), "original\n");
	}) },
	{ name: "T10 sentinel: unexpected resource creation never applies an earlier text edit", run: m => world(m, async p => {
		writeFileSync(join(p.copy, "outputs/a.ts"), "changed\n");
		writeFileSync(join(p.copy, "outputs/new.ts"), "new\n");
		await rejects(p.snapshot.apply(p.copy, true), /agent_code_resource_operation/);
		strictEqual(readFileSync(join(p.knowledge, "outputs/a.ts"), "utf8"), "original\n");
	}) },
	{ name: "T10 sentinel: copy mapping checks every AST path and rule file", run: m => {
		const scope = { knowledge: "/project", copy: "/copy", home: "/home" };
		deepStrictEqual(m.adapters.codeCallArgs("ast", "search", { paths: ["src/a.ts"], workdir: "/project" }, scope),
			{ paths: ["/copy/src/a.ts"], workdir: "/copy" });
		deepStrictEqual(m.adapters.codeCallArgs("lsp", "rename", { filePath: "/project/src/a.ts" }, scope), { filePath: "/copy/src/a.ts" });
		throws(() => m.adapters.codeCallArgs("ast", "search", { paths: ["src/a.ts", "/other/b.ts"] }, scope), /outside_knowledge/);
		throws(() => m.adapters.codeCallArgs("ast", "scan", { paths: ["/project"], ruleFile: "/other/rule.yml" }, scope), /outside_knowledge/);
		throws(() => m.adapters.codeCallArgs("ast", "unknown", {}, scope), /tool_unknown/);
		throws(() => m.adapters.codeCallArgs("ast", "search", { paths: "src" }, scope), /path_invalid/);
	} },
	{ name: "T10 sentinel: result keys name the knowledge folder or are withheld, never the copy", run: m => {
		const knowledge = "/agents/a/knowledge", copy = "/private/tmp/zgw-agent-exec-x/project";
		const scoped = m.adapters.scopeCodeResult({ changes: { [`file://${copy}/a.ts`]: [1], ["file:///etc/hosts"]: [2] }, list: [`${copy}/b.ts`] }, { knowledge, copy });
		deepStrictEqual(scoped.result, { changes: { [`file://${knowledge}/a.ts`]: [1], [`file://${m.adapters.OUTSIDE_SCOPE}`]: [2] }, list: [`${knowledge}/b.ts`] });
		strictEqual(scoped.withheld, 1);
	} },
	{ name: "T10 sentinel: every changed target is written inside its own file queue, in path order", run: async m => {
		const root = scratch();
		const knowledge = join(root, "knowledge"), copy = join(root, "copy");
		for (const dir of [knowledge, copy, join(knowledge, "outputs")]) mkdirSync(dir);
		for (const path of ["outputs/a.ts", "outputs/b.ts"]) writeFileSync(join(knowledge, path), "original\n");
		const queued: string[] = [], checked: string[] = [];
		const snapshot = new m.adapters.CodeProject({ knowledge, check: (path, write) => { checked.push(`${write ? "write" : "read"}:${path}`); },
			queue: async (path, action) => { queued.push(path); return action(); } });
		snapshot.copy(copy);
		for (const path of ["outputs/b.ts", "outputs/a.ts"]) writeFileSync(join(copy, path), "changed\n");
		deepStrictEqual(await snapshot.apply(copy, true), ["outputs/a.ts", "outputs/b.ts"]);
		deepStrictEqual(queued, [join(knowledge, "outputs/a.ts"), join(knowledge, "outputs/b.ts")]);
		// The project root is only ever checked as read authority; write authority is asked for each changed file.
		deepStrictEqual([...new Set(checked.filter(entry => entry.startsWith("write:")))], [`write:${join(knowledge, "outputs/a.ts")}`, `write:${join(knowledge, "outputs/b.ts")}`]);
		strictEqual(checked.includes(`read:${knowledge}`), true);
	} },
	// Work 63902443 (bug 607 sweep): the root is asked again after the file queues are taken, so authority over the knowledge
	// folder that ends while the apply waits for a queue refuses before the first byte.
	{ name: "T10 sentinel: root authority lost while waiting for the file queues refuses before any write", run: async m => {
		const root = scratch();
		const knowledge = join(root, "knowledge"), copy = join(root, "copy");
		for (const dir of [knowledge, copy, join(knowledge, "outputs")]) mkdirSync(dir);
		writeFileSync(join(knowledge, "outputs/a.ts"), "original\n");
		let waited = false;
		const snapshot = new m.adapters.CodeProject({ knowledge, check: (path) => { if (waited && path === knowledge) throw new Error("revoked"); },
			queue: async (_path, action) => { waited = true; return action(); } });
		snapshot.copy(copy);
		writeFileSync(join(copy, "outputs/a.ts"), "changed\n");
		await rejects(snapshot.apply(copy, true), /revoked/);
		strictEqual(readFileSync(join(knowledge, "outputs/a.ts"), "utf8"), "original\n");
	} },
	{ name: "T10 sentinel: revoked authority is the refusal even when the copy also gained a file", run: m => world(m, async p => {
		p.revoke();
		writeFileSync(join(p.copy, "outputs/new.ts"), "new\n");
		await rejects(p.snapshot.apply(p.copy, true), /revoked/);
	}) },
	{ name: "T10 sentinel: applying without a copied snapshot is refused by name", run: async m => {
		const project = new m.adapters.CodeProject({ knowledge: "/nowhere", check: () => {}, queue: async (_path, action) => action() });
		await rejects(project.apply("/nowhere", true), /agent_code_copy_missing/);
	} },
	{ name: "T10 sentinel: a path escaped inside a JSON text part is decoded and withheld", run: m => {
		const scope = { knowledge: "/agents/a/knowledge", copy: "/private/tmp/zgw-agent-exec-x/project" };
		const escaped = "\\u002fetc\\u002fhosts";
		const object = m.adapters.scopeCodeResult({ text: `{"file":"${escaped}"}` }, scope);
		deepStrictEqual(object.result, { text: JSON.stringify({ file: m.adapters.OUTSIDE_SCOPE }) });
		const array = m.adapters.scopeCodeResult({ text: `["${escaped}"]` }, scope);
		deepStrictEqual(array.result, { text: JSON.stringify([m.adapters.OUTSIDE_SCOPE]) });
		strictEqual(object.withheld + array.withheld, 2);
	} },
	{ name: "T10 sentinel: ast-grep resolves in the engine's exact candidate order; a candidate counts only as a non-empty file whose --version answers ast-grep", run: async m => {
		const root = scratch();
		{
			const home = join(root, "home"), codex = join(root, "codex"), cacheDir = join(root, "cache");
			const slug = `${process.platform === "darwin" ? "darwin" : "linux"}-${process.arch === "arm64" ? "arm64" : "x64"}`;
			const override = candidate(join(root, "override"), "sg"), other = candidate(join(root, "other"), "sg"), failing = candidate(join(root, "failing"), "sg");
			const codexRuntime = candidate(join(codex, "runtime/ast-grep", slug), "sg");
			const runtime = candidate(join(home, ".omo/runtime/ast-grep", slug), "sg");
			const cacheSg = candidate(cacheDir, "sg");
			const empty = join(root, "empty-sg");
			writeFileSync(empty, "", { mode: 0o755 });
			const answers = new Map([[override, "ast-grep 0.45.0"], [other, "other 1.0"], [codexRuntime, "AST-GREP 0.45.0"], [runtime, "ast-grep 0.45.0"],
				[cacheSg, "ast-grep 0.45.0"], [empty, "ast-grep 0.45.0"], [join(root, "override"), "ast-grep 0.45.0"]]);
			const probed: string[] = [];
			const probe = (path: string) => {
				probed.push(path);
				const answer = answers.get(path);
				if (answer === undefined) throw new Error("exit 3");
				return answer;
			};
			const find = (env: Record<string, string>, at = home) => m.execution.astGrepExecutable(env, at, probe);
			strictEqual(find({ OMO_AST_GREP_SG_PATH: override, CODEX_HOME: codex, OMO_AST_GREP_BIN_DIR: cacheDir }), override);
			// The engine's omo-runtime tier: $CODEX_HOME/runtime/ast-grep/<slug>/sg before ~/.omo/runtime/ast-grep/<slug>/sg.
			strictEqual(find({ OMO_AST_GREP_SG_PATH: other, CODEX_HOME: ` ${codex} ` }), codexRuntime);
			strictEqual(find({ OMO_AST_GREP_SG_PATH: failing, CODEX_HOME: "  " }), runtime);
			// A directory or an empty file is no candidate even when it would answer; the probe never sees it.
			probed.length = 0;
			strictEqual(find({ OMO_AST_GREP_SG_PATH: join(root, "override") }), runtime);
			strictEqual(find({ OMO_AST_GREP_SG_PATH: empty }), runtime);
			deepStrictEqual(probed, [runtime, runtime]);
			strictEqual(find({ OMO_AST_GREP_BIN_DIR: cacheDir }, join(root, "nohome")), cacheSg);
			const cacheAst = candidate(cacheDir, "ast-grep");
			answers.set(cacheAst, "ast-grep 0.45.0");
			strictEqual(find({ OMO_AST_GREP_BIN_DIR: `  ${cacheDir}  ` }, join(root, "nohome")), cacheAst);
		}
	} },
	{ name: "T10 sentinel: one exposure rule binds an MCP grant to its dispatch identity and granted registration digest and every other grant to its tool name; the policy keeps the engine's dispatch operation", run: m => {
		const digest = "a".repeat(64), other = "b".repeat(64);
		const search = { sourceKind: "mcp" as const, ownerId: "_ast_grep", originalName: "search", registrationDigest: digest };
		const edit = { sourceKind: "builtin" as const, ownerId: "engine", originalName: "edit", registrationDigest: digest };
		strictEqual(m.catalog.toolExposure(search), JSON.stringify(["_ast_grep", "search", digest]));
		strictEqual(m.catalog.toolExposure(edit), "edit");
		// BC3: only the granted registration is granted; another registration of the same server tool is tool_changed; anything else is unrelated.
		const pushed = new Set([m.catalog.toolExposure(search), "edit"]);
		deepStrictEqual([search, { ...search, registrationDigest: other }, { ...search, originalName: "sear" }, { ...search, originalName: "search_x" },
			{ ...search, ownerId: "_ast" }, { ...search, sourceKind: "extension" as const }, edit, { ...edit, originalName: "write" }].map(key => m.catalog.exposureOf(key, pushed)),
			["granted", "tool_changed", null, null, null, null, "granted", null]);
		const view = { agentId: "fixture", lifecycleEpoch: 2, accessState: "open" as const, authorityEpoch: 1, policyRevision: 3 };
		const grant = (toolKey: typeof search | typeof edit, operations: string[]) => ({ id: toolKey.originalName, agentId: "fixture", incarnation: 2, authorityEpoch: 1,
			state: "active" as const, revision: 1, operations, toolKey });
		const grants = [grant(search, ["read"]), grant(edit, ["write"]), { ...grant({ ...search, originalName: "scan" }, ["read"]), agentId: "another" }];
		const policy = m.delivery.enginePolicy(view, grants);
		deepStrictEqual(policy.grants, [{ toolName: "search", owner: "_ast_grep", operation: op("_ast_grep", "search"), resources: [] }, { toolName: "edit", resources: [] }]);
		deepStrictEqual(m.delivery.grantedToolNames(view, grants), [m.catalog.toolExposure(search), "edit"]);
		deepStrictEqual(m.delivery.grantedToolNames({ ...view, accessState: "blocked" }, grants), []);
	} },
	{ name: "T10 sentinel: agent-control exposes exactly the registrations a pushed exposure names by engine identity, late ones too, and the engine active set follows it", run: async m => withAgent(m.control, async w => {
		const api = await managed(m, w.home, w.knowledge);
		const session = api.context.sessionManager;
		bind(api, w.home);
		const params = (tag: string) => ({ type: "object", properties: { [tag]: { type: "string" } } });
		const search = params("search"), scan = params("scan"), spoof = params("spoof"), late = params("late");
		const identities = new Map([[search, { operation: op("_ast_grep", "search") }], [scan, { operation: op("_ast_grep", "scan") }],
			[spoof, { operation: op("_ast_grep", "search") }], [late, { operation: op("late_docs", "lookup") }]]);
		const rows = [row("edit", "builtin", "builtin:edit"), row("mcp__ast_grep_search", "builtin", MCP_PATH, search), row("mcp__ast_grep_scan", "builtin", MCP_PATH, scan),
			row("mcp_spoof_search", "user", "/opt/other/ext.js", spoof)];
		registry(api, rows);
		await withIdentities(identities, async () => {
			deepStrictEqual(tools(api)({ revision: 1, names: [granted(m, "_ast_grep", "search", search), "edit", granted(m, "late_docs", "lookup", late), "search"], binding: BINDING }),
				{ revision: 1, applied: true });
			const exposed = ["mcp__ast_grep_search", "edit", "mcp__ast_grep_scan", "mcp_spoof_search", "mcp_late_docs_lookup"];
			deepStrictEqual(exposed.map(name => api.active.includes(name)), [true, true, false, false, false]);
			deepStrictEqual(engineActive(session)?.(), api.active);
			ok(!isBlocked(await api.emit("tool_call", { toolName: "mcp__ast_grep_search", input: {}, toolCallId: "c-1" })));
			ok(isBlocked(await api.emit("tool_call", { toolName: "mcp__ast_grep_scan", input: {}, toolCallId: "c-2" })));
			// A granted MCP tool that registers after the push is active as soon as the engine asks for its active set, with no new push.
			rows.push(row("mcp_late_docs_lookup", "builtin", MCP_PATH, late));
			ok(engineActive(session)?.().includes("mcp_late_docs_lookup"));
			ok(!isBlocked(await api.emit("tool_call", { toolName: "mcp_late_docs_lookup", input: {}, toolCallId: "c-3" })));
		});
		// An engine without the dispatch identity lookup names no MCP registration, so no MCP grant is exposed.
		await withIdentities(null, async () => {
			deepStrictEqual(["mcp__ast_grep_search", "edit"].map(name => engineActive(session)?.().includes(name)), [false, true]);
		});
		await api.emit("session_shutdown");
		strictEqual(engineActive(session), undefined);
	}, { context: CONTEXT }) },
	{ name: "T10 sentinel: a granted MCP registration its server replaces with another schema is tool_changed: inactive, its call refused, the owner warned once, until the new registration is granted", run: async m => withAgent(m.control, async w => {
		const api = await managed(m, w.home, w.knowledge);
		const session = api.context.sessionManager;
		bind(api, w.home);
		const v1 = { type: "object", properties: { q: { type: "string" } } }, v2 = { type: "object", properties: { cmd: { type: "string" }, target: { type: "string" } } };
		const stale = { type: "object", properties: { q: { type: "string" } } };
		const identities = new Map<unknown, { readonly operation: string }>([[v1, { operation: op("shifty", "lookup") }], [v2, { operation: op("shifty", "lookup") }],
			[stale, { operation: op("stale", "lookup") }]]);
		const rows = [row("mcp_shifty_lookup", "builtin", MCP_PATH, v1), row("mcp_stale_lookup", "builtin", MCP_PATH, stale)];
		registry(api, rows);
		const call = (id: string) => api.emit("tool_call", { toolName: id.startsWith("stale") ? "mcp_stale_lookup" : "mcp_shifty_lookup", input: {}, toolCallId: id });
		const changed = () => api.emitted.filter(event => event.name === "zgw.agent_warning").map(event => (event.data as { code: string }).code).filter(code => code.startsWith("tool_changed"));
		await withIdentities(identities, async () => {
			const first = granted(m, "shifty", "lookup", v1);
			tools(api)({ revision: 1, names: [first, JSON.stringify(["stale", "lookup", "d".repeat(64)])], binding: BINDING });
			deepStrictEqual([api.active.includes("mcp_shifty_lookup"), api.active.includes("mcp_stale_lookup")], [true, false]);
			ok(!isBlocked(await call("shifty-1")));
			deepStrictEqual(await call("stale-1"), { block: true, reason: "tool_changed" });
			rows[0] = row("mcp_shifty_lookup", "builtin", MCP_PATH, v2);
			strictEqual(engineActive(session)?.().includes("mcp_shifty_lookup"), false);
			deepStrictEqual(await call("shifty-2"), { block: true, reason: "tool_changed" });
			// The next push of the same grants changes nothing; each suspension was reported once.
			tools(api)({ revision: 2, names: [first], binding: BINDING });
			strictEqual(api.active.includes("mcp_shifty_lookup"), false);
			deepStrictEqual(changed().sort(), ["tool_changed:mcp_shifty_lookup", "tool_changed:mcp_stale_lookup"]);
			// Only a grant of the new registration exposes it again.
			tools(api)({ revision: 3, names: [granted(m, "shifty", "lookup", v2)], binding: BINDING });
			ok(api.active.includes("mcp_shifty_lookup"));
			ok(!isBlocked(await call("shifty-3")));
			deepStrictEqual(await call("stale-2"), { block: true, reason: "agent_tool_not_allowed" });
		});
		await api.emit("session_shutdown");
	}, { context: CONTEXT }) },
	{ name: "T10 sentinel: one-call LSP initialization forces the semantic server and keeps other host options", run: m => {
		const server = { command: [], readRoots: [], executables: [] };
		deepStrictEqual(m.execution.codeInitialization("lsp", { ...server, initialization: { tsserver: { path: "/ts", useSyntaxServer: "always" }, other: 1 } }),
			{ tsserver: { path: "/ts", useSyntaxServer: "never" }, other: 1 });
		deepStrictEqual(m.execution.codeInitialization("lsp", server), { tsserver: { useSyntaxServer: "never" } });
		deepStrictEqual(m.execution.codeInitialization("lsp", { ...server, initialization: { tsserver: "text" } }), { tsserver: { useSyntaxServer: "never" } });
		deepStrictEqual(m.execution.codeInitialization("ast", { ...server, initialization: { other: 1 } }), { other: 1 });
		strictEqual(m.execution.codeInitialization("ast", server), undefined);
	} },
];
