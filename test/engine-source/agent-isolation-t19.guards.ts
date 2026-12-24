import { deepStrictEqual, match, ok, rejects, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { engineSourceTree, patchedSource, patchFile, type PatchedSource } from "../fixtures/engine-source.ts";
import { fn, type Loose } from "../fixtures/engine-source-connection.ts";
import { mirrorSource, type Mirror, type Module } from "../fixtures/engine-source-mirror.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 19, the senpi part. A QuickJS cell of a registered agent may import only the SDKs a skill bound to its session
// uses: env() gives a virtual root and import() loads a pinned file by its exact specifier. No workspace scan and no write hook runs after
// such a cell. A task child of an agent that runs a peer request reads and writes that request's private outputs with its file tools, and a
// tool that runs a program itself asks for the session's restricted launch. The guards run the patched modules and real QuickJS cells.
const NAME = "agent-isolation-t19";
const CORE = "packages/coding-agent/src/core";
const DISPATCH = "core/extensions/builtin/permission-system/dispatch.ts";
const SKILL_ACCESS = "core/skill-access.ts";
const BOOTSTRAP = "core/runtime/bootstrap.ts";
const CODEMODE = "packages/senpi-codemode";
const DAG_KEY = "OMO_DAG_SDK_ROOT";
const DAG_FILE = "zgw-sdk:dag/sdk.js";
const EXECUTORS = Symbol.for("senpi.restrictedExecution"), CHILD_FILES = Symbol.for("senpi.agentChildFiles");

type Launch = (session: unknown, request: object) => Promise<Loose | undefined>;
const publishedLaunch = () => (globalThis as unknown as Record<symbol, { readonly restrictedLaunch?: Launch } | undefined>)[Symbol.for("senpi.agentLineage")]?.restrictedLaunch;
export interface Modules extends Mirror {
	readonly source: PatchedSource;
	/** The launch this instance of dispatch.ts put into the process-wide lineage; a later instance puts its own there. */
	readonly launch: Launch | undefined;
}
export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const before = publishedLaunch();
	const mirror = await mirrorSource(src, root, NAME, [DISPATCH, SKILL_ACCESS, BOOTSTRAP, "core/extensions/loader.ts", "core/settings-manager.ts"], options.without === true ? "without" : "patched");
	const launch = publishedLaunch();
	return { ...mirror, launch: launch === before ? undefined : launch, source: await patchedSource(src, root, "senpi", NAME, options) };
}

const temp = async (run: (dir: string) => Promise<void> | void): Promise<void> => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t19-source-")));
	try { await run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};
/**
 * Runs `run` with the patched codemode package beside the original. A cell loads its runtime and its worker when it starts, so the copy
 * stays until the cells have ended.
 */
async function withCodemode(m: Modules, run: (load: (path: string) => Promise<Module>) => Promise<void>): Promise<void> {
	const original = join(m.source.tree, CODEMODE, "src");
	const copy = join(m.source.tree, CODEMODE, `src-guard-${crypto.randomUUID()}`);
	try {
		cpSync(original, copy, { recursive: true });
		for (const file of readdirSync(original, { recursive: true, encoding: "utf8" }))
			if (file.endsWith(".ts")) writeFileSync(join(copy, file), m.source.read(`${CODEMODE}/src/${file}`));
		await run(async (path) => await import(join(copy, path)) as Module);
	} finally { rmSync(copy, { recursive: true, force: true }); }
}

interface Session { getSessionId(): string }
let sessions = 0;
/** A live session in the engine's lineage; `sdkRoots` are the SDK roots of its applied skill manifest. */
function live(m: Modules, sdkRoots?: readonly string[]): Session {
	const id = `t19-${++sessions}`;
	const session = { getSessionId: () => id };
	fn(m.at(DISPATCH), "registerAgentLineage")(session, { models: () => [], skillBinding: () => sdkRoots === undefined ? undefined : { sessionId: id, skills: new Map(), sdkRoots } });
	return session;
}
const govern = (m: Modules, session: object) =>
	void fn(m.at(DISPATCH), "requireExternalPermissionAuthority")(session, { role: "agent", agentId: "a", convId: "c" });
