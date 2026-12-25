import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// senpi#7685, the monitor-wake-pause patch. A monitor wakes the model for every line it matches. Five wakes in a row that the
// model answers without a tool call pause the monitors in the last one, as in 5.1.79: 5.1.188 only made each next wake wait
// longer. A tool call or a message of the operator starts the count again, and such a message also resumes paused monitors.
export const PATCH = patchFile("senpi", "monitor-wake-pause");
const DIR = "packages/coding-agent/src/core/extensions/builtin/terminal";
const NOTIFY = `${DIR}/monitor-notify.ts`, EXTENSION = `${DIR}/extension.ts`, PROMPT = `${DIR}/prompt.ts`, SHARED = `${DIR}/shared.ts`;
const PAUSED = "Monitor paused after repeated updates.";

type Event = { readonly type: "line"; readonly id: string; readonly description: string; readonly line: string }
	| { readonly type: "summary"; readonly id: string; readonly description: string; readonly summary: string };
interface Message { readonly content: string }
interface Delivery { readonly triggerTurn?: boolean; readonly deliverAs?: string }
interface Notifier { notifyEvent(event: Event): void; noteActivity(): void; rearm(id: string): void }
interface Tool { readonly name: string; execute(id: string, input: object, signal: undefined, update: undefined, ctx: object): Promise<{ readonly content: readonly { readonly text: string }[]; readonly details?: { readonly bash_id?: string } }> }
type Handler = (event: object, ctx: object) => unknown;
export interface Modules {
	readonly MonitorNotifier: new (deps: object) => Notifier;
	readonly registerTerminalExtension: (pi: object) => void;
	readonly prompt: Readonly<Record<string, unknown>>;
	/** How the notice of the runaway guard, a pause and no completion, begins. */
	readonly runaway: string;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const placed = await importPlaced(await patchedSource(src, root, "senpi", "monitor-wake-pause", options), [NOTIFY, EXTENSION, PROMPT, SHARED]);
	return { MonitorNotifier: placed[NOTIFY]!.MonitorNotifier as Modules["MonitorNotifier"],
		registerTerminalExtension: placed[EXTENSION]!.registerTerminalExtension as Modules["registerTerminalExtension"], prompt: placed[PROMPT]!,
		runaway: String(placed[SHARED]!.RUNAWAY_PAUSE_SUMMARY_PREFIX) };
}

