import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { type Endpoint, load as loadHost, type Modules, onEndpoint, OPENED, openSession, type Session, sessionFile, within } from "./restart-contract.guards.ts";

// Bug 980: the monitor-handover patch. The engine collects the results of a watch for two seconds before it tells the model, and it
// threw them away when it closed the session: for an update, an unload, a close_session, a session switch or a reload. The guards
// run real sessions on a scripted model with the engine's own terminal extension and close them with the host's own teardown. The
// first engine collects for a minute, so a result always still waits when its session closes; the next one tells at once.
const NAME = "monitor-handover";
export const PATCH = patchFile("senpi", NAME);
const CORE = "packages/coding-agent/src/core", RPC = "packages/coding-agent/src/modes/rpc", TERMINAL = CORE + "/extensions/builtin/terminal";
const SDK = CORE + "/sdk.ts", RUNTIME = CORE + "/agent-session-runtime.ts", HOLD = CORE + "/engine-turn-hold.ts", SETTLED = CORE + "/agent-settled-delivery.ts", TEARDOWN = RPC + "/session-teardown.ts";
const EXTENSION = TERMINAL + "/extension.ts", RESTORE = TERMINAL + "/restore-session.ts", MANIFEST = TERMINAL + "/terminal-manifest.ts";
export const load = (src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> =>
	loadHost(src, root, { ...options, patch: NAME, also: [RUNTIME, HOLD, SETTLED, TEARDOWN, EXTENSION, RESTORE, MANIFEST] });

type Loose = Record<string, unknown>;
interface Tool { execute(id: string, input: object, signal: undefined, update: undefined, ctx: object): Promise<{ readonly isError?: boolean; readonly details?: { readonly bash_id?: string } }> }
interface Extension { readonly tools: Map<string, { readonly definition: Tool }>; readonly handlers: Map<string, readonly (() => unknown)[]> }
interface Bus { on(channel: string, listener: (event: Loose) => void): void }
type Live = Session & { readonly sessionManager: { getSessionId(): string }; readonly extensionRunner: { createContext(): object }; readonly settingsManager: object; readonly agent: { steeringMode: string; steer(message: object): void };
	readonly _agentSettledDelivery: { deferTriggerTurn(...args: unknown[]): boolean }; handedOver: boolean; prompt(text: string, options?: object): Promise<void>; sendCustomMessage(message: object, options: object): Promise<void>; abort(): Promise<void>; beginClose(): void; requestStepHandoff(): void; awaitOpenAnswer(): (opened: boolean) => void; recordClosedOnRequest(record: object): void };
const call = <T>(owner: Loose | undefined, name: string, ...args: unknown[]): T => (owner![name] as (...args: unknown[]) => T)(...args);
/** A window for `open`: this engine still collects when its session closes, or tells at once. It takes two lines of a watch, the rest is overflow. */
const COLLECT = { monitorCoalesceWindowMs: 60_000, monitorMaxLinesPerInjection: 2 }, AT_ONCE = { monitorCoalesceWindowMs: 1 };
interface Rig {
	readonly answers?: readonly unknown[];
	/** Another agent_settled handler. */
	readonly settled?: () => Promise<void>;
	/** How long a watch that started again must run to count as restored. */
	readonly graceMs?: number;
	readonly before?: (session: Live) => void;
}

const LONGEST_LIST = 100_000;
/** Runs a close that may not fill a list without end. Nobody can stop such a loop from outside, and a mutant took all memory of the computer that way. */
async function withListLimit(run: () => Promise<void>): Promise<void> {
	const own = Array.prototype.push;
	Array.prototype.push = function (...items) {
		if (this.length > LONGEST_LIST) throw new Error("engine_source_list_without_end");
		return own.apply(this, items);
	};
	try { await run(); } finally { Array.prototype.push = own; }
}

/** The session file `path` open in an engine that tells the results of watches after `window`. */
async function open(m: Modules, t: Endpoint, path: string, window: object, { answers, settled, graceMs = 1, before }: Rig = {}) {
	mkdirSync(join(t.dir, "agent"), { recursive: true });
	writeFileSync(join(t.dir, "agent", "settings.json"), JSON.stringify({ terminal: { monitorRateLimitMs: 1, ...window } }));
	(m.core[RESTORE]!.restoreSessionTestHooks as { graceMs?: number }).graceMs = graceMs;
	const compat = m.stock["compat.ts"]!;
	let faux: { setResponses(answers: readonly unknown[]): void } | undefined, terminal: Extension | undefined, bus: Bus | undefined;
	const rigged: Modules = { ...m, stock: { ...m.stock, "compat.ts": { ...compat, registerFauxProvider: (options: unknown) => faux = call(compat, "registerFauxProvider", options) } },
		core: { ...m.core, [SDK]: { ...m.core[SDK], createAgentSession: async (options: { readonly resourceLoader: { getExtensions(): { readonly extensions: readonly object[]; readonly eventBus: Bus; readonly runtime: object } } }) => {
			const own = options.resourceLoader.getExtensions();
			bus = own.eventBus;
			terminal = await call<Promise<Extension>>(m.stock["loader.ts"], "loadExtensionFromFactory", m.core[EXTENSION]!.registerTerminalExtension, t.dir, bus, own.runtime, "<inline:terminal>");
			if (settled !== undefined) terminal.handlers.set("agent_settled", [settled]);
			const extensions = { ...own, extensions: [...own.extensions, terminal] };
			if (answers !== undefined) faux!.setResponses(answers);
			return call(m.core[SDK], "createAgentSession", { ...options, resourceLoader: { ...options.resourceLoader, getExtensions: () => extensions } });
		} } } };
	const opened = await openSession(rigged, t, path, OPENED, (session) => {
		const bind = session.bindExtensions.bind(session), nothing = () => undefined;
		session.bindExtensions = (bindings) => bind({ ...bindings, uiContext: { notify: nothing, setStatus: nothing, setWidget: nothing } });
		before?.(session as Live);
	});
	const session = opened.session as Live;
	const ended: Loose[] = [], fired = new Map<unknown, number>();
	let changed = Promise.withResolvers<void>();
	const note = () => { changed.resolve(); changed = Promise.withResolvers(); };
	bus!.on("terminal_monitor_ended", (event) => { ended.push(event); note(); });
	bus!.on("terminal_monitor_state", (event) => { for (const watch of event.monitors as { readonly id: string; readonly fireCount: number }[]) fired.set(watch.id, watch.fireCount); note(); });
	session.subscribe((event) => { if (event.type === "agent_idle") note(); });
	const until = async (what: string, done: () => boolean) => { while (!done()) await within(what, changed.promise); };
	const use = async (name: string, input: object) => {
		const answer = await terminal!.tools.get(name)!.definition.execute("call-1", input, undefined, undefined, session.extensionRunner.createContext());
		ok(!answer.isError, JSON.stringify(answer));
		return answer.details?.bash_id;
	};
	return {
		session, turn: opened.turn, requests: opened.requests, use,
		watch: (description: string, command: string) => use("monitor", { description, command, persistent: true }),
		/** The ends of `count` watches, or `count` lines of the watch `id`, are with the notifier. */
		ends: (count: number) => until("the end of a watch", () => ended.length >= count),
		prints: (id: string | undefined, count = 1) => until("a line of the watch", () => (fired.get(id) ?? 0) >= count),
		/** The model was asked with `text`, and that turn has ended. */
		wakes: (text: string) => until(text + " in a request", () => session.isIdle && opened.requests().some((request) => request.includes(text))),
		/** What the model was told about watches and commands, from the session file. */
		told: async () => (await session.sessionManager.getBranch()).filter((entry) => /^senpi-(?:monitor|terminal):notification$/.test(String(entry.customType))).map((entry) => String(entry.content)),
		/** The watches on the saved list, once this open has decided what it brings back. */
		async saved() {
			await call<Promise<void>>(m.core[RESTORE], "whenRestoreDecided", session.sessionManager.getSessionId());
			const list = await call<{ read(): Promise<{ readonly monitors: readonly { readonly untold?: readonly string[] }[] } | null> }>(m.core[MANIFEST], "createTerminalManifestStore", session.sessionManager).read();
			return list?.monitors ?? [];
		},
		/** Closes the session as the host does for close_session; `moves` for a session an update takes to the next engine. */
		async close(moves = false, closeCause?: object) {
			if (moves) { session.requestStepHandoff(); session.handedOver = true; }
			const Runtime = m.core[RUNTIME]!.AgentSessionRuntime as new (...args: unknown[]) => object;
			const entry = { state: "open", attachments: 1, closeCause, lifecycleMutex: Promise.resolve(), scope: {}, runtime: new Runtime(session, { settingsManager: session.settingsManager }, () => { throw new Error("engine_source_no_new_runtime"); }) };
			const host = { closeGraceMs: 20_000, get: () => entry, delete() {}, releaseReservation: async () => {}, markDetached() {}, now: Date.now, sync() {} };
			call(m.rpc[TEARDOWN], "beginSessionClose", host, "h");
			await withListLimit(() => call<Promise<void>>(m.rpc[TEARDOWN], "closeMarkedSession", host, "h"));
		},
	};
}
type Opened = Awaited<ReturnType<typeof open>>;

/** A command that waits for a line in the pipe `<dir>/<name>`, and the write that ends the wait. */
function gate(t: Endpoint, name: string) {
	const path = join(t.dir, name);
	if (Bun.spawnSync(["/usr/bin/mkfifo", path]).exitCode !== 0) throw new Error("engine_source_mkfifo_failed:" + name);
	return {
		wait: `read -r _ < '${path}'`,
		// Not spawnSync: the engine tells a command to start from its event loop, and until then nobody reads the pipe.
		go: async () => { strictEqual(await within("the open gate of " + name, Bun.spawn(["/bin/sh", "-c", `echo go > '${path}'`]).exited), 0); },
	};
}
/** Starts a command watch that ends with `result` and lets it end. */
async function result(t: Endpoint, engine: Opened, name: string, text: string, count = 1): Promise<void> {
	const { wait, go } = gate(t, name);
	await engine.watch(name, `${wait}; echo '${text}'`);
	await go();
	await engine.ends(count);
}
const times = (texts: readonly string[], what: string): number => texts.join("\n").split(what).length - 1;
/** The closed engine left each of `results` in the session file. */
function recorded(path: string, results: readonly string[]): void {
	const file = readFileSync(path, "utf8");
	for (const text of results) ok(file.includes(text), "the closed session does not have " + text);
}
/** Opens the session again and lets a person write: each of `wakes` woke the session before that, and no result is told a second time. */
async function toldOnce(m: Modules, t: Endpoint, path: string, results: readonly string[], wakes = results): Promise<Opened> {
	const next = await open(m, t, path, AT_ONCE);
	for (const text of wakes) await next.wakes(text);
	await within("a person's turn", next.session.prompt("go on"));
	const told = await next.told();
	deepStrictEqual(results.map((text) => times(told, text)), results.map(() => 1), told.join("\n"));
	return next;
}
const say = (m: Modules, text: string) => call<object>(m.stock["compat.ts"], "fauxAssistantMessage", text);
/** `name` of `owner` also settles the promise this returns, after the call. */
function called(owner: object, name: string): Promise<void> {
	const { promise, resolve } = Promise.withResolvers<void>();
	const own = (owner as Loose)[name] as (...args: unknown[]) => unknown;
	(owner as Loose)[name] = (...args: unknown[]) => { const answer = own.apply(owner, args); resolve(); return answer; };
	return promise;
}

/** The terminal extension alone, for a reload: the runner of a session puts a new one in its place, and only the parked bundle goes from one to the other. */
async function reloading(m: Modules, run: (start: (window: object, reason: string) => Promise<Reloaded>, dir: string) => Promise<void>): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-monitor-handover-")));
	const loose = (own: Loose) => new Proxy(own, { get: (target, key) => typeof key === "string" && key in target ? target[key] : () => undefined });
	const sessionManager = { getSessionId: () => "reloads", getSessionDir: () => join(dir, "sessions"), getSessionFile: () => undefined };
	mkdirSync(join(dir, "agent"));
	try {
		await run(async (window, reason) => {
			writeFileSync(join(dir, "agent", "settings.json"), JSON.stringify({ terminal: { monitorRateLimitMs: 1, ...window } }));
			const handlers = new Map<string, (event: object, ctx: object) => unknown>(), tools = new Map<string, Tool>(), sent: string[] = [];
			let fires = 0, changed = Promise.withResolvers<void>();
			const note = () => { changed.resolve(); changed = Promise.withResolvers(); };
			const emit = (channel: string, event: { readonly monitors?: readonly { readonly fireCount: number }[] }) => {
				if (channel === "terminal_monitor_ended") fires++;
				if (channel === "terminal_monitor_state") fires = Math.max(fires, ...event.monitors!.map(({ fireCount }) => fireCount));
				note();
			};
			const ctx = { cwd: dir, agentDir: join(dir, "agent"), mode: "rpc", model: { api: "openai-responses", provider: "p", id: "m" }, thinkingLevel: "high", goalStoreFile: join(dir, "goals.json"),
				browserEngine: "aside", sessionEnv: {}, isProjectTrusted: () => false, ui: loose({}), sessionManager };
			call(m.core[EXTENSION], "registerTerminalExtension", loose({ events: { on: () => () => {}, emit }, rpc: undefined, isLoopRemote: () => false, getActiveTools: () => [],
				sendMessage: (message: { readonly content: string }) => { sent.push(message.content); note(); },
				on: (name: string, handler: (event: object, ctx: object) => unknown) => { handlers.set(name, handler); }, registerTool: (tool: Tool & { readonly name: string }) => { tools.set(tool.name, tool); } }));
			const fire = async (type: string, why: string) => { await handlers.get(type)!({ type, reason: why }, ctx); };
			await fire("session_start", reason);
			return { sent, use: async (name, input) => { ok(!(await tools.get(name)!.execute("call-1", input, undefined, undefined, ctx)).isError); }, end: (why) => fire("session_shutdown", why),
				until: async (done) => { while (!done({ fires })) await within("the watches of a reloaded session", changed.promise); } };
		}, dir);
	} finally { rmSync(dir, { recursive: true, force: true }); }
}
interface Reloaded {
	readonly sent: readonly string[];
	use(name: string, input: object): Promise<void>;
	/** `fires`: the events of its watch so far. */
	until(done: (seen: { readonly fires: number }) => boolean): Promise<void>;
	end(reason: string): Promise<void>;
}

