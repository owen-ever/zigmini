import { AssertionError, deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, writeSync } from "node:fs";
import { tmpdir, uptime } from "node:os";
import { join } from "node:path";
import { patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { type Endpoint, load as loadHost, type Modules, onEndpoint, startHost, within } from "./restart-contract.guards.ts";

// Bug 704: the command-keeper patch. The engine starts a shell command in the gateway's command keeper, leaves it there when its
// session moves to another engine, and takes it back under the same id. The guards run the engine's terminal extension, its rpc router
// and its session registry with a stand-in for the keeper's client (src/keeper/client.ts) at the global symbol where the gateway puts
// it. test/unit/command-keeper holds the keeper itself, and test/contract/update-command-keeper runs both.
const NAME = "command-keeper";
const PATCH = patchFile("senpi", NAME);
const CORE = "packages/coding-agent/src/core", RPC = "packages/coding-agent/src/modes/rpc";
const TERMINAL = CORE + "/extensions/builtin/terminal";
const DISPATCH = CORE + "/extensions/builtin/permission-system/dispatch.ts";
const EXTENSION = TERMINAL + "/extension.ts", MANAGER = TERMINAL + "/manager.ts", BUNDLE = TERMINAL + "/session-bundle.ts", RESTORE = TERMINAL + "/restore.ts";
const RESTORE_SESSION = TERMINAL + "/restore-session.ts", RESTORE_DIGEST = TERMINAL + "/restore-digest.ts", PARSE = TERMINAL + "/terminal-manifest-parse.ts", MANIFEST = TERMINAL + "/terminal-manifest.ts";
const SPAWN = TERMINAL + "/tools/spawn.ts", ATTESTATION = CORE + "/session-spawn-attestation.ts", OCCUPANCY = RPC + "/session-router-occupancy.ts";
const TARGETS = [CORE + "/agent-session-runtime.ts", CORE + "/agent-session.ts", EXTENSION, MANAGER, TERMINAL + "/process-identity.ts", RESTORE_SESSION, RESTORE_DIGEST, RESTORE,
	TERMINAL + "/runtime-session.ts", BUNDLE, PARSE, SPAWN, CORE + "/extensions/types.ts", ATTESTATION, RPC + "/session-router-close.ts", OCCUPANCY];

export type { Modules };
export const load = (src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> =>
	loadHost(src, root, { ...options, patch: NAME, also: [EXTENSION, MANAGER, BUNDLE, RESTORE, RESTORE_SESSION, RESTORE_DIGEST, PARSE, MANIFEST, SPAWN, ATTESTATION, OCCUPANCY, DISPATCH] });

type Loose = Record<string, unknown>;
type Fn = (...args: never[]) => unknown;
/** What the module `file` exports as `name`. */
const exported = <T>(m: Modules, file: string, name: string): T => m.core[file]![name] as T;
/** The method `name` of `owner`. An engine without it fails the guard that needs it. */
function method<T extends Fn>(owner: object, name: string): T {
	const value = (owner as Loose)[name];
	if (typeof value !== "function") throw new AssertionError({ message: "the engine has no " + name });
	return value.bind(owner) as T;
}

interface Runtime {
	readonly session: { waitExit(): Promise<unknown> };
	identity(): Loose | undefined;
	fullOutput(): string;
	snapshot(): { readonly cols: number };
}
interface Manager {
	readonly size: number;
	create(command: string, options: Loose): Promise<{ readonly id: string; readonly runtime: Runtime }>;
	get(id: string): Runtime | null;
	close(): Promise<void>;
}
type Attach = (id: string, command: string, record: Loose, redactSecretsInOutput?: boolean) => Promise<Runtime | null>;
type Leave = (id: string) => void;

/** No process has this id, whatever a mutant does with it. */
const NOBODY = 9_999_999;
const RECORD = { socket: "/k/1a2b3c4d.sock", token: "t0" };
const GO = "~senpi-go-0011223344556677";
const COMMAND = { command: "/usr/bin/true", args: ["x"], cwd: "/", env: { PATH: "/usr/bin" }, cols: 90, rows: 20 };

/** The gateway's keeper client as the engine sees it, with one command. Like the keeper, it hands an attach all output from the start. */
function fakeKeeper(over: { readonly refuses?: boolean; readonly pid?: number; readonly keeperPid?: number } = {}) {
	const calls: unknown[][] = [];
	/** `asked` runs when an attach arrives; the attach is answered once `answer` resolves. */
	const state: { gone: boolean; echoes: boolean; asked?: () => void; answer?: Promise<void> } = { gone: false, echoes: false };
	const exit = Promise.withResolvers<Loose>();
	const output: Buffer[] = [];
	let deliver = (_chunk: Buffer): void => {};
	const print = (text: string) => {
		const chunk = Buffer.from(text);
		output.push(chunk);
		deliver(chunk);
	};
	const pid = over.pid ?? NOBODY;
	const command = () => ({
		record: RECORD, keeperPid: over.keeperPid, cols: 90, rows: 20,
		handle(onData: (chunk: Buffer) => void) {
			for (const chunk of output) onData(chunk);
			deliver = onData;
			return {
				pid, processGroupId: pid, resize() {}, waitExit: () => exit.promise,
				/** A terminal shows what is typed; the command starts once it read its go-line. */
				write(data: string | Uint8Array) {
					if (state.echoes) print(Buffer.from(data as string).toString().replace("\n", "\r\n") + "ready\r\n");
				},
				kill(signal: string) {
					calls.push(["kill", signal]);
					exit.resolve({ exitCode: null, signal });
				},
			};
		},
		detach() {
			calls.push(["detach"]);
			deliver = () => {};
		},
	});
	return {
		calls, state, exit, print,
		client: {
			async start(options: Loose, pty: string) {
				calls.push(["start", options, pty]);
				if (over.refuses) throw new Error("keeper_not_ready");
				output.length = 0;
				return command();
			},
			async attach(record: Loose) {
				calls.push(["attach", record]);
				state.asked?.();
				await state.answer;
				return state.gone ? null : command();
			},
		},
	};
}
type Keeper = ReturnType<typeof fakeKeeper>;

const KEEPER = Symbol.for("zgw.commandKeeper");
async function withKeeper(keeper: Keeper | undefined, run: () => Promise<void>): Promise<void> {
	const host = globalThis as Record<symbol, unknown>;
	const before = host[KEEPER];
	host[KEEPER] = keeper?.client;
	try { await run(); } finally {
		if (before === undefined) delete host[KEEPER];
		else host[KEEPER] = before;
	}
}
/** A terminal manager whose sessions are stopped when `run` ends. */
async function withManager(m: Modules, keeper: Keeper | undefined, run: (manager: Manager) => Promise<void>): Promise<void> {
	await withKeeper(keeper, async () => {
		const manager = new (exported<new () => Manager>(m, MANAGER, "TerminalManager"))();
		try { await run(manager); } finally { await manager.close(); }
	});
}

/** A command whose parent is not this process, as the keeper's commands are. */
async function withForeignChild(run: (tree: { readonly keeper: number; readonly child: number }) => Promise<void>): Promise<void> {
	const parent = Bun.spawn(["/bin/sh", "-c", "sleep 600 & echo $!; wait"], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
	const reader = parent.stdout.getReader();
	let child = 0;
	try {
		child = Number(new TextDecoder().decode((await within("the start of the command", reader.read())).value));
		ok(child > 0, "the command has no pid");
		await run({ keeper: parent.pid, child });
	} finally {
		if (child > 0) process.kill(child, "SIGKILL");
		parent.kill("SIGKILL");
		await parent.exited;
		await reader.cancel();
	}
}

const AGENT_DIR = "SENPI_CODING_AGENT_DIR";
/** A temp folder that is also the engine's agent folder. */
async function withFolder(run: (dir: string) => Promise<void>): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-command-keeper-")));
	const before = process.env[AGENT_DIR];
	process.env[AGENT_DIR] = join(dir, "agent");
	try { await run(dir); } finally {
		if (before === undefined) delete process.env[AGENT_DIR];
		else process.env[AGENT_DIR] = before;
		rmSync(dir, { recursive: true, force: true });
	}
}

interface ToolResult { readonly content: readonly { readonly text: string }[]; readonly details?: Loose }
interface Tool { readonly name: string; execute(id: string, input: Loose): Promise<ToolResult> }
const CHAT = "chat-1";

interface Start {
	/** False: answers when the session has opened, although its watches may still be coming back. */
	readonly restored?: boolean;
	/** A session of a registered agent whose tool policy the host has not activated yet. */
	readonly managed?: boolean;
}
/** The engine's terminal extension in one engine generation, with the session folder `dir`. */
async function startEngine(m: Modules, dir: string, { restored = true, managed = false }: Start = {}) {
	const handlers = new Map<string, (event: Loose, ctx: Loose) => unknown>();
	const tools = new Map<string, Tool>();
	const sent: string[] = [];
	const message = Promise.withResolvers<string>();
	const nothing = (own: Loose) => new Proxy(own, { get: (target, key) => typeof key === "string" && key in target ? target[key] : () => undefined });
	const pi = nothing({
		events: undefined, rpc: undefined, isLoopRemote: () => false, getActiveTools: () => [],
		on(name: string, handler: (event: Loose, ctx: Loose) => unknown) { handlers.set(name, handler); },
		registerTool(tool: Tool) { tools.set(tool.name, tool); },
		sendMessage({ content }: { content: string }) { sent.push(content); message.resolve(content); },
	});
	const sessionManager = { getSessionId: () => CHAT, getSessionDir: () => join(dir, "sessions"), getSessionFile: () => undefined };
	if (managed) exported<(session: object, required: object) => void>(m, DISPATCH, "requireExternalPermissionAuthority")(sessionManager, { role: "agent", agentId: "a", convId: "c" });
	const ctx = { cwd: dir, agentDir: join(dir, "agent"), mode: "rpc", model: { api: "openai-responses", provider: "p", id: "m" }, isProjectTrusted: () => false, ui: nothing({}), sessionManager };
	// A session with a manifest takes its lease when it starts, so what it starts later is recorded at once.
	const store = exported<(session: object) => { readonly filePath: string; write(state: Loose): Promise<void> }>(m, MANIFEST, "createTerminalManifestStore")(sessionManager);
	if (!existsSync(store.filePath)) await store.write({ version: 1, sessionId: CHAT, monitors: [], backgroundSessions: [], updatedAt: Date.now() });
	exported<(pi: object) => void>(m, EXTENSION, "registerTerminalExtension")(pi);
	await within("the start of the session", Promise.resolve(handlers.get("session_start")!({ type: "session_start", reason: "startup" }, ctx)));
	const decided = within("the restore of the terminals", exported<(key: string) => Promise<void>>(m, RESTORE_SESSION, "whenRestoreDecided")(CHAT));
	decided.catch(() => {});
	if (restored) await decided;
	let ended: Promise<unknown> | undefined;
	return {
		sent, message: message.promise, decided,
		/** What the record of the session names for the next engine. */
		recorded() {
			const { monitors, backgroundSessions } = JSON.parse(readFileSync(store.filePath, "utf8")) as { monitors: { description: string }[]; backgroundSessions: { id: string; runtime?: { kept?: Loose } }[] };
			return [monitors.map(({ description }) => description), backgroundSessions.map(({ id, runtime }) => [id, runtime?.kept?.token])];
		},
		async tool(name: string, input: Loose) {
			const { content, details } = await within(`the answer of ${name}`, tools.get(name)!.execute("call-1", input));
			return { text: content.map((part) => part.text).join("\n"), id: String(details?.bash_id) };
		},
		end: (over: Loose = {}) => ended ??= Promise.resolve(handlers.get("session_shutdown")!({ type: "session_shutdown", reason: "quit", ...over }, ctx)),
	};
}

/** The first engine of a session with one background command in the keeper; `run` gets it and starts the engines after it. */
async function withBackground(m: Modules, run: (s: { keeper: Keeper; first: Awaited<ReturnType<typeof startEngine>>; started: { text: string; id: string }; next: (start?: Start) => ReturnType<typeof startEngine>; dir: string; proof: string; parent: number }) => Promise<void>): Promise<void> {
	await withForeignChild((tree) => withFolder(async (dir) => {
		const keeper = fakeKeeper({ pid: tree.child, keeperPid: tree.keeper });
		keeper.state.echoes = true;
		await withKeeper(keeper, async () => {
			const engines: Awaited<ReturnType<typeof startEngine>>[] = [];
			const next = async (start?: Start) => {
				const engine = await startEngine(m, dir, start);
				engines.push(engine);
				return engine;
			};
			try {
				const first = await next();
				const started = await first.tool("bash", { command: "true", run_in_background: true });
				strictEqual(keeper.calls.length, 1, "the command did not start in the keeper");
				await run({ keeper, first, started, next, dir, proof: join(dir, "agent/session-spawns", `${tree.child}.json`), parent: tree.keeper });
			} finally {
				for (const engine of engines) await engine.end();
			}
		});
	}));
}

type Background = Parameters<Parameters<typeof withBackground>[1]>[0];
/** The session of `withBackground` also has a watch. Its next engine starts, and `run` gets that engine while the watch is not back yet. */
async function withWatchComing(m: Modules, { dir, first, next }: Background, start: Start, run: (s: { second: Awaited<ReturnType<typeof startEngine>>; watchBack: () => void }) => Promise<void>): Promise<void> {
	const gate = join(dir, "gate");
	strictEqual(Bun.spawnSync(["/usr/bin/mkfifo", gate]).exitCode, 0);
	// Open for both directions: neither this process nor the watch waits for the other one to open it.
	const fd = openSync(gate, "r+");
	const hooks = exported<{ graceMs?: number }>(m, RESTORE_SESSION, "restoreSessionTestHooks");
	// A watch is back when its command ran this long or ended; here only its end counts, and the gate decides that.
	hooks.graceMs = 600_000;
	const watchBack = () => { writeSync(fd, "go\n"); };
	let second: Awaited<ReturnType<typeof startEngine>> | undefined;
	try {
		await first.tool("monitor", { description: "watch", command: `read -r line < '${gate}'`, persistent: true });
		await first.end({ handoff: true });
		second = await next({ ...start, restored: false });
		await run({ second, watchBack });
	} finally {
		watchBack();
		// The line is gone once nobody has the gate open, and the watch would wait for ever.
		await second?.decided.catch(() => {});
		delete hooks.graceMs;
		closeSync(fd);
	}
}

type Shutdown = { readonly type: string };
interface FakeSession { extensionRunner: object; holdAutomaticTurns(): void }
/** The `session_shutdown` event the extensions of an open session get when `leave` ends it. */
async function shutdownOf(m: Modules, t: Endpoint, leave: (host: ReturnType<typeof startHost>) => unknown): Promise<unknown> {
	const host = startHost(m, t);
	// A file of its own: the host before may still be releasing the last one.
	strictEqual(await host.open(t.park(crypto.randomUUID())), undefined);
	const { session } = (host.entry() as unknown as { runtime: { session: FakeSession } }).runtime;
	const event = Promise.withResolvers<Shutdown>();
	session.holdAutomaticTurns = () => {};
	session.extensionRunner = {
		...session.extensionRunner, hasHandlers: (type: string) => type === "session_shutdown",
		emit: async (emitted: Shutdown) => { if (emitted.type === "session_shutdown") event.resolve(emitted); },
	};
	await leave(host);
	return await within("the session's shutdown", event.promise);
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a shell command starts in the keeper, and its record holds what the next engine needs", async run(m) {
		const keeper = fakeKeeper();
		await withManager(m, keeper, async (manager) => {
			const { runtime } = await manager.create("true x", { ...COMMAND, timeoutMs: 5000, goLine: GO, keep: true });
			strictEqual(keeper.calls.length, 1, "the keeper was not asked");
			const [op, options, pty] = keeper.calls[0] as [string, unknown, string];
			deepStrictEqual([op, options], ["start", { ...COMMAND, timeoutMs: 5000 }]);
			ok(/\/session\.[jt]s$/.test(pty) && existsSync(pty), pty);
			keeper.print(`${GO}\r\nout`);
			strictEqual(runtime.fullOutput(), "out");
			const { kept, pid } = runtime.identity()!;
			deepStrictEqual([kept, pid], [{ ...RECORD, goLine: GO }, NOBODY]);
		});
	} },
	{ name: "only a shell command asks for the keeper: a watch and a restricted command stay with the engine that started them", async run(m) {
		const spawn = exported<(ctx: Loose, request: Loose) => Promise<unknown>>(m, SPAWN, "spawnCommandSession");
		const asks = async (session: object, kind?: string) => {
			let keep: unknown;
			const manager = { create: async (_command: string, options: Loose) => { keep = options.keep; throw new Error("not started"); } };
			await rejects(spawn({ manager, cwd: "/", getEnv: () => ({}), getSessionContext: () => ({ sessionManager: session }) }, { command: "true", cols: 90, rows: 20, ...(kind === undefined ? {} : { kind }) }), /not started/);
			return keep === true;
		};
		const restricted = {};
		(globalThis as unknown as Record<symbol, WeakMap<object, object>>)[Symbol.for("senpi.restrictedExecution")]!
			.set(restricted, { prepare: async () => ({ shell: "/bin/sh", args: ["-c"], cwd: "/", env: {}, release: async () => undefined }) });
		deepStrictEqual([await asks({}, "bash"), await asks({}, "monitor"), await asks({}), await asks(restricted, "bash")], [true, false, false, false]);
	} },
	{ name: "the next engine takes a command back under its id, with its output but not the go-line's echo", async run(m) {
		const keeper = fakeKeeper();
		keeper.print(`${GO}\r\nkept output`);
		await withManager(m, keeper, async (manager) => {
			const attach = method<Attach>(manager, "attach");
			const runtime = (await attach("bash_4", "true x", { ...RECORD, goLine: GO }))!;
			deepStrictEqual([keeper.calls, manager.get("bash_4") === runtime, manager.size], [[["attach", RECORD]], true, 1]);
			deepStrictEqual([runtime.fullOutput(), runtime.snapshot().cols, runtime.identity()!.kept], ["kept output", 90, { ...RECORD, goLine: GO }]);
			strictEqual((await manager.create("/bin/bash", { ...COMMAND, keep: true })).id, "bash_5", "a new command gets an id of its own");
			await method<(ids: readonly string[]) => Promise<void>>(manager, "holdIds")(["bash_7"]);
			strictEqual((await manager.create("/bin/bash", { ...COMMAND, keep: true })).id, "bash_8", "an id that is held stays free");
		});
	} },
	{ name: "what the engine hides in a command's output stays hidden after the move", async run(m) {
		const keeper = fakeKeeper();
		await withManager(m, keeper, async (manager) => {
			const secret = ["sk", "ant", "api03", "x".repeat(24)].join("-");
			const runtime = (await method<Attach>(manager, "attach")("bash_5", "true x", RECORD, true))!;
			keeper.print(`value ${secret}\r\n`);
			ok(runtime.fullOutput().startsWith("value ") && !runtime.fullOutput().includes(secret), "the secret is in the output");
		});
	} },
	{ name: "a command that is gone stays gone, and an engine without a keeper or a closed session takes nothing back", async run(m) {
		const gone = fakeKeeper(), closed = fakeKeeper();
		gone.state.gone = true;
		for (const keeper of [gone, undefined]) await withManager(m, keeper, async (manager) => {
			deepStrictEqual([await method<Attach>(manager, "attach")("bash_4", "x", RECORD), manager.size], [null, 0]);
		});
		await withManager(m, closed, async (manager) => {
			await manager.close();
			deepStrictEqual([await method<Attach>(manager, "attach")("bash_4", "x", RECORD), closed.calls], [null, []]);
		});
	} },
	{ name: "a running command is left for the next engine; one that ended and one of this engine are not", async run(m) {
		const running = fakeKeeper(), ended = fakeKeeper();
		await withManager(m, running, async (manager) => {
			const leave = method<Leave>(manager, "leave");
			const { id } = await manager.create("true x", { ...COMMAND, keep: true });
			leave(id);
			leave("bash_99");
			deepStrictEqual([manager.get(id), manager.size], [null, 0]);
			await manager.close();
			deepStrictEqual(running.calls.slice(1), [["detach"]], "the end of the session does not stop it");
		});
		await withManager(m, ended, async (manager) => {
			const { id, runtime } = await manager.create("true x", { ...COMMAND, keep: true });
			ended.exit.resolve({ exitCode: 0, signal: null });
			await within("the command's exit", runtime.session.waitExit());
			method<Leave>(manager, "leave")(id);
			deepStrictEqual([ended.calls.slice(1), manager.get(id) === runtime], [[], true]);
		});
		await withManager(m, undefined, async (manager) => {
			const { id, runtime } = await manager.create("cat", { ...COMMAND, command: "/bin/cat", args: [], keep: true });
			method<Leave>(manager, "leave")(id);
			strictEqual(manager.get(id), runtime, "a command of this process stays");
		});
	} },
	{ name: "a session that moves leaves each of its background commands", async run(m) {
		const left: string[] = [];
		const bundle = new (exported<new (options: object) => { manager: object; notifyBackgroundStart(id: string, description: string): void; teardown(): Promise<void> }>(m, BUNDLE, "TerminalSessionBundle"))({});
		bundle.manager = { leave: (id: string) => { left.push(id); }, close: async () => {} };
		try {
			bundle.notifyBackgroundStart("bash_1", "one");
			bundle.notifyBackgroundStart("bash_3", "three");
			method<() => void>(bundle, "handOver")();
			deepStrictEqual(left, ["bash_1", "bash_3"]);
		} finally { await bundle.teardown(); }
	} },
	{ name: "a command that went on comes back before the watches and is not reported; no watch gets the id of a command, and one that did not go on is reported", async run(m) {
		const session = (id: string, kept?: object) => ({ id, command: id, startedAtMs: 1, runtime: { pid: NOBODY, startedAtMs: 1, bootAtMs: 1, argv: [], ...(kept === undefined ? {} : { kept }) } });
		const restore = exported<(options: Loose) => Promise<{ backgroundSessions: unknown[]; lost: number }>>(m, RESTORE, "restoreTerminalState");
		const order: unknown[] = [];
		const digest = (keptCommands?: object) => restore({
			manifest: { read: async () => ({
				monitors: [{ monitorId: "mon_1", description: "watch", runtimeKind: "command", durabilityClass: "restartable-command", expiresAt: null }], updatedAt: 1,
				backgroundSessions: [session("on", RECORD), session("gone", RECORD), session("own"), { id: "old", command: "old", startedAtMs: 1 }],
			}) },
			handlers: { "restartable-command": () => { order.push("watch"); return { outcome: "restored" }; } },
			processStartedAtMs: 1, now: () => 2, isBackgroundAlive: async ({ id }: { id: string }) => id === "own", keptCommands,
		});
		const { backgroundSessions, lost } = await digest({
			hold: async (ids: readonly string[]) => { order.push(ids); },
			attach: async ({ id }: { id: string }) => { order.push(id); return id === "on"; },
			attached: () => { order.push("commands back"); },
		});
		deepStrictEqual([order, backgroundSessions, lost], [[["on", "gone", "own", "old"], "on", "gone", "commands back", "watch"], [
			{ id: "gone", command: "gone", outcome: "exited" }, { id: "own", command: "own", outcome: "running", pid: NOBODY }, { id: "old", command: "old", outcome: "exited" },
		], 3]);
		strictEqual((await digest()).lost, 4, "without a keeper all of them are reported");
	} },
	{ name: "a kept command that did not come back is told as gone only when its process is (bug 747)", async run(m) {
		// This test's own process lives, but not since the recorded time: a command that moved before carries the time of that move.
		const session = (id: string, pid: number) => ({ id, command: id, startedAtMs: 1, runtime: { pid, startedAtMs: 1, bootAtMs: Date.now() - uptime() * 1000, argv: ["x"], kept: RECORD } });
		const { backgroundSessions } = await exported<(options: Loose) => Promise<{ backgroundSessions: unknown[] }>>(m, RESTORE, "restoreTerminalState")({
			manifest: { read: async () => ({ monitors: [], updatedAt: 1, backgroundSessions: [session("bash_1", process.pid), session("bash_2", NOBODY)] }) },
			processStartedAtMs: 1, now: () => 2, keptCommands: { hold: async () => {}, attach: async () => false, attached() {} },
		});
		deepStrictEqual(backgroundSessions, [{ id: "bash_1", command: "bash_1", outcome: "unreached", pid: process.pid }, { id: "bash_2", command: "bash_2", outcome: "exited" }]);
	} },
	{ name: "the manifest carries where a command is kept, and refuses half a record", run(m) {
		const parse = exported<(raw: Loose, ref: object) => { backgroundSessions: { runtime?: Loose }[] }>(m, PARSE, "parseTerminalManifest");
		const read = (kept?: unknown) => parse({ monitors: [], updatedAt: 1, backgroundSessions: [{ id: "bash_1", command: "x", startedAtMs: 1,
			runtime: { pid: 1, startedAtMs: 1, bootAtMs: 1, argv: ["x"], ...(kept === undefined ? {} : { kept }) } }] }, { baseDir: "/", sessionId: "s" }).backgroundSessions[0]!.runtime!;
		deepStrictEqual([read({ ...RECORD, more: 1 }).kept, read({ ...RECORD, goLine: GO }).kept, "kept" in read()], [RECORD, { ...RECORD, goLine: GO }, false]);
		for (const wrong of [null, "x", {}, { socket: "/k" }, { token: "t" }, { socket: 1, token: "t" }, { socket: "/k", token: 1 }, { ...RECORD, goLine: 1 }])
			throws(() => read(wrong), { name: "InvalidTerminalManifestError" }, JSON.stringify(wrong));
	} },
	{ name: "the proof which session started a command names the keeper as its parent", run: (m) => withForeignChild(({ keeper, child }) => withFolder(async (dir) => {
		const attest = exported<(sessionId: string, pid: number, options: object) => { recorded: Promise<boolean>; release(): Promise<void> }>(m, ATTESTATION, "attestSessionSpawn");
		const resolve = exported<(pid: number, options: object) => Promise<Loose>>(m, ATTESTATION, "resolvePidSession");
		const proof = attest(CHAT, child, { dir, hostPid: keeper });
		strictEqual(await proof.recorded, true);
		const { attested, sessionId, hostPid } = await resolve(child, { dir });
		deepStrictEqual({ attested, sessionId, hostPid }, { attested: true, sessionId: CHAT, hostPid: keeper });
		await proof.release();
		strictEqual((await resolve(child, { dir })).attested, false);
	})) },
	{ name: "a background command goes on through a move: same id, same proof, its output, and its exit is reported once", run: (m) => withBackground(m, async ({ keeper, first, started, next, proof, parent }) => {
		ok(started.text.includes("ready") && !started.text.includes("~senpi-go-"), started.text);
		const { sessionId, hostPid } = JSON.parse(readFileSync(proof, "utf8")) as Loose;
		deepStrictEqual({ sessionId, hostPid }, { sessionId: CHAT, hostPid: parent });
		await first.end({ handoff: true });
		deepStrictEqual([keeper.calls.slice(1), existsSync(proof)], [[["detach"]], true]);
		const second = await next();
		deepStrictEqual([keeper.calls.slice(2), second.sent], [[["attach", RECORD]], []]);
		keeper.print("more\r\n");
		const { text } = await second.tool("bash_output", { bash_id: started.id });
		ok(["status: running", "ready", "more"].every((part) => text.includes(part)) && !text.includes("~senpi-go-"), text);
		keeper.exit.resolve({ exitCode: 0, signal: null });
		const told = await within("the report of the exit", second.message);
		ok(told.includes(`${started.id} finished: completed`), told);
		strictEqual(second.sent.length, 1);
	}) },
	{ name: "the session opens with its command, not before it", run: (m) => withBackground(m, async ({ keeper, first, next }) => {
		await first.end({ handoff: true });
		const asked = Promise.withResolvers<void>(), answer = Promise.withResolvers<void>();
		Object.assign(keeper.state, { asked: asked.resolve, answer: answer.promise });
		const order: string[] = [];
		const opening = next({ restored: false }).then(() => { order.push("open"); });
		await within("the attach to the command", asked.promise);
		// A session that did not wait would open in these turns of the event loop.
		for (let turn = 0; turn < 200; turn++) await new Promise((resolve) => setImmediate(resolve));
		order.push("command back");
		answer.resolve();
		await within("the start of the next engine", opening);
		deepStrictEqual(order, ["command back", "open"]);
	}) },
	{ name: "a turn that goes on at once finds its command although the watches are not back, and the record keeps both (bug 747)", run: (m) => withBackground(m, (s) =>
		withWatchComing(m, s, {}, async ({ second, watchBack }) => {
			let restored = false;
			void second.decided.then(() => { restored = true; }, () => {});
			const { text } = await second.tool("bash_output", { bash_id: s.started.id });
			ok(text.includes("status: running"), text);
			// An engine that dies now leaves the record as it is.
			deepStrictEqual([restored, second.recorded()], [false, [["watch"], [[s.started.id, RECORD.token]]]]);
			watchBack();
			await second.decided;
			deepStrictEqual(second.recorded()[1], [[s.started.id, RECORD.token]]);
			s.keeper.exit.resolve({ exitCode: 0, signal: null });
			await within("the report of the exit", second.message);
			ok(second.sent.some((message) => message.includes(`${s.started.id} finished: completed`)), second.sent.join("\n"));
		})) },
	{ name: "a registered agent's session that moves again before its restore was allowed leaves its command for the engine after it", run: (m) => withBackground(m, (s) =>
		withWatchComing(m, s, { managed: true }, async ({ second, watchBack }) => {
			const before = s.keeper.calls.length;
			deepStrictEqual(s.keeper.calls.at(-1), ["attach", RECORD]);
			await within("the end of the second engine", second.end({ handoff: true }));
			deepStrictEqual(s.keeper.calls.slice(before), [["detach"]]);
			watchBack();
			const third = await s.next();
			const { text } = await third.tool("bash_output", { bash_id: s.started.id });
			ok(text.includes("status: running"), text);
		})) },
	{ name: "a session that is closed while its watches come back ends its command, also before its restore was allowed", run: (m) => withBackground(m, (s) =>
		withWatchComing(m, s, { managed: true }, async ({ second }) => {
			const before = s.keeper.calls.length;
			await within("the end of the closed session", second.end({ closed: true }));
			deepStrictEqual(s.keeper.calls.slice(before), [["kill", "SIGTERM"]]);
		})) },
	{ name: "a session that ends without a move stops its command", run: (m) => withBackground(m, async ({ keeper, first }) => {
		await first.end();
		deepStrictEqual(keeper.calls.slice(1), [["kill", "SIGTERM"]]);
	}) },
	{ name: "a command the next engine cannot reach is not to be started again while its process runs, and its id goes to no other command", run: (m) => withBackground(m, async ({ keeper, first, started, next }) => {
		await first.end({ handoff: true });
		keeper.state.gone = true;
		const second = await next();
		strictEqual(second.sent.length, 1);
		ok(second.sent[0]!.includes(`${started.id} "`) && second.sent[0]!.includes("may still run") && second.sent[0]!.includes("Do not start it again"), String(second.sent[0]));
		deepStrictEqual([started.id, (await second.tool("bash", { command: "true", run_in_background: true })).id], ["bash_1", "bash_2"]);
	}) },
	{ name: "a session the host hands over tells its extensions so, when it parks and when the update's deadline ends the host", run: onEndpoint(async (m, t) => {
		const moved = { type: "session_shutdown", reason: "quit", handoff: true };
		deepStrictEqual(await shutdownOf(m, t, ({ router }) => method<() => Promise<void>>(router, "beginDrain")()), moved);
		deepStrictEqual(await shutdownOf(m, t, ({ context, stop }) => { context.draining = true; return stop(); }), moved);
	}) },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a watch, and a command without a working keeper, run in the engine", async run(m) {
		for (const [keeper, keep] of [[fakeKeeper(), false], [fakeKeeper(), undefined], [fakeKeeper({ refuses: true }), true], [undefined, true]] as const) {
			await withManager(m, keeper, async (manager) => {
				const { runtime } = await manager.create("true x", { ...COMMAND, ...(keep === undefined ? {} : { keep }) });
				const identity = runtime.identity() ?? {};
				deepStrictEqual(["kept" in identity, identity.pid === NOBODY], [false, false]);
				if (keep !== true) deepStrictEqual(keeper?.calls, []);
			});
		}
	} },
	{ name: "a plain stop and an idle session are no move", run: onEndpoint(async (m, t) => {
		const ended = { type: "session_shutdown", reason: "quit" };
		deepStrictEqual(await shutdownOf(m, t, ({ stop }) => stop()), ended);
		const sweep = exported<(host: object) => Promise<void>>(m, OCCUPANCY, "sweepIdleSessions");
		deepStrictEqual(await shutdownOf(m, t, ({ context }) => sweep(Object.assign(context, { idleEvictionMs: 0 }))), ended);
	}) },
	{ name: "the proof of a command of this process names this process, and another process's child gets none", run: (m) => withForeignChild(({ child }) => withFolder(async (dir) => {
		const attest = exported<(sessionId: string, pid: number, options: object) => { recorded: Promise<boolean> }>(m, ATTESTATION, "attestSessionSpawn");
		strictEqual(await attest(CHAT, child, { dir }).recorded, false);
		const own = Bun.spawn(["/bin/sleep", "600"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
		try {
			strictEqual(await attest(CHAT, own.pid, { dir }).recorded, true);
			strictEqual((JSON.parse(readFileSync(join(dir, `${own.pid}.json`), "utf8")) as Loose).hostPid, process.pid);
		} finally {
			own.kill("SIGKILL");
			await own.exited;
		}
	})) },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only the terminals, the spawn proof and the two ways a host hands a session over", run: ({ targets }) => deepStrictEqual([...targets].sort(), [...TARGETS].sort()) },
];

/** Single added lines; the default operators of test/fixtures/mutation.ts run on them too, so each of their mutants is one a guard sees. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"+\tif (keeper === undefined) return undefined;",
	"+\t\tconst start = { command: options.command ?? command,",
	"+\t\tconst kept = keep === true ? await startKept(start)",
	"+\t\tfor (const id of ids) registry[\"observeId\"](id);",
	"+\t\tif (this.closed || this.closing > 0) return null;",
	"+\t\tconst { cols = DEFAULT_COLS, rows = DEFAULT_ROWS } = kept;",
	"+\t\tconst options = { command, cols, rows,",
	"+\t\tregistry[\"addEntry\"](id, runtime.session, command);",
	"+\t\tif (runtime?.kept === undefined || runtime.exited) return;",
	"+\t\truntime.kept.detach();",
	"+\t\tthis.registry?.[\"removeEntry\"](id);",
	"+\t\t\t...(kept === undefined ? {} : keptBackend(kept)),",
	"+\t\t\t...(this.kept === undefined ? {} : { kept: this.keptRecord(this.kept) }),",
	"+\t\treturn this.goLine === undefined ? record :",
	"+\t\tfor (const id of this.#backgrounds.keys()) this.manager.leave(id);",
	"+\t\tawait keptCommands.hold(",
	"+\t\t\t\tif (session.runtime?.kept !== undefined && (await keptCommands.attach(session)))",
	"+\t\tkeptCommands.attached();",
	"+\tconst others = state.backgroundSessions.filter(",
	"+\t\t\tif (session.runtime?.kept !== undefined && (await confirmOwner(",
	"+\tif (session.outcome === \"unreached\")",
	"+\t\t\t\tfor (const record of commands) record();",
	"+\t\t\tawait Promise.race([commandsBack.promise, state.restoreInFlight]);",
	"+\tif (!isObj(value)) invalid(",
	"+\t\ttoken: str(value, \"token\"),",
	"+\t\t...(value.goLine === undefined ? {} :",
	"+\t\t...(value.kept === undefined ? {} :",
	"+\t\tkeep: request.kind === \"bash\",",
	"+\t\tkeep: target.keep,",
	"+\t\tconst attestation = attestSessionSpawn(request.sessionId, session.pid,",
	"+\tif (attached === null) return null;",
	"+\t\t\t\t\t\thold: (ids) => bundle.manager.holdIds(ids),",
	"+\t\treturn await writeRecord(dir, path, sessionId, pid, await identity, options.hostPid",
	"+\t\tif (event.handoff === true) bundle?.handOver();",
	"+\t\t\t\t...(this.session.handedOver ? { handoff: true } : {}),",
	"+\t\t\t\tif (host.draining && entry?.runtime) entry.runtime.session.handedOver = true;",
	"+\tif (handoff && session !== undefined) session.handedOver = true;",
].map((anchor) => ({ file: PATCH, anchor, lines: 1 }));
// apply-patch checks hunk line counts, so every mutant rewrites one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "time-limit-lost", pattern: /rows, timeoutMs \};/g, replace: () => "rows };" },
	{ name: "ids-not-held", pattern: /for \(const id of ids\) registry\["observeId"\]\(id\);/g, replace: () => "" },
	{ name: "size-lost", pattern: /\} = kept;/g, replace: () => "} = {} as KeptCommand;" },
	{ name: "echo-comes-back", pattern: /redactSecretsInOutput, goLine \};/g, replace: () => "redactSecretsInOutput };" },
	{ name: "secrets-shown", pattern: /redactSecretsInOutput, goLine \};/g, replace: () => "goLine };" },
	{ name: "entry-not-added", pattern: /registry\["addEntry"\]\(id, runtime\.session, command\);/g, replace: () => "" },
	{ name: "not-detached", pattern: /runtime\.kept\.detach\(\);/g, replace: () => "" },
	{ name: "entry-stays", pattern: /this\.registry\?\.\["removeEntry"\]\(id\);/g, replace: () => "" },
	{ name: "none-left", pattern: /this\.manager\.leave\(id\);/g, replace: () => "void id;" },
	{ name: "hold-not-asked", pattern: /await keptCommands\.hold\(state\.backgroundSessions\.map\(\(session\) => session\.id\)\);/g, replace: () => "" },
	{ name: "back-not-told", pattern: /keptCommands\.attached\(\);/g, replace: () => "" },
	{ name: "back-reported-too", pattern: /!back\.has\(session\)/g, replace: () => "true" },
	{ name: "not-recorded", pattern: /\brecord\(\);/g, replace: () => "void record;" },
	{ name: "opens-at-once", pattern: /await Promise\.race\(\[commandsBack\.promise, state\.restoreInFlight\]\);/g, replace: () => "" },
	{ name: "hold-not-wired", pattern: /hold: \(ids\) => bundle\.manager\.holdIds\(ids\),/g, replace: () => "hold: async () => {}," },
	{ name: "token-unchecked", pattern: /token: str\(value, "token"\)/g, replace: () => "token: value.token as string" },
	{ name: "keep-not-passed", pattern: /keep: target\.keep,/g, replace: () => "" },
	{ name: "keeper-not-named", pattern: /hostPid: created\.runtime\.kept\?\.keeperPid/g, replace: () => "" },
	{ name: "host-ignored", pattern: /options\.hostPid \?\? process\.pid/g, replace: () => "process.pid" },
];