const governed = (m: Modules, sdkRoots?: readonly string[]): Session => { const session = live(m, sdkRoots); govern(m, session); return session; };
/** A task child of `parent`, bound as the engine binds it when it opens the child. */
function childOf(m: Modules, parent: Session): Session {
	const child = live(m);
	strictEqual(fn(m.at(DISPATCH), "inheritAgentAuthority")(child, parent.getSessionId()), true);
	return child;
}
/** The registry the gateway's agent extension writes (src/engine/restricted-execution.ts). */
function registry(symbol: symbol): WeakMap<object, unknown> {
	const holder = globalThis as unknown as Record<symbol, WeakMap<object, unknown> | undefined>;
	return holder[symbol] ??= new WeakMap();
}
const dagFolder = () => join(engineSourceTree("omo"), "packages/omo-senpi/plugin/runtime/dag");

type Result = { readonly ok: boolean; readonly valueRepr?: string; readonly error?: { readonly message: string } };
async function cell(load: (path: string) => Promise<Module>, code: string, options: Loose = {}): Promise<Result> {
	const execute = fn(await load("kernels/sandbox/sandbox-cell.ts"), "sandboxCellExecutor")(code, {
		sandbox: { enabled: true, memoryMb: 64, timeoutSeconds: 20 }, toolNames: () => [], executeTool: async () => { throw new Error("no tool"); }, ...options,
	}) as (run: object) => Promise<Result>;
	return await execute({ signal: new AbortController().signal, emit() {} });
}
const tryImport = (specifier: string) => `try { await import(${JSON.stringify(specifier)}); return "loaded"; } catch (error) { return String(error.message); }`;

/** One call of the eval tool in `session` on a kernel that runs host cells only; answers its text and the written-files windows it opened. */
async function evalCall(load: (path: string) => Promise<Module>, session: object, code: string, calls: unknown[] = []) {
	let windows = 0;
	const kernel = {
		queueSnapshot: () => ({ activeCellId: null, queuedCellIds: [] }), cancelQueued: () => false, interrupt: async () => ({ stateRetained: Promise.resolve(true) }),
		deliverToolReply() {}, reset: async () => {}, close: async () => {},
		async run(input: { cellId: string; onStarted?: () => void; onMessage?: (message: unknown) => void; host?: (run: object) => Promise<Result> }) {
			input.onStarted?.();
			const outcome = await input.host?.({ signal: new AbortController().signal, emit: (message: unknown) => input.onMessage?.(message) }) ?? { ok: true, valueRepr: "the host kernel" };
			return { type: "result", cellId: input.cellId, durationMs: 0, ...outcome };
		},
	};
	const { fakeExtensionContext } = await import(join(engineSourceTree("senpi"), CODEMODE, "test/eval/fakes.ts")) as { fakeExtensionContext(): Loose };
	const tool = fn(await load("tool/eval-tool.ts"), "createEvalTool")({
		enabledLanguages: { js: true, py: false, rb: false, jl: false }, kernelManager: { getKernel: async () => kernel }, cellTimeoutSeconds: 20,
		listTools: () => [{ name: "workflow", description: "" }],
		executeTool: async (name: string, args: unknown) => { calls.push([name, args]); return { content: [{ type: "text", text: "started" }], details: { run_id: "run-1" } }; },
		writtenFiles: { open: () => { windows += 1; return { ready: Promise.resolve(), recordWrite() {}, settle: async () => undefined, close() {} }; } },
	}) as { execute(...args: unknown[]): Promise<{ content: { text?: string }[] }> };
	const result = await tool.execute(`cell-${crypto.randomUUID()}`, { language: "js", code, summary: "Run a cell" }, undefined, undefined, { ...fakeExtensionContext(), sessionManager: session });
	return { text: result.content.map((part) => part.text ?? "").join("\n"), windows };
}
async function withDagRoot(value: string, run: () => Promise<void>): Promise<void> {
	const before = process.env[DAG_KEY];
	process.env[DAG_KEY] = value;
	try { await run(); } finally { if (before === undefined) delete process.env[DAG_KEY]; else process.env[DAG_KEY] = before; }
}