const JOINED = ["RESULT-WATCH-1", "RESULT-WATCH-2", "RESULT-COMMAND"];
/** A session whose running turn has the results `JOINED` in its queue, behind words of a person; the model does not answer until the turn is cut. */
async function joined(m: Modules, t: Endpoint, name: string) {
	const path = sessionFile(m, t, {}), asked = Promise.withResolvers<void>();
	const first = await open(m, t, path, AT_ONCE, { answers: [(_context: unknown, options: { readonly signal: AbortSignal }) => new Promise((resolve) => {
		options.signal.addEventListener("abort", () => resolve(say(m, "cut")), { once: true });
		asked.resolve();
	})] });
	const turn = first.session.prompt("Do the work");
	await within("the model request", asked.promise);
	// The turn takes one message at a time, so only the words of the person are next.
	first.session.agent.steeringMode = "one-at-a-time";
	await first.session.prompt("And this", { streamingBehavior: "steer" });
	for (const [index, text] of JOINED.entries()) {
		const queued = called(first.session.agent, "steer");
		if (index < 2) await result(t, first, `${name}-${index}`, text, index + 1);
		else await first.use("bash", { command: `echo ${text}`, run_in_background: true });
		await within(text + " in the queue of the turn", queued);
	}
	return { path, first, turn };
}

