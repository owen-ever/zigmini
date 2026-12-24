import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 7: a managed agent's shell, monitor and raw RPC bash run only in the restricted executor the gateway
// registers for its session (an OS-restricted launch in an owned scratch root with a constant environment, released when the
// command ended), and its eval runs only in the QuickJS isolate within the engine's default limits. The guards run the patched
// dispatch.ts and eval-tool.ts. The shell tool, the terminal spawn, the session's raw bash and the eval cell runner import the
// patched dispatch.ts or eval-tool.ts from another folder, which the one-folder placement of test/fixtures/engine-source.ts
// cannot provide, so GUARDS checks their wiring in the patched text.
const NAME = "agent-isolation-t07";
const PERMISSION = "packages/coding-agent/src/core/extensions/builtin/permission-system";
const DISPATCH = `${PERMISSION}/dispatch.ts`;
const CODEMODE_TOOL = "packages/senpi-codemode/src/tool";
const EVAL_TOOL = `${CODEMODE_TOOL}/eval-tool.ts`;
const RUN_CELL = `${CODEMODE_TOOL}/run-eval-cell.ts`;
const SESSION = "packages/coding-agent/src/core/agent-session.ts";
const SHELL_TOOL = "packages/coding-agent/src/core/tools/bash.ts";
const TERMINAL = "packages/coding-agent/src/core/extensions/builtin/terminal/tools";
const SPAWN = `${TERMINAL}/spawn.ts`;
const PTY_BASH = `${TERMINAL}/bash.ts`;
const MONITOR = `${TERMINAL}/monitor.ts`;
const TARGETS = [SESSION, DISPATCH, SPAWN, PTY_BASH, MONITOR, SHELL_TOOL, EVAL_TOOL, RUN_CELL];
const REGISTRY = Symbol.for("senpi.restrictedExecution");

type Loose = Record<string, unknown>;
interface Executor {
	prepare(request: unknown): Promise<unknown>;
}
interface Launch {
	readonly shell: string;
	readonly args: readonly string[];
	readonly cwd: string;
	readonly env: Readonly<Record<string, string>>;
}
interface Dispatch {
	restrictedExecutor(session: unknown): Executor | undefined;
	prepareRestrictedLaunch(executor: Executor, request: { kind: string; signal?: AbortSignal }): Promise<Launch>;
	requireExternalPermissionAuthority(session: object, constraint: unknown): void;
	registerExternalPermissionAuthority(session: object, authority: unknown): () => void;
	createPolicyPermissionAuthority(policy: unknown): unknown;
}
interface Sandbox {
	readonly enabled: boolean;
	readonly memoryMb: number;
	readonly timeoutSeconds: number;
}
interface EvalTool {
	enforceAgentIsolation(request: Loose, ctx: unknown, params?: unknown): Loose;
	agentSandboxLimits<S extends Sandbox>(sandbox: S, ctx: unknown): S;
	readonly AGENT_SANDBOX_LIMITS: { readonly memoryMb: number; readonly timeoutSeconds: number };
}
export interface Modules {
	readonly dispatch: Loose;
	readonly evalTool: Loose;
	readonly isolateError: unknown;
	readonly read: (path: string) => string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const dispatch = (await importPlaced(source, [DISPATCH]))[DISPATCH]!;
	const evalTool = (await importPlaced(source, [EVAL_TOOL]))[EVAL_TOOL]!;
	// The placed eval-tool.ts imports this unpatched sibling from its original folder: the same module instance.
	const evalRequest = (await import(join(source.tree, CODEMODE_TOOL, "eval-request.ts"))) as Loose;
	return { dispatch, evalTool, isolateError: evalRequest.EvalIsolateInvalidError, read: source.read, targets: source.targets };
}