/** The built-in tools the engine builds for a session, as the runtime bootstrap makes them. */
function builtinTools(m: Modules, cwd: string, session: object) {
	const loader = m.at("core/extensions/loader.ts");
	const { baseToolDefinitions } = fn(m.at(BOOTSTRAP), "bootstrapRuntime")({
		cwd, sessionManager: session, modelRegistry: {}, settingsManager: (m.at("core/settings-manager.ts").SettingsManager as { inMemory(): object }).inMemory(),
		extensionsResult: { extensions: [], errors: [], runtime: fn(loader, "createExtensionRuntime")() },
	}) as { baseToolDefinitions: Map<string, { execute(...args: unknown[]): Promise<{ content: { text?: string }[] }> }> };
	return async (name: string, input: Loose) => {
		const result = await baseToolDefinitions.get(name)!.execute("c1", input, undefined, undefined, { cwd, sessionManager: session, getImageSettings: () => ({}) });
		return result.content.map((part) => part.text ?? "").join("\n");
	};
}
/** File operations that keep every file in memory. */
function memoryFiles() {
	const files = new Map<string, string>();
	const readFile = async (path: string) => { const text = files.get(path); if (text === undefined) throw new Error(`ENOENT: ${path}`); return Buffer.from(text); };
	const writeFile = async (path: string, content: string) => { files.set(path, content); };
	const access = async (path: string) => { await readFile(path); };
	return { files, operations: { read: { readFile, access }, write: { writeFile, mkdir: async () => {} }, edit: { readFile, writeFile, access } } };
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a governed cell gets an SDK only when a bound skill uses it and its file has the pinned bytes; an ungoverned one gets nothing",
		run: (m) => withCodemode(m, async (load) => {
			const tool = await load("tool/eval-tool.ts");
			const modules = (session: object, env: Loose) => fn(tool, "agentSdkModules")({ sessionManager: session }, env);
			const source = readFileSync(join(dagFolder(), "sdk.js"), "utf8");
			const env = { [DAG_KEY]: dagFolder(), OMO_AGENT_TOOLKIT_SDK_ROOT: "/toolkit" };
			strictEqual(modules(live(m, [DAG_KEY]), env), undefined);
			const none = { environment: {}, modules: {} };
			deepStrictEqual(modules(governed(m), env), none);
			deepStrictEqual(modules(governed(m, []), env), none);
			deepStrictEqual(modules(governed(m, ["OMO_AGENT_TOOLKIT_SDK_ROOT"]), env), none);
			const agent = governed(m, [DAG_KEY]);
			deepStrictEqual([modules(agent, {}), modules(agent, { [DAG_KEY]: "" })], [none, none]);
			deepStrictEqual(modules(agent, env), { environment: { [DAG_KEY]: "zgw-sdk:dag" }, modules: { [DAG_FILE]: source } });
			await temp((dir) => {
				const rootOnly = { environment: { [DAG_KEY]: "zgw-sdk:dag" }, modules: {} };
				deepStrictEqual(modules(agent, { [DAG_KEY]: dir }), rootOnly);
				writeFileSync(join(dir, "sdk.js"), `${source}\n`);
				deepStrictEqual(modules(agent, { [DAG_KEY]: dir }), rootOnly);
			});
		}),
	},
	{
		name: "a cell with approved modules imports exactly those and reads exactly its env() values",
		run: (m) => withCodemode(m, async (load) => {
			const options = { environment: { ROOT: "zgw-sdk:x" }, modules: { "zgw-sdk:x/a.js": "export const a = 7;" } };
			deepStrictEqual(await cell(load, 'const { a } = await import(env("ROOT") + "/a.js"); return [a, env("HOME"), env("toString")].map(String).join()', options), { ok: true, valueRepr: "7,undefined,undefined" });
			for (const specifier of ["node:fs", "/etc/hosts", "zgw-sdk:x/b.js", "zgw-sdk:x/../x/a.js", "./a.js", "toString"]) {
				const refused = await cell(load, tryImport(specifier), options);
				match(String(refused.valueRepr), /module_not_approved/, specifier);
			}
		}),
	},
	{
		name: "a registered agent's eval call runs the DAG SDK of its bound skill through the tool proxy, and no workspace scan follows it",
		run: (m) => withCodemode(m, (load) => withDagRoot(dagFolder(), async () => {
			const calls: unknown[] = [];
			const code = 'const { define } = await import(env("OMO_DAG_SDK_ROOT") + "/sdk.js"); const run = await define({ key: "k" }).node({ id: "a" }).start(); return run.run_id';
			const { text, windows } = await evalCall(load, governed(m, [DAG_KEY]), code, calls);
			ok(text.includes("run-1"), text);
			deepStrictEqual(calls, [["workflow", { action: "start", definition: { key: "k", name: "k", nodes: [{ id: "a" }] } }]]);
			strictEqual(windows, 0);
			const unbound = await evalCall(load, governed(m), tryImport(DAG_FILE));
			ok(unbound.text.includes("module_not_approved"), unbound.text);
		})),
	},
	{
		name: "a skill binding carries its approved SDK roots; a malformed list or a binding without skills has none",
		run(m) {
			const digest = createHash("sha256").update("x").digest("hex");
			const skills = [{ name: "coach", filePath: "/skills/coach/SKILL.md", digest, sidecar: null }];
			const roots = (value: Loose) => (fn(m.at(SKILL_ACCESS), "skillBindingOf")({ sessionId: "s1", skills, ...value }) as { sdkRoots?: unknown }).sdkRoots;
			deepStrictEqual(roots({ sdkRoots: [DAG_KEY] }), [DAG_KEY]);
			for (const value of [{}, { sdkRoots: DAG_KEY }, { sdkRoots: [DAG_KEY, 7] }, { sdkRoots: [DAG_KEY], skills: [] }, { sdkRoots: [DAG_KEY], skills: [{ name: "coach" }] }])
				deepStrictEqual(roots(value), [], JSON.stringify(value));
		},
	},
	{
		name: "a launch asked for a session comes from its executor, a child's from its parent's; a governed session without one gets none, an ordinary one needs none",
		async run(m) {
			const { launch } = m;
			ok(launch !== undefined, "the engine offers no restricted launch");
			strictEqual(await launch(live(m), { kind: "bash" }), undefined);
			strictEqual(await launch(undefined, { kind: "bash" }), undefined);
			await rejects(launch(governed(m), { kind: "bash" }), /agent_exec_restricted_unavailable/);
			const agent = governed(m);
			const prepared = { shell: "/bin/sh", args: ["-c"], cwd: "/", env: {}, release: async () => undefined };
			const kinds: unknown[] = [];
			registry(EXECUTORS).set(agent, { prepare: async (request: { kind: string }) => { kinds.push(request.kind); return prepared; } });
			strictEqual(await launch(agent, { kind: "bash" }), prepared);
			strictEqual((await launch(childOf(m, agent), { kind: "bash" }))?.shell, "/bin/sh");
			deepStrictEqual(kinds, ["bash", "bash"]);
		},
	},
	{
		name: "a task child takes the file operations of its nearest governed ancestor that runs a peer request; no other session gets any",
		run(m) {
			const operations = fn(m.at(DISPATCH), "agentChildFileOperations");
			const agent = governed(m), child = childOf(m, agent), grandchild = childOf(m, child);
			for (const session of [undefined, live(m), agent, child]) strictEqual(operations(session), undefined);
			const outer = memoryFiles().operations, inner = memoryFiles().operations;
			registry(CHILD_FILES).set(agent, () => outer);
			strictEqual(operations(child), outer);
			strictEqual(operations(grandchild), outer);
			strictEqual(operations(agent), undefined);
			registry(CHILD_FILES).set(child, () => inner);
			strictEqual(operations(grandchild), inner);
			registry(CHILD_FILES).set(child, () => undefined);
			strictEqual(operations(grandchild), undefined);
		},
	},
	{
		name: "the read, write and edit tools of such a child work on the request's outputs and leave the folder alone",
		run: (m) => temp(async (dir) => {
			const agent = governed(m), child = childOf(m, agent);
			const { files, operations } = memoryFiles();
			registry(CHILD_FILES).set(agent, () => operations);
			// The agent's own tools have a file policy, which its child asks; without one the child gets nothing.
			fn(m.at(DISPATCH), "agentInheritedFilesystemPolicy")(agent, async () => ({ allow: true }));
			const tool = builtinTools(m, dir, child);
			const path = join(dir, "out.md");
			await tool("write", { path, content: "first line\n" });
			ok((await tool("read", { path })).includes("first line"));
			await tool("edit", { path, edits: [{ oldText: "first", newText: "second" }] });
			deepStrictEqual([[...files], existsSync(path)], [[[path, "second line\n"]], false]);
		}),
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a cell without approved modules has no env() and imports nothing",
		run: (m) => withCodemode(m, async (load) => {
			deepStrictEqual(await cell(load, "return typeof env"), { ok: true, valueRepr: "undefined" });
			for (const specifier of [DAG_FILE, "node:fs"]) ok((await cell(load, tryImport(specifier))).valueRepr !== "loaded", specifier);
		}),
	},
	{
		name: "an ungoverned session's cell runs in its own kernel and its written files are still checked",
		run: (m) => withCodemode(m, async (load) => {
			const { text, windows } = await evalCall(load, { getSessionId: () => "plain" }, "return 1");
			ok(text.includes("the host kernel"), text);
			strictEqual(windows, 1);
		}),
	},
	{
		name: "an ordinary session's file tools write to its folder",
		run: (m) => temp(async (dir) => {
			mkdirSync(join(dir, "sub"));
			await builtinTools(m, dir, { getSessionId: () => "plain" })("write", { path: join(dir, "sub", "a.md"), content: "kept\n" });
			strictEqual(readFileSync(join(dir, "sub", "a.md"), "utf8"), "kept\n");
		}),
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the pinned digest is the one of upstream's DAG SDK, and that SDK imports nothing",
		run({ source }) {
			const sdk = readFileSync(join(dagFolder(), "sdk.js"), "utf8");
			ok(source.read(`${CODEMODE}/src/tool/eval-tool.ts`).includes(`files: { "sdk.js": "${createHash("sha256").update(sdk).digest("hex")}" }`));
			strictEqual(/^\s*(?:import|export\s+(?:\*|\{[^}]*\})\s+from)\b/m.test(sdk) || /\bimport\s*\(/.test(sdk), false);
		},
	},
	{
		name: "the patch changes the files of the old patch and the note of the vendored sandbox",
		run({ targets }) {
			const sandbox = `${CODEMODE}/src/kernels/sandbox`, vendor = `${sandbox}/vendor/pi-codemode`;
			deepStrictEqual([...targets].sort(), [`packages/coding-agent/src/${DISPATCH}`, `${CORE}/runtime/bootstrap.ts`, `${CORE}/skill-access.ts`, `${sandbox}/sandbox-cell.ts`,
				...["VENDORED.md", "types.ts", "runtime/host.ts", "runtime/protocol.ts", "runtime/worker.ts"].map((name) => `${vendor}/${name}`),
				...["eval-tool.ts", "run-eval-cell.ts"].map((name) => `${CODEMODE}/src/tool/${name}`)].sort());
		},
	},
];