/** The holds of a session on a file of `entries`, as the session keeps them; `tell` is a wake of the monitors that this hold keeps. */
function heldSession(m: Modules) {
	const entries: object[] = [];
	const make = () => new (m.core[HOLD]!.EngineTurnHold as new (...args: unknown[]) => { addHold(kind: string): void; note(source: string, message: object): void; noteItems(items: object[]): void; messages(): { source: string; noticeIds: string[]; message: { content: string } }[]; consume(source: string, ids: string[]): boolean; releaseAll(cause: string): object })(
		[...entries], false, (customType: string, data: object) => { entries.push({ type: "custom", customType, data }); return "entry"; }, () => {}, () => {});
	const hold = make();
	hold.addHold("session_hold");
	return {
		hold, reopened: make,
		tell: (content: string, kinds: readonly string[]) => hold.note("monitor", { role: "custom", customType: "senpi-monitor:notification", content, details: { monitors: [{ id: "bash_1", description: "w", eventCount: 1, kinds }] } }),
	};
}
const contents = (hold: { messages(): { message: { content: string } }[] }) => hold.messages().map(({ message }) => message.content);
const LONG = "x".repeat(2_000);

/** Fail without the patch. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the end of a command watch and of a file watch that still waits when the session closes is told once by the next open", run: onEndpoint(async (m, t) => {
		for (const moves of [false, true]) {
			const path = sessionFile(m, t, {}), file = join(t.dir, `RESULT-FILE-${moves}`), first = await open(m, t, path, COLLECT);
			await first.use("monitor", { description: "file", path: file, event: "create", persistent: true });
			writeFileSync(file, "x");
			await first.ends(1);
			await result(t, first, `command-${moves}`, "RESULT-COMMAND", 2);
			await first.close(moves);
			deepStrictEqual(first.requests(), [], "the closing engine starts no turn");
			recorded(path, [file, "RESULT-COMMAND"]);
			await toldOnce(m, t, path, [file, "RESULT-COMMAND"]);
		}
	}) },
	{ name: "the results of several watches that are too long for one message all reach the engine an update moves the session to", run: onEndpoint(async (m, t) => {
		const path = sessionFile(m, t, {}), first = await open(m, t, path, COLLECT), results = ["RESULT-1", "RESULT-2", "RESULT-3"];
		for (const [index, text] of results.entries()) await result(t, first, `long-${index}`, text + LONG, index + 1);
		await first.close(true);
		recorded(path, results);
		await toldOnce(m, t, path, results);
	}) },
	{ name: "two moves in a row keep the result of each: the second engine had not told the first one yet", run: onEndpoint(async (m, t) => {
		const path = sessionFile(m, t, {}), first = await open(m, t, path, COLLECT);
		await result(t, first, "one", "RESULT-1");
		await first.close(true);
		recorded(path, ["RESULT-1"]);
		let answer: (opened: boolean) => void = () => {};
		const second = await open(m, t, path, COLLECT, { before: (session) => { answer = session.awaitOpenAnswer(); } });
		answer(false);
		await result(t, second, "two", "RESULT-2");
		await second.close(true);
		deepStrictEqual(second.requests(), []);
		await toldOnce(m, t, path, ["RESULT-1", "RESULT-2"]);
	}) },
	{ name: "a watch that ends while its session closes in the middle of a restore is told by the engine after that", run: onEndpoint(async (m, t) => {
		const path = sessionFile(m, t, {}), { wait, go } = gate(t, "long"), first = await open(m, t, path, COLLECT);
		await first.watch("long", `${wait}; echo RESULT-LATE`);
		await first.close(true);
		const second = await open(m, t, path, COLLECT, { graceMs: 60_000 });
		const begins = called(second.session, "beginClose"), closed = second.close();
		await within("the close", begins);
		await go();
		await within("the end of the close", closed);
		recorded(path, ["RESULT-LATE"]);
		await toldOnce(m, t, path, ["RESULT-LATE"]);
	}) },
	{ name: "a watch that goes on takes its last lines along: they come once, in the message that says it started again", run: onEndpoint(async (m, t) => {
		const path = sessionFile(m, t, {}), first = await open(m, t, path, COLLECT);
		await first.prints(await first.watch("once", '[ -n "$SENPI_MONITOR_RESTORED" ] || printf "LINE-1\\nLINE-2\\nLINE-3\\nLINE-4\\n"; exec cat > /dev/null'), 4);
		await first.close(true);
		const second = await toldOnce(m, t, path, ["LINE-1", "LINE-2", "[2 more lines in ", "restored after"], ["restored after"]);
		strictEqual((await second.told()).length, 1);
		const saved = await second.saved();
		deepStrictEqual([saved.length, saved[0]!.untold], [1, undefined], "what was told is off the list, also when this engine is killed");
		await second.close(true);
		strictEqual(times(await (await toldOnce(m, t, path, [])).told(), "LINE-1"), 1);
	}) },
	{ name: "a line that the command prints again when it starts again is told once, not twice", run: onEndpoint(async (m, t) => {
		const path = sessionFile(m, t, {}), first = await open(m, t, path, COLLECT);
		await first.prints(await first.watch("again", 'echo LINE-AGAIN; [ -n "$SENPI_MONITOR_RESTORED" ] || { echo LINE-FIRST; exec cat > /dev/null; }'), 2);
		await first.close(true);
		await toldOnce(m, t, path, ["LINE-AGAIN", "LINE-FIRST"], ["LINE-AGAIN"]);
	}) },
	{ name: "the lines of a watch that is no longer there after the move are told, too", run: onEndpoint(async (m, t) => {
		const path = sessionFile(m, t, {}), first = await open(m, t, path, COLLECT);
		await first.prints(await first.watch("gone", '[ -z "$SENPI_MONITOR_RESTORED" ] || exit 3; echo LINE-GONE; exec cat > /dev/null'));
		await first.close(true);
		await toldOnce(m, t, path, ["LINE-GONE"], ["watcher "]);
	}) },
	{ name: "the results that joined a running turn are not lost when a close ends that turn first, or a person's Stop before an update", run: onEndpoint(async (m, t) => {
		for (const stopped of [false, true]) {
			const { path, first, turn } = await joined(m, t, `joins-${stopped}`);
			if (stopped) await first.session.abort();
			await first.close(stopped);
			await turn;
			await toldOnce(m, t, path, JOINED);
		}
	}) },
	{ name: "a result is not lost when the session closes while the agent_settled handlers of its turn run, sent before the close or by it", run: onEndpoint(async (m, t) => {
		for (const [name, window] of [["before", AT_ONCE], ["by", COLLECT]] as const) {
			const path = sessionFile(m, t, {}), inside = Promise.withResolvers<void>(), leave = Promise.withResolvers<void>();
			const first = await open(m, t, path, window, { answers: [say(m, "done")], settled: () => { inside.resolve(); return leave.promise; } });
			const turn = first.session.prompt("Do the work"), deferred = called(first.session._agentSettledDelivery, "deferTriggerTurn");
			await within("the agent_settled handlers", inside.promise);
			await result(t, first, name, "RESULT-SETTLING");
			if (name === "before") await within("the deferral of the result", deferred);
			await within("the close", first.close());
			leave.resolve();
			await turn;
			recorded(path, ["RESULT-SETTLING"]);
			await toldOnce(m, t, path, ["RESULT-SETTLING"]);
		}
	}) },
	{ name: "a watch that kill_bash ended wakes nobody after the close, and its last words go with the next message of a person", run: onEndpoint(async (m, t) => {
		for (const [last, window] of [["LINE-LAST", COLLECT], ["watcher killed", AT_ONCE]] as const) {
			const path = sessionFile(m, t, {}), first = await open(m, t, path, window);
			const asides = (first.session as unknown as { readonly _pendingNextTurnMessages: object[] })._pendingNextTurnMessages, aside = called(asides, "push");
			const id = await first.watch("killed", window === COLLECT ? `echo ${last}; exec cat > /dev/null` : "exec cat > /dev/null");
			if (window === COLLECT) await first.prints(id);
			await first.use("kill_bash", { bash_id: id });
			await first.ends(1);
			if (window === AT_ONCE) await within("the summary on the list for the next message", aside);
			await first.close(true);
			const second = await open(m, t, path, AT_ONCE);
			await second.saved();
			deepStrictEqual(second.requests(), []);
			await within("a person's turn", second.session.prompt("go on"));
			deepStrictEqual([second.requests().length, times(second.requests(), last)], [1, 1]);
			await second.close();
		}
	}) },
	{ name: "a reload hands what still waits to the next extension: the end of a watch and the lines of one that runs on", run: (m) => reloading(m, async (start, dir) => {
		const first = await start(COLLECT, "startup"), file = join(dir, "RESULT-FILE");
		await first.use("monitor", { description: "lines", command: 'printf "LINE-1\\nLINE-2\\nLINE-3\\n"; exec cat > /dev/null', persistent: true });
		await first.until(({ fires }) => fires >= 3);
		await first.use("monitor", { description: "file", path: file, event: "create", persistent: true });
		writeFileSync(file, "x");
		await first.until(({ fires }) => fires >= 4);
		await first.end("reload");
		deepStrictEqual(first.sent, []);
		const second = await start(AT_ONCE, "reload"), next = join(dir, "NEXT-FILE");
		await second.use("monitor", { description: "next", path: next, event: "create", persistent: true });
		writeFileSync(next, "x");
		await second.until(() => times(second.sent, next) > 0);
		deepStrictEqual(["LINE-1", "LINE-2", "[1 more lines in ", file].map((text) => times(second.sent, text)), [1, 1, 1, 1], second.sent.join("\n"));
		await second.end("quit");
	}) },
	{ name: "what the closing session takes back from the window of the agent_settled handlers does not go out a second time, and the rest does", async run(m) {
		const delivery = new (m.core[SETTLED]!.AgentSettledDelivery as new () => { begin(generation: number): void; deferTriggerTurn(action: (claim: { readonly disposition: Promise<string> }) => void, message?: object): boolean; take?(wanted: (message: object) => boolean): object[];
			finish(generation: number): { readonly actions: readonly (() => void)[]; readonly turnClaims: readonly { readonly disposition: Promise<string> }[] } })();
		const ran: string[] = [], notice = { name: "notice" }, other = { name: "other" };
		delivery.begin(1);
		for (const message of [notice, other, undefined]) delivery.deferTriggerTurn(() => { ran.push(message?.name ?? "none"); }, message);
		ok(delivery.take, "nothing can be taken back");
		deepStrictEqual([delivery.take((message) => message === notice), delivery.take((message) => message === notice)], [[notice], []]);
		const { actions, turnClaims } = delivery.finish(1);
		for (const action of actions) action();
		deepStrictEqual(ran, ["other", "none"]);
		strictEqual(await within("the end of the claim that was taken back", turnClaims[0]!.disposition), "finished-without-start");
	} },
	{ name: "a held session keeps the end of every watch, for this engine and the next, and lets each go once", run(m) {
		const { hold, reopened, tell } = heldSession(m);
		tell("RESULT-1", ["line", "summary"]);
		tell("news", ["line"]);
		tell("RESULT-2", ["summary"]);
		for (const each of [hold, reopened()]) {
			const all = contents(each);
			deepStrictEqual([all.length, ...["RESULT-1", "RESULT-2", "Latest event:\nnews"].map((text) => times(all, text))], [3, 1, 1, 1], all.join("|"));
		}
		hold.releaseAll("resume_session");
		for (const { source, noticeIds } of hold.messages()) ok(hold.consume(source, noticeIds));
		deepStrictEqual([contents(hold), contents(reopened())], [[], []]);
	} },
];

/** Hold on the engine with and without the patch. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a result that was told before the close is not told again", run: onEndpoint(async (m, t) => {
		const path = sessionFile(m, t, {}), first = await open(m, t, path, AT_ONCE);
		await result(t, first, "told", "RESULT-TOLD");
		await first.turn();
		await first.close(true);
		const second = await toldOnce(m, t, path, []);
		strictEqual(times(await second.told(), "RESULT-TOLD"), 1);
	}) },
	{ name: "the results that joined a turn which the stop of the engine cut are told once", run: onEndpoint(async (m, t) => {
		const { path, first, turn } = await joined(m, t, "host-stop");
		await first.close(false, { kind: "host_shutdown" });
		await turn;
		const second = await open(m, t, path, AT_ONCE);
		await within("a person's turn", second.session.prompt("go on"));
		const told = await second.told();
		deepStrictEqual(JOINED.map((text) => times(told, text)), [1, 1, 1]);
	}) },
	{ name: "a background command that the close ends is not told as one that finished", run: onEndpoint(async (m, t) => {
		const path = sessionFile(m, t, {}), first = await open(m, t, path, AT_ONCE);
		await first.use("bash", { command: "exec cat > /dev/null", run_in_background: true });
		await first.close();
		const second = await open(m, t, path, AT_ONCE);
		await within("a person's turn", second.session.prompt("go on"));
		deepStrictEqual(await second.told(), []);
	}) },
	{ name: "a watch that came back after a move and then ended is not started a third time", run: onEndpoint(async (m, t) => {
		const path = sessionFile(m, t, {}), { wait, go } = gate(t, "third"), first = await open(m, t, path, AT_ONCE);
		await first.watch("third", `${wait}; echo RESULT-THIRD`);
		await first.close(true);
		const second = await open(m, t, path, AT_ONCE);
		strictEqual((await second.saved()).length, 1);
		await go();
		await second.wakes("RESULT-THIRD");
		await second.close(true);
		strictEqual((await second.saved()).length, 0);
	}) },
	{ name: "a watch that ends after the close has saved the list is told once, by the open that starts it again", run: onEndpoint(async (m, t) => {
		const path = sessionFile(m, t, {}), { wait, go } = gate(t, "saved"), first = await open(m, t, path, AT_ONCE);
		await first.watch("saved", `[ -n "$SENPI_MONITOR_RESTORED" ] || ${wait}; echo RESULT-SAVED`);
		const writer = (m.core[MANIFEST]!.TerminalManifestWriter as { readonly prototype: { recordShutdown(...args: unknown[]): Promise<void> } }).prototype, own = writer.recordShutdown;
		const inside = Promise.withResolvers<void>(), leave = Promise.withResolvers<void>();
		writer.recordShutdown = async function (...args) { inside.resolve(); await leave.promise; return await own.apply(this, args); };
		try {
			const closed = first.close(true);
			await within("the end of the list", inside.promise);
			await go();
			await first.ends(1);
			// Not a wait for time: a notifier that still listens has set a timer of 1 ms before this one, and timers of one length fire in their order.
			await new Promise((resolve) => setTimeout(resolve, 1));
			leave.resolve();
			await within("the close", closed);
		} finally { writer.recordShutdown = own; }
		await toldOnce(m, t, path, ["RESULT-SAVED"]);
	}) },
	{ name: "the closing session records what watches and commands say, not the notes of another extension: that one makes its own again", run: onEndpoint(async (m, t) => {
		const path = sessionFile(m, t, {}), first = await open(m, t, path, COLLECT);
		await within("a person's turn", first.session.prompt("Do the work"));
		await first.session.sendCustomMessage({ customType: "other:note", content: "NOTE-OF-ANOTHER", display: false }, { deliverAs: "nextTurn" });
		await first.close(true);
		strictEqual(times([readFileSync(path, "utf8")], "NOTE-OF-ANOTHER"), 0);
	}) },
	{ name: "a held session keeps each notice of a batch by itself", run(m) {
		const { hold } = heldSession(m);
		hold.noteItems(["a", "b"].map((id) => ({ source: "senpi-task:done", message: { role: "custom", customType: "senpi-task:done", content: id }, item: { itemId: id } })));
		deepStrictEqual(contents(hold), ["a", "b"]);
	} },
	{ name: "a close on request ends the watches for good: what still waits is dropped with them", run: onEndpoint(async (m, t) => {
		const path = sessionFile(m, t, {}), first = await open(m, t, path, COLLECT);
		await result(t, first, "dropped", "RESULT-DROPPED");
		first.session.recordClosedOnRequest({ graceful: true });
		await first.close();
		deepStrictEqual(await (await toldOnce(m, t, path, [])).told(), []);
	}) },
	{ name: "of the lines of running watches a held session keeps the latest only", run(m) {
		const { hold, tell } = heldSession(m);
		tell("news 1", ["line"]);
		tell("news 2", ["line"]);
		deepStrictEqual(contents(hold), ["2 automatic monitor wakes held. Latest event:\nnews 2"]);
	} },
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
const region = (anchor: string, lines: number): MutationRegion => ({ file: PATCH, anchor, lines });
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	region('+			if (options?.deliverAs === "nextTurn" && !this._closing)', 1),
	region("+		this._recordWaitingNotices();", 1),
	region("+		const isNotice = (message: object)", 18),
	region("+					if (this._closing) return void send();", 1),
	region("+		this.#actions.push({ run: () => action(claim), message, claim });", 1),
	region("+		this.#actions = this.#actions.filter(({ message, claim }) => {", 6),
	region("+		else if ((notice.itemId !== undefined || deliveryId !== undefined || tellsEnd(notice))", 1),
	region('+	return notice.producer === "monitor"', 1),
	region("+		if (event.closed === true || sessionKey === undefined) dropNotifiers();", 1),
	region("+			state.bundle.park(state.monitorNotifier?.takePending());", 1),
	region("+				const untold = state.monitorNotifier?.handOver(saved);", 3),
	region("+		for (const id of this.#overflow.ids()) {", 8),
	region("+		for (const event of this.takePending()) {", 5),
	region("+				for (let before = Number.POSITIVE_INFINITY;", 4),
	region("+				for (const line of untold)", 3),
	region("+	const saved = writer ?", 2),
	region("+		this.#parkedMonitorEvents.push(...pending);", 1),
	region('+		...(entry.untold === undefined ? {} : { untold: strings(entry, "untold") }),', 1),
	region("+		this.#entries.set(entry.monitorId, { ...entry, suspended: false, untold: undefined });", 1),
	region("+			if (entry) this.#entries.set(monitorId, { ...entry, untold: lines });", 1),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "statement-dropped", pattern: /^\+\t+(?!return|const|let|if|else|for)[\w.$?#]+(?: = .+|\(.*\));$/g, replace: (line) => line.replace(/^(\+\t+).*$/, "$1;") },
	{ name: "commands-forgotten", pattern: /monitor\|terminal/g, replace: () => "monitor" },
	{ name: "waits-as-aside", pattern: /void record\(message, \{ triggerTurn: true \}\)/g, replace: () => 'void record(message, { deliverAs: "nextTurn" })' },
	{ name: "aside-wakes", pattern: /void record\(message, \{ deliverAs: "nextTurn" \}\)/g, replace: () => "void record(message, { triggerTurn: true })" },
	{ name: "window-forgotten", pattern: /, \.\.\.this\._agentSettledDelivery\.take\(isNotice\)/g, replace: () => "" },
	{ name: "lines-as-end", pattern: /kinds\.includes\("summary"\)/g, replace: () => 'kinds.includes("line")' },
	{ name: "pending-dropped", pattern: /state\.monitorNotifier\?\.takePending\(\)/g, replace: () => "[]" },
	{ name: "one-message-only", pattern: /this\.#events\.length < before/g, replace: () => "before === Number.POSITIVE_INFINITY" },
	{ name: "told-again-after-a-crash", pattern: /, untold: undefined/g, replace: () => "" },
	{ name: "untold-not-saved", pattern: /, untold: lines/g, replace: () => "" },
	{ name: "untold-not-returned", pattern: /return untold;/g, replace: () => "return undefined;" },
];
