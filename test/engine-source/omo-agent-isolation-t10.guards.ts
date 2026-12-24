import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile, type PatchedSource } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The omo part of agent isolation todo 10 (the senpi part is agent-isolation-t10.guards.ts). The LSP tools of a registered agent
// session never reach the shared daemon on host paths: they go to the gateway's one-call runner (Symbol.for("zgw.agentCodeExecution"))
// with an `authorize` callback built from the engine's authority (Symbol.for("zgw.agentCodeAuthority")). The runner starts
// `lsp-daemon agent-call` or `ast-grep agent-call`, which serve one call with the server the host chose. The guards run the patched
// lsp component helper and the patched lsp-core server choice; the two CLIs run main() when imported, so GUARDS checks them in the text.
const NAME = "agent-isolation-t10";
const LSP_DIR = "packages/omo-senpi/src/components/lsp";
const LSP_INDEX = `${LSP_DIR}/index.ts`;
const DAEMON_CLIENT = `${LSP_DIR}/daemon-tool-client.ts`;
const CORE = "packages/lsp-core/src";
const RESOLUTION = `${CORE}/lsp/server-resolution.ts`;
const WRAPPER = `${CORE}/lsp/client-wrapper.ts`;
const REQUEST_CONTEXT = `${CORE}/request-context.ts`;
const DAEMON_CLI = "packages/lsp-daemon/src/cli.ts";
const AST_CLI = "packages/ast-grep-mcp/src/cli.ts";
const TARGETS = [AST_CLI, WRAPPER, RESOLUTION, DAEMON_CLI, DAEMON_CLIENT, LSP_INDEX];
const AUTHORITY = Symbol.for("zgw.agentCodeAuthority");
const EXECUTION = Symbol.for("zgw.agentCodeExecution");
const EXTERNAL = Symbol.for("senpi.externalPermissionAuthority");

type Loose = Record<string, unknown>;
type Server = { id: string; command: string[]; extensions: string[]; priority: number; initialization?: Loose };
interface Resolution {
	pinAgentCodeServer(server: Server): void;
	agentCodeServerPinned(): boolean;
	findServerForExtension(ext: string, targetPath?: string): { status: string; server?: Server };
}
interface Wrapper {
	findWorkspaceRoot(filePath: string): string;
}
interface RequestContext {
	runWithRequestContext<T>(context: Loose, fn: () => T): T;
}
type RestrictedCall = (toolName: string, toolCallId: string, args: Loose, ctx: unknown, signal: AbortSignal | undefined,
	daemonCli?: () => string) => Promise<unknown> | undefined;
export interface Modules {
	/** Fresh copies of the lsp-core server choice, workspace root and request context, so one guard's pin never reaches another. */
	readonly core: () => Promise<{ readonly resolution: Loose; readonly wrapper: Loose; readonly context: RequestContext }>;
	readonly lsp: Loose;
	readonly read: (path: string) => string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source: PatchedSource = await patchedSource(src, root, "omo", NAME, options);
	const lsp = (await importPlaced(source, [LSP_INDEX, DAEMON_CLIENT]))[LSP_INDEX]!;
	const core = async () => {
		const placed = await importPlaced(source, [RESOLUTION, WRAPPER, REQUEST_CONTEXT]);
		return { resolution: placed[RESOLUTION]!, wrapper: placed[WRAPPER]!, context: placed[REQUEST_CONTEXT] as unknown as RequestContext };
	};
	return { core, lsp, read: source.read, targets: source.targets };
}

function resolutionOf(modules: { readonly resolution: Loose }): Resolution {
	for (const name of ["pinAgentCodeServer", "agentCodeServerPinned"])
		ok(typeof modules.resolution[name] === "function", `engine source export missing: ${name}`);
	return modules.resolution as unknown as Resolution;
}
function restrictedOf(m: Modules): RestrictedCall {
	ok(typeof m.lsp.agentRestrictedLspCall === "function", "engine source export missing: agentRestrictedLspCall");
	return m.lsp.agentRestrictedLspCall as RestrictedCall;
}

const SERVER: Server = { id: "typescript", command: ["/opt/ts/typescript-language-server", "--stdio"], extensions: [".ts", ".tsx"], priority: 100 };
const CLI = "/plugin/runtime/lsp-daemon/dist/cli.js";

/** A request context for `cwd` with no project or user configuration. */
const contextFor = (cwd: string): Loose => ({
	cwd, projectConfigPaths: [], userConfigPath: join(cwd, ".none"), installDecisionsPath: join(cwd, ".none-installs"),
	capabilities: { installDecisionTool: false },
});