/** The named exports as functions; a missing one fails the guard (the engine without the patch has none of the new ones). */
function exportsOf<T>(module: Loose, names: readonly string[]): T {
	for (const name of names) ok(typeof module[name] === "function", `engine source export missing: ${name}`);
	return module as unknown as T;
}
const dispatchOf = (m: Modules) => exportsOf<Dispatch>(m.dispatch, ["restrictedExecutor", "prepareRestrictedLaunch",
	"requireExternalPermissionAuthority", "registerExternalPermissionAuthority", "createPolicyPermissionAuthority"]);
const evalOf = (m: Modules) => exportsOf<EvalTool>(m.evalTool, ["enforceAgentIsolation", "agentSandboxLimits"]);
/** The process-wide executor table the gateway's agent extension writes (src/engine/restricted-execution.ts). */
const registry = () => {
	const table: unknown = Reflect.get(globalThis, REGISTRY);
	ok(table instanceof WeakMap, "restricted execution registry missing");
	return table as WeakMap<object, Executor>;
};
const MANAGED = { role: "agent", agentId: "a", convId: "c" };
const governedCtx = (d: Dispatch) => {
	const ctx = { sessionManager: {} };
	d.registerExternalPermissionAuthority(ctx.sessionManager, d.createPolicyPermissionAuthority({ revision: 1, grants: [] }));
	return ctx;
};
const JS = { language: "js", code: "1 + 1", summary: "sum" };

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an ordinary session has no executor; a managed one without an executor refuses every launch; a registered one is used",
		async run(m) {
			const d = dispatchOf(m);
			strictEqual(d.restrictedExecutor(undefined), undefined);
			strictEqual(d.restrictedExecutor(null), undefined);
			strictEqual(d.restrictedExecutor({}), undefined);
			// A host-pushed policy alone (no managed marker) keeps the session ordinary: the managed marker of todo 2 decides.
			const policied = {};
			d.registerExternalPermissionAuthority(policied, d.createPolicyPermissionAuthority({ revision: 1, grants: [] }));
			strictEqual(d.restrictedExecutor(policied), undefined);
			const governed = {};
			d.requireExternalPermissionAuthority(governed, MANAGED);
			const refusing = d.restrictedExecutor(governed);
			ok(refusing !== undefined);
			await rejects(refusing.prepare({ kind: "bash" }), /^Error: agent_exec_restricted_unavailable$/);
			const registered = {};
			const executor: Executor = { prepare: async () => ({}) };
			registry().set(registered, executor);
			strictEqual(d.restrictedExecutor(registered), executor);
			d.requireExternalPermissionAuthority(registered, MANAGED);
			strictEqual(d.restrictedExecutor(registered), executor);
		},
	},
	{
		name: "a prepared launch refuses an aborted request before prepare, an incomplete launch (released) and an abort during prepare (released)",
		async run(m) {
			const d = dispatchOf(m);
			let prepared = 0;
			const released: unknown[] = [];
			const good = () => ({ shell: "/usr/bin/env", args: ["-i", "-c"], cwd: "/private/tmp/zgw-agent-exec-x", env: { HOME: "/private/tmp/zgw-agent-exec-x" },
				release: async (outcome: unknown) => { released.push(outcome); return { note: "" }; } });
			const executor = (make: () => unknown, during?: () => void): Executor => ({ prepare: async () => { prepared++; during?.(); return make(); } });
			await rejects(d.prepareRestrictedLaunch(executor(good), { kind: "bash", signal: AbortSignal.abort() }), /^Error: agent_exec_aborted$/);
			strictEqual(prepared, 0);
			const launch = await d.prepareRestrictedLaunch(executor(good), { kind: "bash" });
			deepStrictEqual([launch.shell, launch.cwd, prepared, released], ["/usr/bin/env", "/private/tmp/zgw-agent-exec-x", 1, []]);
			// The executor gets the kind and the caller's signal (it stops a copy when the call is aborted), and no signal when there is none.
			const asked: unknown[] = [];
			const recording: Executor = { prepare: async (request) => { asked.push(request); return good(); } };
			const signal = new AbortController().signal;
			await d.prepareRestrictedLaunch(recording, { kind: "monitor", signal });
			await d.prepareRestrictedLaunch(recording, { kind: "rpc" });
			deepStrictEqual(asked, [{ kind: "monitor", signal }, { kind: "rpc" }]);
			ok((asked[0] as { signal: unknown }).signal === signal);
			for (const broken of [{ shell: "env" }, { shell: "" }, { shell: "/bin/\0sh" }, { args: "-c" }, { args: ["-i", 1] }, { args: ["a\0b"] },
				{ args: [""] }, { cwd: "tmp" }, { cwd: "" }, { env: { HOME: 1 } }, { env: null }]) {
				released.length = 0;
				await rejects(d.prepareRestrictedLaunch(executor(() => ({ ...good(), ...broken })), { kind: "bash" }), /^Error: agent_exec_launch_invalid$/, JSON.stringify(broken));
				deepStrictEqual(released, [{ exitCode: null }], JSON.stringify(broken));
			}
			await rejects(d.prepareRestrictedLaunch(executor(() => ({ ...good(), release: undefined })), { kind: "bash" }), /^Error: agent_exec_launch_invalid$/);
			await rejects(d.prepareRestrictedLaunch(executor(() => null), { kind: "bash" }), /^Error: agent_exec_launch_invalid$/);
			await rejects(d.prepareRestrictedLaunch(executor(() => "launch"), { kind: "bash" }), /^Error: agent_exec_launch_invalid$/);
			released.length = 0;
			const control = new AbortController();
			await rejects(d.prepareRestrictedLaunch(executor(good, () => control.abort()), { kind: "monitor", signal: control.signal }), /^Error: agent_exec_aborted$/);
			deepStrictEqual(released, [{ exitCode: null }]);
		},
	},
	{
		name: "a governed session's explicit isolate: false is refused, never rewritten; isolate: true and no isolate still run in the isolate",
		run(m) {
			const d = dispatchOf(m);
			const e = evalOf(m);
			const governed = governedCtx(d);
			const isolateError = m.isolateError as new (...args: never[]) => Error;
			throws(() => e.enforceAgentIsolation(JS, governed, { ...JS, isolate: false }), (error: unknown) =>
				error instanceof isolateError && error.message === "eval_isolate_invalid: agent_eval_isolate_required: registered agents cannot turn the QuickJS isolate off");
			deepStrictEqual(e.enforceAgentIsolation(JS, governed, { ...JS, isolate: true }), { ...JS, isolate: true });
			deepStrictEqual(e.enforceAgentIsolation(JS, governed, JS), { ...JS, isolate: true });
			deepStrictEqual(e.enforceAgentIsolation(JS, governed, null), { ...JS, isolate: true });
			// A control request (peek, stop, list) never runs code, so its raw params are not judged.
			const peek = { action: "peek", cell_id: "cell-1" };
			strictEqual(e.enforceAgentIsolation(peek, governed, { ...peek, isolate: false }), peek);
		},
	},
	{
		name: "a governed session's QuickJS limits are switched on and never above 64 MiB and 300 s; lower limits stay",
		run(m) {
			const d = dispatchOf(m);
			const e = evalOf(m);
			const governed = governedCtx(d);
			deepStrictEqual(e.AGENT_SANDBOX_LIMITS, { memoryMb: 64, timeoutSeconds: 300 });
			deepStrictEqual(e.agentSandboxLimits({ enabled: false, memoryMb: 512, timeoutSeconds: 3600 }, governed), { enabled: true, memoryMb: 64, timeoutSeconds: 300 });
			deepStrictEqual(e.agentSandboxLimits({ enabled: true, memoryMb: 64, timeoutSeconds: 300 }, governed), { enabled: true, memoryMb: 64, timeoutSeconds: 300 });
			deepStrictEqual(e.agentSandboxLimits({ enabled: false, memoryMb: 32, timeoutSeconds: 10 }, governed), { enabled: true, memoryMb: 32, timeoutSeconds: 10 });
			deepStrictEqual(e.agentSandboxLimits({ enabled: true, memoryMb: 65, timeoutSeconds: 301 }, governed), { enabled: true, memoryMb: 64, timeoutSeconds: 300 });
			const ungoverned = { enabled: false, memoryMb: 512, timeoutSeconds: 3600 };
			strictEqual(e.agentSandboxLimits(ungoverned, { sessionManager: {} }), ungoverned);
			strictEqual(e.agentSandboxLimits(ungoverned, undefined), ungoverned);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an ungoverned session's eval request is unchanged, also with isolate: false in its params",
		run(m) {
			const enforce = m.evalTool.enforceAgentIsolation as EvalTool["enforceAgentIsolation"];
			const ungoverned = { sessionManager: {} };
			deepStrictEqual(enforce(JS, ungoverned, { ...JS, isolate: false }), JS);
			deepStrictEqual(enforce({ ...JS, language: "py" }, ungoverned, { ...JS, language: "py", isolate: false }), { ...JS, language: "py" });
			deepStrictEqual(enforce(JS, undefined, { ...JS, isolate: false }), JS);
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
		name: "the patch changes the eight files of the old patch",
		run({ targets }) {
			deepStrictEqual([...targets].sort(), [...TARGETS].sort());
		},
	},
	{
		name: "every PTY command asks for the session's executor before the configured shell, and its launch replaces shell, cwd and environment",
		run({ read }) {
			const spawn = read(SPAWN);
			const entry = between(spawn, "export async function spawnCommandSession(", "\nasync function startCommandSession(");
			before(entry, "const executor = restrictedExecutor(ctx.getSessionContext?.()?.sessionManager);", "getShellConfig(ctx.shellPath)");
			ok(entry.includes("if (executor !== undefined) return spawnRestrictedSession(ctx, request, executor);"));
			const restricted = between(spawn, "async function spawnRestrictedSession(", "/** Snapshot the human-facing exit status");
			before(restricted, 'kind: request.kind ?? "bash",', "created = await startCommandSession(ctx, request, {");
			ok(restricted.includes("if (request.signal?.aborted) throw new Error(\"agent_exec_aborted\");"));
			ok(restricted.includes("args: [...launch.args, request.command],\n\t\t\tcwd: launch.cwd,\n\t\t\tenv: { ...launch.env },"));
			ok(restricted.includes("} catch (error) {\n\t\tawait launch.release({ exitCode: null });\n\t\tthrow error;"));
			ok(restricted.includes(".then(() => launch.release({ exitCode: runtime.exitResult?.exitCode ?? null }));"));
			// The restricted launch keeps upstream's spawn record and launch barrier: both run in startCommandSession.
			const start = between(spawn, "\nasync function startCommandSession(", "async function spawnRestrictedSession(");
			ok(start.includes("await ctx.launchBarrier?.admit({") && start.includes("attestSessionSpawn(request.sessionId, session.pid)"));
		},
	},
	{
		name: "the PTY bash, its background run and a command monitor name their launch kind; a foreground run waits for the release",
		run({ read }) {
			const bash = read(PTY_BASH);
			const foreground = between(bash, "async function runForeground(", "async function runBackground(");
			ok(foreground.includes("const { id, runtime, released } = await spawnReportingStall("));
			ok(foreground.includes('kind: "bash",\n\t\t\t...(signal === undefined ? {} : { signal }),'));
			before(foreground, 'if (released !== undefined && outcome === "exited") {', "if (signal?.aborted) {");
			ok(foreground.includes("const note = (await released)?.note;"));
			ok(between(bash, "async function runBackground(", "trackBackgroundSession(").includes('kind: "bash",'));
			ok(between(read(MONITOR), "const { id, runtime } = await spawnCommandSession(ctx, {", "ctx.onMonitorRearmed?.(id);").includes('kind: "monitor",'));
		},
	},
	{
		name: "the shell tool and the session's raw bash use the restricted operations of a managed session, never the caller's",
		run({ read }) {
			const tool = read(SHELL_TOOL);
			const ops = between(tool, "export function restrictedShellOperations(", "/** A tool routed to the session's device");
			before(ops, "const launch = await prepareRestrictedLaunch(executor, {", "createLocalShellOperations(kind, () => ({ shell: launch.shell, args: [...launch.args] }));");
			ok(ops.includes("await operations.exec(command, launch.cwd, { ...execOptions, env: { ...launch.env } });"));
			ok(ops.includes("const released = await launch.release({ exitCode });"));
			const definition = between(tool, "export function createShellToolDefinition(", "export function createBashToolDefinition(");
			ok(definition.includes("const restricted = restrictedExecutor(ctx?.sessionManager);"));
			ok(definition.includes('operations: restrictedShellOperations(restricted, config.name === "powershell" ? "powershell" : "bash"),'));
			const raw = between(read(SESSION), "\tasync executeBash(", "\trecordBashResult(command: string");
			ok(raw.includes("const restricted = restrictedExecutor(this.sessionManager);"));
			ok(raw.includes(': restrictedShellOperations(restricted, "rpc");'));
			before(raw, "const operations =", "const result = await executeBashWithOperations(");
			ok(between(raw, "const result = await executeBashWithOperations(", "onChunk:").includes("\t\t\t\toperations,\n"));
		},
	},
	{
		name: "eval passes its raw params to the isolation check, and an isolated cell gets the agent sandbox limits",
		run({ read }) {
			ok(read(EVAL_TOOL).includes("parseEvalRequest(params, languages, { sandbox, startedLanguages: startedLanguages() }),\n\t\t\tctx,\n\t\t\tparams,\n\t\t);"));
			ok(read(RUN_CELL).includes("sandbox: agentSandboxLimits(resolveSandbox(options.settings ?? {}), invocation.ctx),"));
		},
	},
];

const PATCH = patchFile("senpi", NAME);
// Each region is a run of added lines only, so every mutant still applies; the behavior guards run each mutated patch. The
// non-object check of restrictedExecutor is left out: a WeakMap lookup of a non-object finds nothing, so dropping it is equivalent.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\treturn restrictedExecutors.get(session) ?? (requiredAuthorities.has(session) ? REFUSING_EXECUTOR : undefined);", lines: 1 },
	// Bug 752: without this region prefix-dropped and nul-check-dropped below changed nothing.
	{ file: PATCH, anchor: "+const launchText = (value: unknown): value is string =>", lines: 2 },
	{ file: PATCH, anchor: "+function validLaunch(launch: unknown): launch is RestrictedLaunch {" },
	{ file: PATCH, anchor: "+export async function prepareRestrictedLaunch(" },
	{ file: PATCH, anchor: "+\tif (typeof params === \"object\" && params !== null && Reflect.get(params, \"isolate\") === false)", lines: 1 },
	{ file: PATCH, anchor: "+\tif (!agentAuthorityGoverns(ctx)) return sandbox;", lines: 7 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "refusal-dropped", pattern: /\? REFUSING_EXECUTOR :/g, replace: () => "? undefined :" },
	{ name: "registered-ignored", pattern: /restrictedExecutors\.get\(session\) \?\? /g, replace: () => "" },
	{ name: "min-to-max", pattern: /Math\.min\(/g, replace: () => "Math.max(" },
	{ name: "enabled-kept", pattern: /enabled: true,/g, replace: () => "enabled: sandbox.enabled," },
	{ name: "prefix-dropped", pattern: /\.startsWith\("\/"\)/g, replace: () => '.startsWith("")' },
	{ name: "nul-check-dropped", pattern: /!value\.includes\("\\0"\)/g, replace: () => "true" },
];
