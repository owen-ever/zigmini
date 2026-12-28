import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The monitor-own-stop patch. kill_bash already tells the model that a monitor stopped, so the exit summary of that monitor goes
// with the next turn; before, it woke an idle session for nothing. Every other end of a monitor wakes the session as before.
const NAME = "monitor-own-stop";
export const PATCH = patchFile("senpi", NAME);
const BUILTIN = "packages/coding-agent/src/core/extensions/builtin", DIR = BUILTIN + "/terminal";
const NOTIFY = DIR + "/monitor-notify.ts", REGISTRY = DIR + "/monitor-registry.ts", KILL = DIR + "/tools/kill-bash.ts", EXTENSION = DIR + "/extension.ts";
const DISPATCH = BUILTIN + "/permission-system/dispatch.ts";
const WAKE = { triggerTurn: true, deliverAs: "steer" }, NEXT_TURN = { triggerTurn: false, deliverAs: "nextTurn" };

type Loose = Record<string, unknown>;
interface Exit { readonly exitCode: number | null; readonly signal: null; readonly cancelled: boolean; readonly timedOut: boolean }
interface Registry {
	register(options: object): string;
	registerFile(options: object): Promise<{ readonly id: string }>;
	registerRpc(options: object): Promise<{ readonly id: string }>;
	stopFile(id: string): Promise<boolean>;
	stopRpc(id: string): boolean;
	dispose(): void;
}
interface Tool { readonly name: string; execute(id: string, input: object, signal?: undefined, update?: undefined, ctx?: object): Promise<{ readonly content: readonly { readonly text: string }[]; readonly isError?: boolean; readonly details?: { readonly bash_id?: string } }> }
interface Dispatch {
	requireExternalPermissionAuthority(session: object, constraint: object): void;
	noteAgentExecOwner(session: object, binding: object): void;
	recordAgentHandle(session: object, manager: object, id: string, handle: unknown): void;
}
export interface Modules {
	readonly MonitorNotifier: new (deps: object) => { notifyEvent(event: object): void; dispose(): void };
	readonly MonitorRegistry: new (emit: (event: object) => void) => Registry;
	readonly createKillBashTool: (ctx: object) => Tool;
	readonly registerTerminalExtension: (pi: object) => void;
	readonly dispatch: Dispatch;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const placed = await importPlaced(await patchedSource(src, root, "senpi", NAME, options), [NOTIFY, REGISTRY, KILL, EXTENSION, DISPATCH]);
	return { MonitorNotifier: placed[NOTIFY]!.MonitorNotifier as Modules["MonitorNotifier"], MonitorRegistry: placed[REGISTRY]!.MonitorRegistry as Modules["MonitorRegistry"],
		createKillBashTool: placed[KILL]!.createKillBashTool as Modules["createKillBashTool"],
		registerTerminalExtension: placed[EXTENSION]!.registerTerminalExtension as Modules["registerTerminalExtension"], dispatch: placed[DISPATCH] as unknown as Dispatch };
}

const KILLED: Exit = { exitCode: 143, signal: null, cancelled: true, timedOut: false };
const ENDED: Exit = { exitCode: 0, signal: null, cancelled: false, timedOut: false };
const DEADLINE: Exit = { exitCode: 143, signal: null, cancelled: true, timedOut: true };

/** A watched command whose output and end the guard decides. */
function command() {
	const output = new Set<(chunk: string) => void>(), exits = new Set<() => void>();
	let exit: Exit | null = null;
	return {
		get exited() { return exit !== null; }, get exitResult() { return exit; },
		fullOutput: () => "", onOutput: (listener: (chunk: string) => void) => { output.add(listener); return () => output.delete(listener); },
		session: { onExit: (listener: () => void) => { exits.add(listener); return () => exits.delete(listener); } },
		say: (line: string) => { for (const listener of [...output]) listener(line + "\n"); },
		end: (how: Exit) => { if (exit !== null) return; exit = how; for (const listener of [...exits]) listener(); },
	};
}