// Each region is a run of added lines only, so every mutant still applies; the guards above run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ anchor: "+\tfor (let up = liveAgentParent(session); up;", lines: 5 },
	{ anchor: "+\treturn executor === undefined ? undefined : await prepareRestrictedLaunch(", lines: 1 },
	{ anchor: "+\tconst wellFormed = Array.isArray(roots)", lines: 2 },
	{ anchor: "+\t\t\tconst source = Object.hasOwn(modules, name)", lines: 3 },
	{ anchor: "+\t\t...(data.modules === undefined ? {}", lines: 1 },
	{ anchor: "+\t\t\t\toptions.environment === undefined", lines: 3 },
	{ anchor: "+\tif (!agentAuthorityGoverns(ctx)) return undefined;", lines: 21 },
	{ anchor: "+\tconst written = agentAuthorityGoverns(invocation.ctx)", lines: 3 },
	{ anchor: "+\t\t\t\t\t...(childFiles === undefined ? {} : { operations: childFiles.read }),", lines: 1 },
	{ anchor: "+\t\t\t\twrite: { filesystemPolicy,", lines: 2 },
].map((region) => ({ file: patchFile("senpi", NAME), ...region }));
// apply-patch checks hunk line counts, so a dropped statement leaves its "+" line.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "statement-dropped", pattern: /(?<=^\+\t+)if \(.*\) (?:return|throw|continue).*;$/g, replace: () => "" },
	{ name: "own-key-to-any-key", pattern: /Object\.hasOwn\((\w+), name\)/g, replace: () => "true" },
	{ name: "digest-check-dropped", pattern: /if \(createHash\(.*\) === digest\) /g, replace: () => "" },
	{ name: "every-to-some", pattern: /\.every\(/g, replace: () => ".some(" },
];