/** A project folder whose nested package holds its own .git: an ordinary run serves that package as its workspace. */
function withProject(run: (project: string) => void): void {
	const project = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t10-omo-")));
	try {
		mkdirSync(join(project, "pkg/.git"), { recursive: true });
		writeFileSync(join(project, "pkg/a.ts"), "export const a = 1\n");
		run(project);
	} finally {
		rmSync(project, { recursive: true, force: true });
	}
}

/** Sets the engine and gateway seams for one guard and restores what was there before, whatever the guard does. */
async function withSeams(seams: { readonly authority?: unknown; readonly runs?: WeakMap<object, unknown>; readonly external?: WeakMap<object, unknown> },
	run: () => Promise<void> | void): Promise<void> {
	const holder = globalThis as unknown as Record<symbol, unknown>;
	const previous = [holder[AUTHORITY], holder[EXECUTION], holder[EXTERNAL]] as const;
	holder[AUTHORITY] = seams.authority;
	holder[EXECUTION] = seams.runs;
	holder[EXTERNAL] = seams.external ?? previous[2];
	try {
		await run();
	} finally {
		[holder[AUTHORITY], holder[EXECUTION], holder[EXTERNAL]] = previous;
	}
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a pinned agent server is the only server: its own extensions resolve without any lookup, every other one is refused",
		async run(m) {
			const resolution = resolutionOf(await m.core());
			strictEqual(resolution.agentCodeServerPinned(), false);
			resolution.pinAgentCodeServer(SERVER);
			strictEqual(resolution.agentCodeServerPinned(), true);
			// No request context is installed: the pinned branch reads no configuration, binary or TypeScript 7 lookup.
			deepStrictEqual(resolution.findServerForExtension(".ts", "/elsewhere/a.ts"), { status: "found", server: SERVER });
			deepStrictEqual(resolution.findServerForExtension(".tsx"), { status: "found", server: SERVER });
			throws(() => resolution.findServerForExtension(".py"), /agent_code_language_unavailable/);
		},
	},
	{
		name: "a pinned run serves the request folder as one workspace, never a nested .git package",
		async run(m) {
			const core = await m.core();
			const resolution = resolutionOf(core);
			const wrapper = core.wrapper as unknown as Wrapper;
			resolution.pinAgentCodeServer(SERVER);
			withProject((project) => {
				strictEqual(core.context.runWithRequestContext(contextFor(project), () => wrapper.findWorkspaceRoot(join(project, "pkg/a.ts"))), project);
			});
		},
	},
	{
		name: "an LSP call of an ordinary session is unchanged; a governed one goes only to the gateway runner, or is refused",
		async run(m) {
			const call = restrictedOf(m);
			const session = {};
			const ctx = { sessionManager: session };
			const ordinary = { restrictedExecutor: () => undefined, checkExternalToolStart: () => undefined, checkExternalToolResource: () => undefined };
			const restricted = { ...ordinary, restrictedExecutor: (s: object) => (s === session ? {} : undefined) };
			await withSeams({}, () => {
				strictEqual(call("lsp_diagnostics", "c1", {}, {}, undefined), undefined);
				strictEqual(call("lsp_diagnostics", "c1", {}, ctx, undefined), undefined);
			});
			// No authority seam but the session is governed: refused, never sent to the shared daemon.
			await withSeams({ external: new WeakMap([[session, {}]]) }, () => {
				throws(() => call("lsp_diagnostics", "c1", {}, ctx, undefined), /agent_code_restricted_unavailable/);
			});
			await withSeams({ authority: ordinary }, () => strictEqual(call("lsp_diagnostics", "c1", {}, ctx, undefined), undefined));
			await withSeams({ authority: { restrictedExecutor: () => ({}) } }, () => strictEqual(call("lsp_diagnostics", "c1", {}, ctx, undefined), undefined));
			await withSeams({ authority: restricted }, () => {
				strictEqual(call("lsp_diagnostics", "c1", {}, { sessionManager: {} }, undefined), undefined);
				throws(() => call("lsp_diagnostics", "c1", {}, ctx, undefined), /agent_code_restricted_unavailable/);
			});
			await withSeams({ authority: restricted, runs: new WeakMap([[session, "not a runner"]]) }, () => {
				throws(() => call("lsp_diagnostics", "c1", {}, ctx, undefined), /agent_code_restricted_unavailable/);
			});
		},
	},
	{
		name: "the gateway runner gets the daemon tool, the packaged CLI and an authorize that needs both the start and the path grant",
		async run(m) {
			const call = restrictedOf(m);
			const session = {};
			const seen: Loose[] = [];
			const decisions = { start: "allow", resource: "allow" };
			const authority = {
				restrictedExecutor: () => ({}),
				checkExternalToolStart: (s: object, start: Loose) => { seen.push({ check: "start", same: s === session, start }); return { action: decisions.start }; },
				checkExternalToolResource: (s: object, start: Loose, resource: string) => { seen.push({ check: "resource", same: s === session, start, resource }); return { action: decisions.resource }; },
			};
			const requests: Loose[] = [];
			const runner = async (request: Loose) => { requests.push(request); return "ran"; };
			const signal = new AbortController().signal;
			const args = { filePath: "src/a.ts" };
			await withSeams({ authority, runs: new WeakMap([[session, runner]]) }, async () => {
				strictEqual(await call("lsp_rename", "c7", args, { sessionManager: session }, signal, () => CLI), "ran");
				strictEqual(requests.length, 1);
				const request = requests[0]!;
				deepStrictEqual({ kind: request.kind, tool: request.tool, args: request.args, entry: request.entry }, { kind: "lsp", tool: "rename", args, entry: CLI });
				strictEqual(request.signal, signal);
				const authorize = request.authorize as (path: string) => void;
				authorize("/copy/src/a.ts");
				const start = { path: "tool", toolName: "lsp_rename", toolCallId: "c7", input: args };
				deepStrictEqual(seen, [{ check: "start", same: true, start }, { check: "resource", same: true, start, resource: "path:/copy/src/a.ts" }]);
				decisions.resource = "deny";
				throws(() => authorize("/copy/src/a.ts"), /agent_code_scope_denied/);
				decisions.resource = "allow";
				decisions.start = "hold";
				throws(() => authorize("/copy/src/a.ts"), /agent_code_scope_denied/);
			});
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an ordinary run still serves a nested .git package as its own workspace",
		async run(m) {
			const core = await m.core();
			const wrapper = core.wrapper as unknown as Wrapper;
			withProject((project) => {
				strictEqual(core.context.runWithRequestContext(contextFor(project), () => wrapper.findWorkspaceRoot(join(project, "pkg/a.ts"))), join(project, "pkg"));
			});
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

/** The text between `from` and the next `until` after it; a missing marker fails. */
function between(text: string, from: string, until: string): string {
	const at = text.indexOf(from);
	ok(at >= 0, `missing: ${from}`);
	const end = text.indexOf(until, at + from.length);
	ok(end >= 0, `missing after ${from}: ${until}`);
	return text.slice(at, end);
}
const before = (text: string, first: string, second: string) => {
	ok(text.includes(first), `missing: ${first}`);
	ok(text.includes(second), `missing: ${second}`);
	ok(text.indexOf(first) < text.indexOf(second), `${first} must come before ${second}`);
};

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes the six omo files of its surface; every LSP tool asks the restricted path before the shared daemon",
		run({ read, targets }) {
			deepStrictEqual([...targets].sort(), [...TARGETS].sort());
			const execute = between(read(LSP_INDEX), "function withPackagedDaemonRuntime<", "export async function handlePostEditDiagnosticsToolResult(");
			before(execute, "const restricted = agentRestrictedLspCall(tool.name, toolCallId, args, ctx, signal)", "return callPackagedDaemonTool(");
			ok(execute.includes("if (restricted !== undefined) return restricted"));
			before(read(RESOLUTION), "if (!agentCodeServer.extensions.includes(ext)) throw new Error(\"agent_code_language_unavailable\")",
				"const searchDirectory = nativeTypescriptSearchDirectory(targetPath, workingDirectory)");
		},
	},
	{
		name: "lsp-daemon and ast-grep answer one agent-call from stdin with the host's server and no daemon",
		run({ read }) {
			const daemon = read(DAEMON_CLI);
			before(daemon, "if (command === \"agent-call\") {", "if (command === \"daemon\") {");
			const call = between(daemon, "async function agentCodeCall(): Promise<void> {", "async function main(): Promise<void> {");
			before(call, "pinAgentCodeServer({", "handleLspMcpRequest({");
			ok(call.includes("projectConfigPaths: [],"));
			ok(call.includes("capabilities: { installDecisionTool: false },"));
			before(call, "stdout.write(JSON.stringify(response.result));", "await disposeDefaultLspManager();");
			const ast = read(AST_CLI);
			before(ast, "if (command === \"agent-call\") {", "if (command === \"mcp\") {");
			ok(ast.includes("{ resolveSgPath: () => request.server.command[0] },"));
			ok(ast.includes("!server.command[0].startsWith(\"/\")"));
		},
	},
];

const PATCH = patchFile("omo", NAME);
// Each region is a run of added lines only, so every mutant still applies; the behavior guards above run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+  if (agentCodeServer !== undefined) {", lines: 4 },
	{ file: PATCH, anchor: "+  const session = contextSession(ctx)", lines: 12 },
	{ file: PATCH, anchor: "+    authorize: (path: string) => {", lines: 6 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [];