/** The engine's registry, notifier and kill_bash tool on a clock and on commands of the guard. */
async function desk(m: Modules, run: (d: ReturnType<typeof build>) => Promise<void>): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-own-stop-")));
	const d = build(m, dir);
	try { await run(d); } finally { d.registry.dispose(); rmSync(dir, { recursive: true, force: true }); }
}
function build(m: Modules, dir: string) {
	let now = 0, tasks: { readonly at: number; readonly run: () => void }[] = [];
	const sent: { readonly text: string; readonly delivery: object }[] = [], settings = { mode: "wake", wakeBudget: 5 };
	const notifier = new m.MonitorNotifier({
		sendMessage: (message: { readonly content: string }, delivery: object) => sent.push({ text: message.content, delivery }),
		getContext: () => ({ mode: "rpc", model: { id: "m" } }), getMode: () => settings.mode, pauseMonitors: () => [],
		getSettings: () => ({ coalesceWindowMs: 10, rateLimitMs: 100, maxLinesPerInjection: 50, maxCharsPerInjection: 4096, wakeBudget: settings.wakeBudget, wakesPerHour: 12 }),
		scheduler: { now: () => now, setTimeout: (go: () => void, delay: number) => { const task = { at: now + delay, run: go }; tasks.push(task); return task; },
			clearTimeout: (task: object) => { tasks = tasks.filter((entry) => entry !== task); } },
	});
	const advance = (ms: number) => {
		for (const end = now + ms; ; ) {
			const next = tasks.filter((task) => task.at <= end).sort((a, b) => a.at - b.at)[0];
			if (next === undefined) { now = end; return; }
			tasks = tasks.filter((task) => task !== next);
			now = next.at;
			next.run();
		}
	};
	const registry = new m.MonitorRegistry((event) => notifier.notifyEvent(event));
	const runtimes = new Map<string, ReturnType<typeof command>>();
	const manager = {
		get size() { return runtimes.size; }, get: (id: string) => runtimes.get(id) ?? null, list: () => [...runtimes].map(([id, runtime]) => ({ id, runtime })),
		stop: async (id: string) => { runtimes.get(id)?.end(KILLED); return runtimes.has(id); },
		// A teardown also starts the ids again.
		teardown: async () => { for (const runtime of runtimes.values()) runtime.end(KILLED); runtimes.clear(); },
	};
	const kill = async (input: object, session?: object) => {
		const answer = await m.createKillBashTool({ manager, monitorRegistry: registry, getSessionContext: () => session === undefined ? undefined : { sessionManager: session } }).execute("call-1", input);
		ok(!answer.isError && answer.content[0]!.text.startsWith("Killed "), JSON.stringify(answer));
	};
	return {
		registry, manager, settings, advance, kill, sent, deliveries: () => sent.map(({ delivery }) => delivery),
		watch: (id: string, description = id) => { const runtime = command(); runtimes.set(id, runtime); registry.register({ id, description, runtime, command: "true" }); return runtime; },
		watchFile: async () => (await registry.registerFile({ description: "a file", path: join(dir, "missing"), event: "create", timeoutMs: 60_000, cwd: dir })).id,
		watchRpc: async () => (await registry.registerRpc({ description: "sessions", target: { kind: "all" }, targetText: "all", events: ["session_status"], exclude: [],
			persistent: true, agentDir: dir, endpoints: async () => [] })).id,
	};
}