/** The notifier on a clock of its own. `wake` sends one line and lets the rate limit pass, so the line is one wake. */
function notifier(m: Modules, settings: Readonly<Record<string, number>> = {}, mode = "wake") {
	let now = 0;
	let tasks: { readonly at: number; readonly run: () => void }[] = [];
	const sent: { readonly at: number; readonly text: string; readonly delivery: Delivery }[] = [], paused: string[][] = [];
	const one = new m.MonitorNotifier({
		sendMessage: (message: Message, delivery: Delivery) => sent.push({ at: now, text: message.content, delivery }),
		getContext: () => ({ mode: "rpc", model: { id: "m", api: "openai-completions" } }), getMode: () => mode,
		getSettings: () => ({ coalesceWindowMs: 10, rateLimitMs: 100, maxLinesPerInjection: 50, maxCharsPerInjection: 4096, wakeBudget: 5, wakesPerHour: 12, ...settings }),
		pauseMonitors: (ids: readonly string[]) => { paused.push([...ids]); return ids; },
		scheduler: { now: () => now, setTimeout: (run: () => void, delay: number) => { const task = { at: now + delay, run }; tasks.push(task); return task; },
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
	const line = (id: string, text: string) => one.notifyEvent({ type: "line", id, description: id, line: text });
	const summary = (id: string, text: string) => one.notifyEvent({ type: "summary", id, description: id, summary: text });
	return { one, sent, paused, advance, line, summary, wake: (id: string, text: string) => { line(id, text); advance(100); } };
}
const wakes = (n: ReturnType<typeof notifier>, count: number, id = "busy") => { for (let i = 1; i <= count; i += 1) n.wake(id, `${id}-${i}`); };

/** The terminal extension on a host of its own, with a budget of one wake, so no clock decides what happens. */
async function terminal(m: Modules, run: (host: { readonly wake: () => Promise<string>; readonly line: (text: string) => void; readonly input: () => Promise<void>; readonly muted: () => Promise<boolean> }) => Promise<void>): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-monitor-pause-"))), agentDir = join(dir, "agent"), file = join(dir, "lines");
	mkdirSync(agentDir);
	writeFileSync(file, "");
	writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ terminal: { monitorCoalesceWindowMs: 1, monitorRateLimitMs: 1, monitorWakeBudget: 1 } }));
	const handlers = new Map<string, Handler[]>(), tools = new Map<string, Tool>(), sent: string[] = [];
	let arrived = Promise.withResolvers<void>();
	const known: Record<string, unknown> = {
		on: (name: string, handler: Handler) => { handlers.set(name, [...handlers.get(name) ?? [], handler]); },
		registerTool: (tool: Tool) => { tools.set(tool.name, tool); },
		sendMessage: (message: Message) => { sent.push(message.content); arrived.resolve(); },
		getActiveTools: () => [], isLoopRemote: () => false, events: { on: () => () => {}, emit: () => {} }, rpc: { emit: () => {} },
	};
	const loose = (target: Record<string, unknown>): object => new Proxy(target, { get: (own, key) => key in own ? own[key as string] : () => undefined });
	const ctx = loose({ cwd: dir, agentDir, mode: "rpc", hasUI: false, model: { id: "m", api: "openai-completions" }, isProjectTrusted: () => true, isIdle: () => true,
		ui: loose({}), sessionManager: loose({ getSessionId: () => "s1", getSessionFile: () => undefined, getEntries: () => [], getBranch: () => [], getSessionDir: () => dir, getCwd: () => dir }) });
	const fire = async (name: string, event: object = {}) => { for (const handler of handlers.get(name) ?? []) await handler({ type: name, ...event }, ctx); };
	const use = (name: string, input: object) => tools.get(name)!.execute("call-1", input, undefined, undefined, ctx);
	m.registerTerminalExtension(loose(known));
	try {
		await fire("session_start", { reason: "startup" });
		const started = await use("monitor", { description: "lines", command: `tail -n +1 -f ${JSON.stringify(file)}` });
		const id = started.details?.bash_id;
		ok(id, JSON.stringify(started));
		await run({
			wake: async () => {
				const limit = setTimeout(() => arrived.reject(new Error("engine_source_monitor_wake_missing")), 20_000);
				try { await arrived.promise; } finally { clearTimeout(limit); }
				arrived = Promise.withResolvers<void>();
				return sent.at(-1) ?? "";
			},
			line: (text) => appendFileSync(file, `${text}\n`),
			input: () => fire("input", { source: "rpc", text: "go on" }),
			muted: async () => (await use("bash_output", { bash_id: id })).content.some((block) => block.text.includes("monitor muted")),
		});
	} finally {
		await fire("session_shutdown", { reason: "quit" });
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the fifth wake in a row pauses the monitor in it, says so, and leaves another monitor alone",
		run(m) {
			const n = notifier(m);
			wakes(n, 4);
			deepStrictEqual([n.sent.length, n.paused], [4, []]);
			n.wake("busy", "busy-5");
			deepStrictEqual([n.sent.length, n.paused], [5, [["busy"]]]);
			deepStrictEqual(n.sent.map(({ text }) => text.includes(PAUSED)), [false, false, false, false, true]);
			ok(n.sent[4]!.text.includes("busy-5"));
			n.wake("quiet", "quiet-1");
			deepStrictEqual([n.sent.length, n.sent[5]!.text.includes("quiet-1"), n.sent[5]!.text.includes(PAUSED)], [6, true, false]);
		},
	},
	{
		name: "every wake keeps the base pace, also after the pause",
		run(m) {
			const n = notifier(m);
			wakes(n, 5);
			n.one.rearm("busy");
			wakes(n, 5);
			deepStrictEqual(n.sent.map(({ at }) => at).slice(1).map((at, i) => at - n.sent[i]!.at <= 100), Array(9).fill(true));
			strictEqual(n.paused.length, 2);
		},
	},
	{
		name: "a tool call or a message starts the count again, and so does a quiet spell",
		run(m) {
			const n = notifier(m);
			wakes(n, 4);
			n.one.noteActivity();
			wakes(n, 4);
			n.advance(201);
			wakes(n, 4);
			deepStrictEqual([n.sent.length, n.paused], [12, []]);
			// One and a half times the rate limit is no quiet spell yet.
			n.advance(50);
			n.wake("busy", "last");
			deepStrictEqual(n.paused, [["busy"]]);
		},
	},
	{
		name: "a completion starts the count again and never pauses; the notice of the runaway guard does neither",
		run(m) {
			const n = notifier(m, { wakeBudget: 2 });
			n.wake("busy", "1");
			n.summary("other", "exited with code 0");
			n.advance(100);
			n.wake("busy", "2");
			deepStrictEqual(n.paused, []);
			n.wake("busy", "3");
			deepStrictEqual(n.paused, [["busy"]]);
			n.wake("busy", "4");
			n.summary("flood", `${m.runaway} flood`);
			n.advance(100);
			deepStrictEqual([n.paused.length, n.paused[1]], [2, ["flood"]]);
		},
	},
	{
		name: "the wake that pauses reaches a running turn even where wakes wait for the next one",
		run(m) {
			const n = notifier(m, { wakeBudget: 2 }, "next-turn");
			wakes(n, 2);
			deepStrictEqual(n.sent.map(({ delivery }) => delivery.deliverAs), ["followUp", "steer"]);
		},
	},
	{
		name: "the pause notice fits into the limit of a wake together with the lines",
		run(m) {
			const n = notifier(m, { wakeBudget: 1, maxCharsPerInjection: 400 });
			for (let i = 0; i < 30; i += 1) n.line("busy", `line ${i} ${"x".repeat(20)}`);
			n.advance(100);
			ok(n.sent[0]!.text.length <= 400, String(n.sent[0]!.text.length));
			ok(n.sent[0]!.text.includes(PAUSED));
		},
	},
	{
		name: "in a session the monitor is muted after the wake, and the operator's next message resumes it",
		run: (m) => terminal(m, async (host) => {
			host.line("one");
			ok((await host.wake()).includes(PAUSED));
			strictEqual(await host.muted(), true);
			await host.input();
			strictEqual(await host.muted(), false);
			host.line("two");
			ok((await host.wake()).includes("two"));
		}),
	},
	{
		name: "the model is told that repeated wakes pause a monitor",
		run(m) {
			const build = m.prompt.buildTerminalPromptSection as (options: object) => string;
			// The short section says so on both engines; the full one said "paced, never muted".
			const text = build({ evalOnly: false, sharedSections: "full" });
			strictEqual(text.includes("repeated monitor-only wakes pause the noisy monitor(s)"), true);
			strictEqual(text.includes("never muted"), false);
		},
	},
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "up to four wakes go out one by one at the base pace, and lines of one moment share a wake",
		run(m) {
			const n = notifier(m);
			n.line("busy", "a");
			n.line("busy", "b");
			n.advance(100);
			wakes(n, 3);
			deepStrictEqual([n.sent.length, n.paused], [4, []]);
			ok(n.sent[0]!.text.includes("a\nb"));
		},
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+		if (this.#lastWakeAt !== undefined && now - this.#lastWakeAt > settings.rateLimitMs * QUIET_GAP_MULTIPLIER)", lines: 3 },
	{ file: PATCH, anchor: "+		this.#count = ended ? 0", lines: 1 },
	{ file: PATCH, anchor: "+		const reachesBudget = this.#streak.reachesBudget(now, settings)", lines: 1 },
	{ file: PATCH, anchor: "+			reachesBudget ? WAKE_BUDGET_PAUSE_NOTICE", lines: 1 },
	{ file: PATCH, anchor: "+		delivery.send(content, reachesBudget ?", lines: 2 },
	{ file: PATCH, anchor: "+		if (reachesBudget) this.#deps.pauseMonitors(", lines: 1 },
	{ file: PATCH, anchor: "+		pauseMonitors: (ids) => state.bundle", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "budget-one-later", pattern: /#count \+ 1 >=/g, replace: () => "#count >=" },
	{ name: "quiet-gap-halved", pattern: / \* QUIET_GAP_MULTIPLIER/g, replace: () => "" },
	{ name: "count-kept-after-quiet", pattern: /this\.#count = 0;/g, replace: () => "void 0;" },
	{ name: "pause-dropped", pattern: /this\.#deps\.pauseMonitors\(\[\.\.\.injectedIds\]\)/g, replace: () => "void 0" },
	{ name: "registry-not-paused", pattern: /state\.bundle\?\.monitors\.pause\(ids\) \?\? /g, replace: () => "" },
	{ name: "pause-not-ending", pattern: / \|\| reachesBudget/g, replace: () => "" },
	{ name: "force-dropped", pattern: /forceWake: true, /g, replace: () => "" },
];
