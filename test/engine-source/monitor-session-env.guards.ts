import { deepStrictEqual, ok } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, type PatchedSource, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 771, the monitor-session-env patch. The bash tool gives a command the values of its session (PI_SESSION_FILE and the
// other PI_* values, the session's caller env, PAGER), from sessionSpawnContext and sessionEnvOverrides in tools/bash.ts. A
// command watch got only its own id and state folder, so `heavy cancel` took a heavy command started by monitor for nobody's
// and refused its own session (exit 4), and the git guard took its git for the engine's own. The guards run the engine's
// terminal extension; the cancel guard runs the gateway's own cancel code on a slot folder of its own.
const NAME = "monitor-session-env";
export const PATCH = patchFile("senpi", NAME);
const TERMINAL = "packages/coding-agent/src/core/extensions/builtin/terminal";
const EXTENSION = `${TERMINAL}/extension.ts`, RESTORE_SESSION = `${TERMINAL}/restore-session.ts`, MANIFEST = `${TERMINAL}/terminal-manifest.ts`;
const TARGETS = [`${TERMINAL}/tools/bash.ts`, `${TERMINAL}/tools/monitor.ts`, `${TERMINAL}/durable-command.ts`];
/** Values only a watch has; everything else must be what bash gives. */
const MONITOR_ONLY = /^SENPI_MONITOR_/;
/** What an engine host may still carry from the session that started it (an old session), which a command must not see. */
const STALE = { PI_SESSION_FILE: "/stale/old-session.jsonl", PI_SESSION_ID: "old-session", PI_SESSION_CWD: "/stale", PI_MODEL: "old-model",
	PI_PROVIDER: "old-provider", PI_REASONING_LEVEL: "old-level", PI_GOAL_STORE_FILE: "/stale/goals.json", OMO_BROWSER_ENGINE: "old-browser" };
const LIMIT_MS = 20_000;

type Loose = Record<string, unknown>;
type Env = Record<string, string>;
interface ToolResult { readonly content: readonly { readonly text: string }[]; readonly details?: Loose }
interface Tool { readonly name: string; execute(id: string, input: Loose, signal: undefined, update: undefined, ctx: object): Promise<ToolResult> }
type Cancel = (dir: string, target: number | null, options: object) => Promise<number>;
export interface Modules {
	readonly registerTerminalExtension: (pi: object) => void;
	readonly createTerminalManifestStore: (session: object) => { readonly filePath: string; write(state: Loose): Promise<void> };
	readonly whenRestoreDecided: (key: string) => Promise<void>;
	readonly restoreHooks: { graceMs?: number };
	readonly cancelHeavy: Cancel;
	/** The gateway's src/heavy-slots.ts, which a heavy command uses to write its record. */
	readonly heavySlots: string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source: PatchedSource = await patchedSource(src, root, "senpi", NAME, options);
	return modulesOf(source, src);
}

/** The modules of `source`, an engine with or without the patch. */
export async function modulesOf(source: PatchedSource, src: string): Promise<Modules> {
	const placed = await importPlaced(source, [EXTENSION, RESTORE_SESSION, MANIFEST]);
	const { cancelHeavy } = await import(join(src, "heavy-cancel.ts")) as { cancelHeavy: Cancel };
	return {
		registerTerminalExtension: placed[EXTENSION]!.registerTerminalExtension as Modules["registerTerminalExtension"],
		createTerminalManifestStore: placed[MANIFEST]!.createTerminalManifestStore as Modules["createTerminalManifestStore"],
		whenRestoreDecided: placed[RESTORE_SESSION]!.whenRestoreDecided as Modules["whenRestoreDecided"],
		restoreHooks: placed[RESTORE_SESSION]!.restoreSessionTestHooks as Modules["restoreHooks"],
		cancelHeavy, heavySlots: join(src, "heavy-slots.ts"), targets: source.targets,
	};
}

/**
 * A named pipe a command writes to when it is done, and its reader. A folder watch was no exact signal: a file that came between
 * the watch call and the start of its event stream was never told (one control run waited out its limit that way).
 */
function pipe(dir: string, name: string): string {
	const path = join(dir, name);
	if (Bun.spawnSync(["/usr/bin/mkfifo", path]).exitCode !== 0) throw new Error(`engine_source_mkfifo_failed:${name}`);
	return path;
}
/** What a command wrote into `path`, once it closed it. */
async function signal(path: string, what: string): Promise<string> {
	const reader = Bun.spawn(["/bin/cat", path], { stdout: "pipe", stderr: "ignore" });
	const limit = setTimeout(() => reader.kill(), LIMIT_MS);
	const [text, code] = await Promise.all([new Response(reader.stdout).text(), reader.exited]);
	clearTimeout(limit);
	if (code !== 0) throw new Error(`engine_source_${what}_missing: ${readdirSync(join(path, "..")).join(" ")}`);
	return text.trim();
}

/** A command that writes its environment to `<out>/<name>.env`, says so through the pipe `<out>/<name>.done`, then stays until its session ends. */
// Double quotes: a name may hold a variable of the watch for the shell to fill in.
const dumpEnv = (out: string, name: string) => `/usr/bin/env > "${out}/${name}.env" && echo done > "${out}/${name}.done" && exec cat > /dev/null`;
const readEnv = (file: string): Env => Object.fromEntries(readFileSync(file, "utf8").split("\n").filter((line) => line.includes("="))
	.map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
/** What `env` holds that `other` lacks or holds with another value, by name; the watch's own ids are left out. */
function lacking(env: Env, other: Env): Env {
	return Object.fromEntries(Object.entries(env).filter(([name, value]) => !MONITOR_ONLY.test(name) && other[name] !== value));
}

interface Session {
	readonly id: string;
	readonly file?: string;
	readonly model?: string;
	/** The level of the tool call's own context, where it differs from the one the session started with. */
	readonly callLevel?: string;
}
/** A temp folder; the engine's agent folder and the host's stale session values are set while `run` runs. */
async function withFolder(run: (dir: string) => Promise<void>): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-monitor-env-")));
	// Without a pager of the host's, only the bash tool's start context gives one (PAGER=cat).
	const names = ["SENPI_CODING_AGENT_DIR", "PAGER", "GIT_PAGER", ...Object.keys(STALE)];
	const before = Object.fromEntries(names.map((name) => [name, process.env[name]]));
	delete process.env.PAGER;
	delete process.env.GIT_PAGER;
	Object.assign(process.env, STALE, { SENPI_CODING_AGENT_DIR: join(dir, "agent") });
	try { await run(dir); } finally {
		for (const name of names) {
			if (before[name] === undefined) delete process.env[name];
			else process.env[name] = before[name];
		}
		rmSync(dir, { recursive: true, force: true });
	}
}

/** The terminal extension of one session in one engine; tools get the session as the runner gives it to them. */
async function startEngine(m: Modules, dir: string, session: Session) {
	const handlers = new Map<string, (event: Loose, ctx: Loose) => unknown>();
	const tools = new Map<string, Tool>();
	const loose = (own: Loose) => new Proxy(own, { get: (target, key) => typeof key === "string" && key in target ? target[key] : () => undefined });
	const pi = loose({
		events: undefined, rpc: undefined, isLoopRemote: () => false, getActiveTools: () => [], sendMessage: () => {},
		on(name: string, handler: (event: Loose, ctx: Loose) => unknown) { handlers.set(name, handler); },
		registerTool(tool: Tool) { tools.set(tool.name, tool); },
	});
	const sessionManager = { getSessionId: () => session.id, getSessionDir: () => join(dir, "sessions", session.id), getSessionFile: () => session.file };
	const ctx = { cwd: dir, agentDir: join(dir, "agent"), mode: "rpc", model: { api: "openai-responses", provider: "p", id: session.model ?? "m" },
		thinkingLevel: "high", goalStoreFile: join(dir, "goals.json"), browserEngine: "aside", sessionEnv: { OMOCAT_LANE: "lane-1" },
		isProjectTrusted: () => false, ui: loose({}), sessionManager };
	const store = m.createTerminalManifestStore(sessionManager);
	if (!existsSync(store.filePath)) await store.write({ version: 1, sessionId: session.id, monitors: [], backgroundSessions: [], updatedAt: Date.now() });
	m.registerTerminalExtension(pi);
	await handlers.get("session_start")!({ type: "session_start", reason: "startup" }, ctx);
	await m.whenRestoreDecided(session.id);
	let ended: Promise<unknown> | undefined;
	return {
		tool: (name: string, input: Loose) => tools.get(name)!.execute("call-1", input, undefined, undefined,
			session.callLevel === undefined ? ctx : { ...ctx, thinkingLevel: session.callLevel }),
		end: (over: Loose = {}) => ended ??= Promise.resolve(handlers.get("session_shutdown")!({ type: "session_shutdown", reason: "quit", ...over }, ctx)),
	};
}
type Engine = Awaited<ReturnType<typeof startEngine>>;

async function start(engine: Engine, tool: "bash" | "monitor", command: string, persistent = false): Promise<void> {
	const result = await engine.tool(tool, tool === "bash" ? { command, run_in_background: true } : { description: "watch", command, persistent });
	ok(result.details?.bash_id, JSON.stringify(result));
}

async function withEngines(m: Modules, dir: string, run: (open: (session: Session) => Promise<Engine>) => Promise<void>): Promise<void> {
	const engines: Engine[] = [];
	try {
		await run(async (session) => { const engine = await startEngine(m, dir, session); engines.push(engine); return engine; });
	} finally {
		for (const engine of engines) await engine.end();
	}
}

/** A session file with the header the gateway reads its id and root from. */
function sessionFile(dir: string, id: string, root?: string): string {
	const file = join(dir, `${id}.jsonl`);
	writeFileSync(file, `${JSON.stringify({ type: "session", id, ...(root ? { spawnedBy: { rootSessionId: root } } : {}) })}\n`);
	return file;
}

/** A heavy command: writes its wait marker with the gateway's own slotInfo from its environment, tells its pid, and waits as long as it lives. */
function heavyScript(dir: string): string {
	const script = join(dir, "heavy-command.ts");
	writeFileSync(script, [
		"import { writeFileSync } from \"node:fs\";",
		"const [slots, folder, done] = process.argv.slice(2);",
		"const { slotInfo } = await import(slots);",
		"writeFileSync(`${folder}/.wait-${process.pid}.json`, JSON.stringify(slotInfo(\"test\", [\"bun\", \"test\"], process.env, new Date())));",
		"writeFileSync(done, String(process.pid));",
		"setInterval(() => {}, 1 << 30);",
	].join("\n"));
	return script;
}

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a command watch gets every session value bash gives, from the same source, and none of the host's old session",
		run: (m) => withFolder((dir) => withEngines(m, dir, async (open) => {
			const engine = await open({ id: "sess-a", file: sessionFile(dir, "sess-a"), callLevel: "medium" });
			const done = ["bash", "monitor"].map((name) => pipe(dir, `${name}.done`));
			await start(engine, "bash", dumpEnv(dir, "bash"));
			await start(engine, "monitor", dumpEnv(dir, "monitor"));
			await Promise.all(done.map((path, i) => signal(path, `${["bash", "monitor"][i]}_env`)));
			const bash = readEnv(join(dir, "bash.env")), monitor = readEnv(join(dir, "monitor.env"));
			deepStrictEqual(lacking(bash, monitor), {}, "what bash gives and the watch lacks");
			deepStrictEqual(lacking(monitor, bash), {}, "what the watch has and bash does not");
			deepStrictEqual([monitor.PI_SESSION_FILE, monitor.PI_REASONING_LEVEL, monitor.PAGER], [join(dir, "sess-a.jsonl"), "medium", "cat"]);
		})),
	},
	{
		name: "a watch that comes back in the next engine gets the values of the session it belongs to now, not those of the one before",
		run: (m) => withFolder((dir) => withEngines(m, dir, async (open) => {
			const file = sessionFile(dir, "sess-a");
			const first = await open({ id: "sess-a", file, model: "m-before" });
			const [watch0, watch1, bashDone] = ["watch0.done", "watch1.done", "bash.done"].map((name) => pipe(dir, name));
			// The watch writes `watch0.env` when it starts and `watch1.env` when the next engine starts it again.
			await start(first, "monitor", dumpEnv(dir, "watch${SENPI_MONITOR_RESTORED:-0}"), true);
			await signal(watch0!, "first_watch_env");
			await first.end({ handoff: true });
			// A watch is back when it still runs after the grace; this one runs until its session ends.
			m.restoreHooks.graceMs = 50;
			try {
				const second = await open({ id: "sess-a", file, model: "m-now" });
				await start(second, "bash", dumpEnv(dir, "bash"));
				await Promise.all([signal(watch1!, "restored_watch_env"), signal(bashDone!, "bash_env")]);
			} finally {
				delete m.restoreHooks.graceMs;
			}
			const restored = readEnv(join(dir, "watch1.env")), bash = readEnv(join(dir, "bash.env"));
			deepStrictEqual([restored.SENPI_MONITOR_RESTORED, restored.PI_MODEL, restored.PI_SESSION_FILE], ["1", "m-now", file]);
			deepStrictEqual(lacking(bash, restored), {}, "what bash gives and the restored watch lacks");
			deepStrictEqual(lacking(restored, bash), {}, "what the restored watch has and bash does not");
		})),
	},
	{
		name: "a heavy command started by monitor belongs to its session as one started by bash: its session and its root may cancel it, another session gets 4",
		run: (m) => withFolder((dir) => {
			const slots = join(dir, "heavy-slots");
			mkdirSync(slots);
			const script = heavyScript(dir);
			const files = { a: sessionFile(dir, "sess-a"), b: sessionFile(dir, "sess-b"), c: sessionFile(dir, "sess-c", "sess-a") };
			const outcome = async (tool: "bash" | "monitor") => {
				const table: Record<string, number> = {};
				await withEngines(m, dir, async (open) => {
					for (const starter of ["a", "c"] as const) {
						const engine = await open({ id: `sess-${starter}`, file: files[starter] });
						const done = pipe(dir, `${tool}-${starter}.done`);
						await start(engine, tool, `exec '${process.execPath}' '${script}' '${m.heavySlots}' '${slots}' '${done}'`);
						const pid = Number(await signal(done, `${tool}_${starter}_marker`));
						ok(existsSync(join(slots, `.wait-${pid}.json`)), String(pid));
						// waitMs 0: an owner's cancel is written and taken back at once (status 1, nothing reads it); a refusal writes none (4).
						for (const caller of ["a", "b", "c"] as const) {
							table[`${starter} by ${caller}`] = await m.cancelHeavy(slots, pid, { env: { PI_SESSION_FILE: files[caller] }, waitMs: 0, notice: () => {} });
						}
						deepStrictEqual(readdirSync(slots).filter((name) => name.startsWith(".cancel-")), []);
					}
				});
				return table;
			};
			const expected = { "a by a": 1, "a by b": 4, "a by c": 4, "c by a": 1, "c by b": 4, "c by c": 1 };
			return outcome("bash").then(async (bash) => {
				deepStrictEqual(bash, expected, "bash");
				deepStrictEqual(await outcome("monitor"), expected, "monitor");
			});
		}),
	},
];