/** Fail without the patch. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the summary of a command monitor that kill_bash ended goes with the next turn, with the lines not delivered yet",
		run: (m) => desk(m, async (d) => {
			d.watch("bash_1").say("matched before");
			await d.kill({ bash_id: "bash_1" });
			d.advance(100);
			deepStrictEqual(d.deliveries(), [NEXT_TURN]);
			ok(d.sent[0]!.text.includes("matched before\nwatcher killed"), d.sent[0]!.text);
		}),
	},
	{
		name: "a file and an rpc monitor that kill_bash ended by id do not wake either",
		run: (m) => desk(m, async (d) => {
			for (const id of [await d.watchFile(), await d.watchRpc()]) {
				await d.kill({ bash_id: id });
				d.advance(200);
			}
			deepStrictEqual(d.deliveries(), [NEXT_TURN, NEXT_TURN]);
		}),
	},
	{
		name: "kill_bash with all ends monitors of every kind in one delivery that does not wake",
		run: (m) => desk(m, async (d) => {
			d.watch("bash_1");
			await d.watchFile();
			await d.watchRpc();
			await d.kill({ all: true });
			d.advance(200);
			deepStrictEqual(d.deliveries(), [NEXT_TURN]);
			strictEqual(d.sent[0]!.text.split("watcher killed").length - 1, 3);
		}),
	},
	{
		name: "kill_bash with all in a registered agent's session does not wake it",
		run: (m) => desk(m, async (d) => {
			const session = {};
			m.dispatch.requireExternalPermissionAuthority(session, { role: "agent", agentId: "a", convId: "c" });
			m.dispatch.noteAgentExecOwner(session, { role: "agent", agentId: "a", convId: "c", convEpoch: 1, lifecycleEpoch: 1, durableSessionId: "d", sessionIncarnation: "i", gatewayGeneration: "g" });
			m.dispatch.recordAgentHandle(session, d.manager, "bash_1", d.watch("bash_1"));
			await d.kill({ all: true }, session);
			d.advance(100);
			deepStrictEqual(d.deliveries(), [NEXT_TURN]);
		}),
	},
	{
		name: "lines of another monitor that may not go yet wake the session later on their own",
		run: (m) => desk(m, async (d) => {
			const busy = d.watch("bash_1");
			d.watch("bash_2");
			busy.say("first");
			d.advance(20);
			busy.say("second");
			await d.kill({ bash_id: "bash_2" });
			d.advance(20);
			deepStrictEqual(d.deliveries(), [WAKE, NEXT_TURN]);
			d.advance(200);
			deepStrictEqual(d.deliveries(), [WAKE, NEXT_TURN, WAKE]);
			ok(d.sent[2]!.text.includes("second"));
		}),
	},
	{
		name: "in a session, a real monitor that kill_bash ended reaches the model without starting a turn",
		async run(m) {
			const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-own-stop-"))), agentDir = join(dir, "agent");
			mkdirSync(agentDir);
			writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ terminal: { monitorCoalesceWindowMs: 1, monitorRateLimitMs: 1 } }));
			const handlers = new Map<string, ((event: object, ctx: object) => unknown)[]>(), tools = new Map<string, Tool>();
			const arrived = Promise.withResolvers<{ readonly text: string; readonly delivery: object }>();
			const loose = (target: Loose): object => new Proxy(target, { get: (own, key) => key in own ? own[key as string] : () => undefined });
			const ctx = loose({ cwd: dir, agentDir, mode: "rpc", hasUI: false, model: { id: "m", provider: "p", api: "openai-completions" }, isProjectTrusted: () => true, isIdle: () => true,
				// A watched command gets these as its environment.
				sessionEnv: {}, goalStoreFile: undefined, thinkingLevel: undefined, browserEngine: undefined, ui: loose({}), sessionManager: loose({ getSessionId: () => "s1", getSessionFile: () => undefined, getEntries: () => [], getBranch: () => [], getSessionDir: () => dir, getCwd: () => dir }) });
			const fire = async (name: string, event: object) => { for (const handler of handlers.get(name) ?? []) await handler({ type: name, ...event }, ctx); };
			const use = (name: string, input: object) => tools.get(name)!.execute("call-1", input, undefined, undefined, ctx);
			m.registerTerminalExtension(loose({
				on: (name: string, handler: (event: object, ctx: object) => unknown) => { handlers.set(name, [...handlers.get(name) ?? [], handler]); },
				registerTool: (tool: Tool) => { tools.set(tool.name, tool); },
				sendMessage: (message: { readonly content: string }, delivery: object) => arrived.resolve({ text: message.content, delivery }),
				getActiveTools: () => [], isLoopRemote: () => false, events: { on: () => () => {}, emit: () => {} }, rpc: { emit: () => {} },
			}));
			const limit = setTimeout(() => arrived.reject(new Error("engine_source_monitor_summary_missing")), 20_000);
			try {
				await fire("session_start", { reason: "startup" });
				const started = await use("monitor", { description: "quiet", command: "tail -f /dev/null" });
				const id = started.details?.bash_id;
				ok(id, JSON.stringify(started));
				await use("kill_bash", { bash_id: id });
				const { text, delivery } = await arrived.promise;
				ok(text.includes("watcher killed"), text);
				deepStrictEqual(delivery, NEXT_TURN);
			} finally {
				clearTimeout(limit);
				await fire("session_shutdown", { reason: "quit" });
				rmSync(dir, { recursive: true, force: true });
			}
		},
	},
];

/** Hold on the engine with and without the patch. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a monitor that ends by itself or by its deadline wakes the session, also together with a stopped one",
		run: (m) => desk(m, async (d) => {
			for (const how of [ENDED, DEADLINE]) {
				const own = d.watch("bash_1");
				d.watch("bash_2");
				await d.kill({ bash_id: "bash_2" });
				own.end(how);
				d.advance(200);
			}
			deepStrictEqual(d.deliveries(), [WAKE, WAKE]);
			for (const { text } of d.sent) ok(text.includes("bash_1") && text.includes("bash_2"), text);
		}),
	},
	{
		name: "a line of a running monitor wakes the session, also together with a stopped one",
		run: (m) => desk(m, async (d) => {
			d.watch("bash_1").say("news");
			d.watch("bash_2");
			await d.kill({ bash_id: "bash_2" });
			d.advance(100);
			deepStrictEqual(d.deliveries(), [WAKE]);
			ok(d.sent[0]!.text.includes("news") && d.sent[0]!.text.includes("watcher killed"));
		}),
	},
	{
		name: "the wake that uses up the budget still reaches a running turn",
		run: (m) => desk(m, async (d) => {
			Object.assign(d.settings, { mode: "next-turn", wakeBudget: 1 });
			d.watch("bash_1").say("news");
			d.advance(100);
			deepStrictEqual(d.deliveries(), [WAKE]);
		}),
	},
	{
		name: "an end before kill_bash, or a deadline that is faster than its kill, still wakes",
		run: (m) => desk(m, async (d) => {
			d.watch("bash_1").end(ENDED);
			await d.kill({ bash_id: "bash_1" });
			d.advance(200);
			const late = d.watch("bash_2"), stop = d.manager.stop;
			d.manager.stop = async (id) => { late.end(DEADLINE); return stop(id); };
			await d.kill({ bash_id: "bash_2" });
			d.advance(200);
			deepStrictEqual(d.deliveries(), [WAKE, WAKE]);
			ok(d.sent[1]!.text.includes("killed at deadline"), d.sent[1]!.text);
		}),
	},
	{
		name: "a stop that is not kill_bash wakes as before",
		run: (m) => desk(m, async (d) => {
			d.watch("bash_1");
			d.watch("bash_2");
			const file = await d.watchFile(), rpc = await d.watchRpc();
			await d.kill({ bash_id: "bash_2" });
			d.advance(200);
			d.sent.length = 0;
			for (const stop of [() => d.manager.stop("bash_1"), () => d.registry.stopFile(file), async () => d.registry.stopRpc(rpc)]) {
				strictEqual(await stop(), true);
				d.advance(200);
			}
			deepStrictEqual(d.deliveries(), [WAKE, WAKE, WAKE]);
		}),
	},
	{
		name: "the end of the engine or a move to the next one is no stop by the model",
		run: (m) => desk(m, async (d) => {
			d.watch("bash_1").say("matched before");
			await d.watchFile();
			await d.watchRpc();
			d.registry.dispose();
			d.advance(200);
			deepStrictEqual(d.deliveries(), [WAKE]);
			ok(!d.sent[0]!.text.includes("watcher killed"), d.sent[0]!.text);
		}),
	},
	{
		name: "a new monitor with the id of a killed one wakes, and so does an end whose id a killed one took over",
		run: (m) => desk(m, async (d) => {
			d.watch("bash_1", "old");
			await d.kill({ all: true });
			d.watch("bash_1", "new").say("news");
			d.advance(200);
			await d.kill({ all: true });
			d.advance(200);
			d.sent.length = 0;
			d.watch("bash_1", "old").end(ENDED);
			await d.kill({ all: true });
			d.watch("bash_1", "new");
			await d.kill({ all: true });
			d.advance(200);
			deepStrictEqual(d.deliveries(), [WAKE]);
			ok(d.sent[0]!.text.includes("watcher completed"), d.sent[0]!.text);
		}),
	},
	{
		name: "the first line of a new monitor with the id of a killed one wakes",
		run: (m) => desk(m, async (d) => {
			d.watch("bash_1", "old");
			await d.kill({ all: true });
			d.watch("bash_1", "new").say("news");
			d.advance(200);
			deepStrictEqual(d.deliveries(), [WAKE]);
			ok(d.sent[0]!.text.includes("news"));
		}),
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+		const isOwnStop = (event", lines: 4 },
	{ file: PATCH, anchor: "+		delivery.send(content, reachesBudget ?", lines: 1 },
	{ file: PATCH, anchor: "+		for (const record of [...this.#commands.values()", lines: 2 },
	{ file: PATCH, anchor: "+			record.ownStop === true && event.type", lines: 2 },
	{ file: PATCH, anchor: "+	ctx.monitorRegistry?.markOwnStop(ids);", lines: 1 },
	{ file: PATCH, anchor: "+				ctx.monitorRegistry?.markOwnStop();", lines: 1 },
	{ file: PATCH, anchor: "+			ctx.monitorRegistry?.markOwnStop([sessionId]);", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "one-is-enough", pattern: /\.every\(/g, replace: () => ".some(" },
	{ name: "next-turn-dropped", pattern: /nextTurn: ownStop, /g, replace: () => "" },
	{ name: "deadline-as-kill", pattern: /\(\?! at deadline\)/g, replace: () => "" },
	{ name: "mark-dropped", pattern: /ctx\.monitorRegistry\?\.markOwnStop\([^)]*\);/g, replace: () => "" },
	{ name: "all-marked", pattern: /ids\.includes\(record\.id\)/g, replace: () => "true" },
	{ name: "files-not-marked", pattern: /\.\.\.this\.#files\.values\(\), /g, replace: () => "" },
	{ name: "rpc-not-marked", pattern: /, \.\.\.\(this\.#rpc\?\.values\(\) \?\? \[\]\)/g, replace: () => "" },
];