/** Hold with and without the patch. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the patch changes the bash tool's session values only by sharing them, and the two places that start a watch",
		run: ({ targets }) => deepStrictEqual([...targets].sort(), [...TARGETS].sort()),
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export function sessionSpawnContext(", lines: 1 },
	{ file: PATCH, anchor: "+	const envOverrides: Record<string, string> = { ...sessionEnvOverrides(ctx, execCtx)", lines: 1 },
	{ file: PATCH, anchor: "+	const { id, runtime } = await spawnCommandSession(sessionSpawnContext(ctx), {", lines: 1 },
	{ file: PATCH, anchor: "+		...sessionEnvOverrides(deps.ctx),", lines: 1 },
	{ file: PATCH, anchor: "+			spawned = await spawn(sessionSpawnContext(deps.ctx), {", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "not-shared", pattern: /^\+export function sessionSpawnContext/g, replace: () => "+function sessionSpawnContext" },
	{ name: "session-values-dropped", pattern: /\.\.\.sessionEnvOverrides\((?:ctx, execCtx|deps\.ctx)\), ?/g, replace: () => "" },
	{ name: "call-context-ignored", pattern: /sessionEnvOverrides\(ctx, execCtx\)/g, replace: () => "sessionEnvOverrides(ctx)" },
	{ name: "start-context-dropped", pattern: /sessionSpawnContext\((ctx|deps\.ctx)\)/g, replace: (match) => match.slice("sessionSpawnContext(".length, -1) },
];
