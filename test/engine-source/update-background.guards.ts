import { AssertionError, deepStrictEqual, match, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { type Endpoint, HANDOFF, load as loadHost, type Modules, NOTICE, onEndpoint, OPENED, openSession, type Park, type Session, sessionFile, startHost, within } from "./restart-contract.guards.ts";

// Bug 704: the update-background patch. An update takes a session to the next engine at a step boundary instead of the end of its
// turn, one session (main) can go first, and the next engine is told how to go on. The new engine already holds the automatic turns of
// a session it hands over and passes a person's input on (senpi#7098, senpi#8533); the patch builds on that hold. The guards run the
// patched AgentSession, the real router and registry, and real sessions on a scripted model. End to end: test/contract/update-*.
const NAME = "update-background";
const PATCH = patchFile("senpi", NAME);
const CORE = "packages/coding-agent/src/core", RPC = "packages/coding-agent/src/modes/rpc";
const SESSION = CORE + "/agent-session.ts";
const OCCUPANCY = RPC + "/session-router-occupancy.ts";
const WORKERS = RPC + "/worker-session-registry.ts";
const DIGEST = CORE + "/extensions/builtin/terminal/restore-digest.ts";
const QUESTIONS = CORE + "/extensions/builtin/ask-user/registry.ts";

export type { Modules };
export const load = (src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> =>
	loadHost(src, root, { ...options, patch: NAME, also: [OCCUPANCY, WORKERS, DIGEST, QUESTIONS] });

type Fake = Record<string, unknown>;
type Fn = (...args: unknown[]) => unknown;
/** The function `name` of `owner`. An engine without it fails the guard that needs it. */
function own(owner: object, name: string): Fn {
	const value = (owner as Record<string, unknown>)[name];
	if (typeof value !== "function") throw new AssertionError({ message: "the engine has no " + name });
	return value as Fn;
}
const prototype = (m: Modules) => (m.core[SESSION]!.AgentSession as { prototype: object }).prototype;

/** A fake `this` for methods of AgentSession: the real prototype with `members`, of which some are getters there. */
function fakeSession(m: Modules, members: Fake): Fake {
	const session = Object.create(prototype(m)) as Fake;
	for (const [key, value] of Object.entries(members)) Object.defineProperty(session, key, { value, writable: true, configurable: true, enumerable: true });
	return session;
}
/** Runs `use` with a clock of its own. */
function at<T>(now: number, use: () => T): T {
	const real = Date.now;
	Date.now = () => now;
	try { return use(); } finally { Date.now = real; }
}

const MINUTE = 60_000;
/** A session that is asked to move; `ask` is one pass of the host, `after` milliseconds after the first one. */
function moving(m: Modules, over: Fake = {}) {
	const sent: { content: string; display: unknown; triggerTurn: unknown }[] = [];
	const calls: string[] = [];
	const s = fakeSession(m, {
		_stepHandoffListeners: new Set([() => { calls.push("detach"); }]), _isAgentRunActive: false, _toolPreflights: 0, _closing: false, _wakeSources: { activeSources: [] }, isCompacting: false,
		_engineTurnHold: { addHold: (_kind: string, options: { key: string }) => { calls.push("hold " + options.key); } }, agent: { state: { pendingToolCalls: new Set() } },
		_sessionLogger: { warn: (event: string) => { calls.push(event); } }, _findLastAssistantMessage: () => undefined, abortCompaction: () => { calls.push("abort compaction"); },
		abortForHostShutdown: async () => { calls.push("abort turn"); },
		sendCustomMessage: async (message: { content: string; display: unknown }, options: Fake) => { sent.push({ content: message.content, display: message.display, triggerTurn: options.triggerTurn }); },
		...over,
	});
	const ask = own(s, "requestStepHandoff");
	return {
		s, sent, calls,
		ask: (after = 0) => at(1_000_000 + after, () => { ask.call(s); }),
		close: (after = 0) => at(1_000_000 + after, () => { own(s, "beginClose").call(s); }),
		waitsForCells: (after: number) => at(1_000_000 + after, () => s.awaitsCellsForHandoff),
	};
}
const ASKED = ["hold host-drain", "detach"];
const call = (id: string, name: string) => ({ type: "toolCall", id, name });

type Live = Fake & { requestStepHandoff: () => void };
interface RpcEntry { readonly state: string; readonly runtime?: { readonly session: Live } }
interface Context { draining: boolean; readonly handoffClosed: Set<string>; readonly finalizations: Map<string, { promise: Promise<void> }>; readonly registry: { list(): { sessionId: string; sessionPath?: string }[]; peek(id: string): RpcEntry | undefined } }
/** A host with a session for each name of `over`; `asked` lists who was asked to move. */
async function serving(m: Modules, t: Endpoint, over: Readonly<Record<string, Fake>>) {
	const host = startHost(m, t);
	const context = host.context as unknown as Context;
	const asked: string[] = [], ids: Record<string, string> = {}, parks: Record<string, Park> = {};
	for (const [name, members] of Object.entries(over)) {
		const park = parks[name] = t.park(name);
		strictEqual(await host.open(park), undefined);
		const { sessionId } = context.registry.list().find((row) => row.sessionPath === park.sessionPath)!;
		ids[name] = sessionId;
		Object.assign(context.registry.peek(sessionId)!.runtime!.session, {
			activitySnapshot: { isStreaming: false, isBashRunning: false, isCompacting: false, hasSessionWork: false, hasActiveWakeSource: false }, awaitsCellsForHandoff: false,
			holdAutomaticTurns() {}, requestStepHandoff: () => { asked.push(name); }, ...members,
		});
	}
	const names = (sessions: Iterable<string>) => [...sessions].map((id) => Object.keys(ids).find((name) => ids[name] === id)).sort();
	return { context, asked, ids, reopen: (name: string) => host.open(parks[name]!), left: () => names(context.handoffClosed), state: (name: string) => context.registry.peek(ids[name]!)?.state, gone: (name: string) => context.finalizations.get(ids[name]!)?.promise };
}
const RUNNING = { activitySnapshot: { isStreaming: true, isBashRunning: false, isCompacting: false, hasSessionWork: false, hasActiveWakeSource: false }, agent: { hasQueuedMessages: () => false, state: { pendingToolCalls: new Set(), messages: [] } } };

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a running session is asked once, leaves its cells and holds its automatic turns, and an idle one closes without a notice", run(m) {
		const { s, sent, calls, ask } = moving(m, { _isAgentRunActive: true });
		ask();
		ask(MINUTE);
		deepStrictEqual([calls, s._closing, s._drainingHere, sent], [ASKED, false, true, []]);
		s._isAgentRunActive = false;
		ask(MINUTE);
		deepStrictEqual([calls, s._closing, sent], [ASKED, true, []], "a turn that ended by itself needs no notice");
	} },
	{ name: "the run of a session that moves ends once a step with tool results is recorded, after the steering that already waits", async run(m) {
		const ends = async (asked: boolean, over: Fake = {}, toolResults: readonly object[] = [{}]) => {
			const agent: Fake = { hasSteeringMessages: () => false, ...over };
			const s = fakeSession(m, { agent, _boundaryDispatchedMessages: new WeakSet(), _messageEndPersistence: new Map(), _dispatchTurnEndBoundary: async () => true, ...(asked ? { _stepHandoffAskedAt: 1 } : {}) });
			own(s, "_installAgentBoundaryHooks").call(s);
			const decision = await (agent.finishTurn as Fn)({ message: {}, toolResults }, undefined) as { action: string } | undefined;
			return [decision?.action, s._stepHandoffEnded !== undefined];
		};
		deepStrictEqual(await ends(true), ["end", true]);
		deepStrictEqual(await ends(false), ["continue", false]);
		deepStrictEqual(await ends(true, {}, []), ["continue", false], "an answer without a tool call ends the turn anyway");
		deepStrictEqual(await ends(true, { hasSteeringMessages: () => true }), ["continue", false]);
		deepStrictEqual(await ends(true, { finishTurn: async () => ({ action: "end" }) }), ["end", false], "a turn that somebody else ends is not the move's");
	} },
	{ name: "a foreground cell detaches for the move as it does for steering", run(m) {
		const listeners = new Set<() => void>();
		const context = (over: Fake) => {
			const s = fakeSession(m, { _extensionRunner: { createContext: () => ({}) }, _steeringMessages: [], subscribe: () => () => {}, _toolContextDisposers: new Set(), _stepHandoffListeners: listeners, ...over });
			return (own(s, "_createToolContext").call(s, undefined) as { context: { steeringSignal: AbortSignal }; dispose: () => void });
		};
		const early = context({});
		strictEqual(early.context.steeringSignal.aborted, false);
		for (const listener of listeners) listener();
		strictEqual(early.context.steeringSignal.aborted, true);
		early.dispose();
		strictEqual(listeners.size, 0);
		strictEqual(context({ _stepHandoffAskedAt: 1 }).context.steeringSignal.aborted, true, "a cell that starts after the request detaches at once");
	} },
	{ name: "a turn that ended for the move is gone on with by exactly one notice", async run(m) {
		const failed = moving(m, { _stepHandoffEnded: {}, sendCustomMessage: () => Promise.reject(new Error("custody")) });
		failed.close();
		await new Promise((resolve) => setImmediate(resolve));
		deepStrictEqual(failed.calls, ["step_handoff_notice_failed"]);
		const { sent, close } = moving(m, { _stepHandoffEnded: {} });
		close();
		close();
		strictEqual(sent.length, 1);
		deepStrictEqual([sent[0]!.triggerTurn, sent[0]!.display], [true, false]);
		ok(sent[0]!.content.includes("between two steps") && sent[0]!.content.includes("do not repeat finished steps"));
	} },
	{ name: "a step is cut only after ten minutes, once, and the notice names what was cut", run(m) {
		const last = { content: [{ type: "text" }, call("done", "read"), call("live", "eval")] };
		const tool = moving(m, { _isAgentRunActive: true, _findLastAssistantMessage: () => last, agent: { state: { pendingToolCalls: new Set(["live"]) } } });
		tool.ask();
		tool.ask(10 * MINUTE - 1);
		deepStrictEqual(tool.calls, ASKED);
		tool.ask(10 * MINUTE);
		tool.ask(10 * MINUTE);
		deepStrictEqual(tool.calls, [...ASKED, "abort turn"]);
		tool.s._isAgentRunActive = false;
		tool.ask(10 * MINUTE);
		ok(tool.sent[0]!.content.includes("the running tool call (eval) was cut after a wait of 10 minutes"), tool.sent[0]!.content);
		for (const [over, what] of [[{}, "the answer you were writing was cut"], [{ isCompacting: true }, "a compaction was cut"]] as const) {
			const other = moving(m, { _isAgentRunActive: true, ...over });
			other.ask();
			other.ask(10 * MINUTE);
			other.close(10 * MINUTE);
			ok(other.sent[0]!.content.includes(what), other.sent[0]!.content);
		}
		const compacting = moving(m, { isCompacting: true });
		compacting.ask();
		compacting.ask(10 * MINUTE - 1);
		deepStrictEqual(compacting.calls, ASKED);
		compacting.ask(10 * MINUTE);
		deepStrictEqual([compacting.calls, compacting.sent], [[...ASKED, "abort compaction"], []]);
	} },
	{ name: "a call that still waited for its permission is named as not run, with every call after it", run(m) {
		const last = { content: [call("done", "read"), { type: "text" }, call("asks", "bash"), call("next", "write")] };
		const cutAfter = (over: Fake) => {
			const { sent, ask, close } = moving(m, { _isAgentRunActive: true, _findLastAssistantMessage: () => last, agent: { state: { pendingToolCalls: new Set(["asks"]) } }, ...over });
			ask();
			ask(10 * MINUTE);
			close(10 * MINUTE);
			return sent[0]!.content;
		};
		const waiting = cutAfter({ _toolPreflights: 1 });
		ok(waiting.includes("had not started and did nothing: bash, write.") && waiting.includes("Make each call again if you still need it") && !waiting.includes("was cut"), waiting);
		ok(cutAfter({ _toolPreflights: 0 }).includes("the running tool call (bash) was cut"));
		ok(cutAfter({ _toolPreflights: 1, agent: { state: { pendingToolCalls: new Set() } } }).includes("the answer you were writing was cut"));
	} },
	{ name: "a session that closes starts no turn: the message stays in custody, and an itemized batch learns that it was refused", async run(m) {
		const send = async (over: Fake, options: Fake, itemized?: Fake) => {
			const seen: string[] = [];
			const claim = { resolve: (value: string) => { seen.push("claim " + value); } };
			const s = fakeSession(m, {
				_closing: true, isStreaming: false, _userAbortGeneration: 0, _pendingNextTurnMessages: [], _writtenTicketEntries: new Map(), _persistWatchers: new Map(), _pendingCustomTurnHeaders: 0,
				_carryHeldReceipts() {}, _queuedTicketCarrier: () => undefined, sessionManager: { persistHeaderNow: async () => {} },
				workObligations: { open: () => ({ ticket: () => "t1" }), admission: () => "admitted", queue: () => { seen.push("queued"); }, endDelivery: () => { seen.push("released"); } },
				_deliverCustomMessage: async () => { seen.push("delivered"); }, ...over,
			});
			await own(s, "sendCustomMessage").call(s, { customType: "x", content: "y" }, options, claim, undefined, itemized);
			return seen;
		};
		const turn = { triggerTurn: true };
		deepStrictEqual(await send({}, turn), ["queued", "claim finished-without-start", "released"]);
		deepStrictEqual(await send({ _closing: false }, turn), ["queued", "delivered", "released"]);
		deepStrictEqual(await send({ isStreaming: true }, turn), ["queued", "delivered", "released"], "the last turn takes it");
		deepStrictEqual(await send({}, {}), ["delivered"], "a message that starts no turn is recorded");
		const refused: string[] = [];
		const batch = { itemIds: ["a"], failed: (error: Error) => { refused.push(error.message); }, persisted() {}, droppedByAbort() {} };
		deepStrictEqual([await send({}, turn, batch), refused], [["claim finished-without-start"], ["Delivery ticket t1 was refused: session_closing"]]);
		for (const [over, options] of [[{ _closing: false }, turn], [{ isStreaming: true }, turn], [{}, {}]] as const) ok((await send(over, options, batch)).includes("delivered"));
		strictEqual(refused.length, 1);
	} },
	{ name: "a turn still being prepared when its session closes asks the model nothing", run: onEndpoint(async (m, t) => {
		const asked = async (closes: boolean) => {
			const { session, requests } = await openSession(m, t, sessionFile(m, t, {}), OPENED);
			const inside = session as Session & Fake;
			const ready = own(inside, "_assertModelReadyForTurn").bind(inside);
			inside._assertModelReadyForTurn = async () => {
				await ready();
				if (closes) own(inside, "beginClose").call(inside);
			};
			await own(inside, "sendCustomMessage").call(inside, { customType: "senpi-monitor:event", content: "build finished", display: false }, { triggerTurn: true });
			return requests().length;
		};
		deepStrictEqual([await asked(true), await asked(false)], [0, 1]);
	}) },
	{ name: "a session waits two minutes for its cells, counted from the end of its turn", run(m) {
		const cells = { activeSources: ["terminal-monitors", "senpi-codemode"] };
		const { s, ask, waitsForCells } = moving(m, { _isAgentRunActive: true, _wakeSources: cells });
		strictEqual(waitsForCells(0), false, "nobody asked");
		ask();
		strictEqual(waitsForCells(9 * MINUTE), true);
		s._isAgentRunActive = false;
		s._stepHandoffEnded = {};
		ask(9 * MINUTE);
		ask(10 * MINUTE);
		strictEqual(waitsForCells(11 * MINUTE - 1), true);
		ask(11 * MINUTE - 1);
		strictEqual(waitsForCells(11 * MINUTE), false);
		// An idle session has no turn to end: its wait counts from the first time it was asked, or an update would never be done with it.
		const idle = moving(m, { _wakeSources: cells });
		idle.ask();
		idle.ask(MINUTE);
		deepStrictEqual([idle.waitsForCells(2 * MINUTE - 1), idle.waitsForCells(2 * MINUTE)], [true, false]);
		const none = moving(m, { _wakeSources: { activeSources: ["terminal-monitors"] } });
		none.ask();
		strictEqual(none.waitsForCells(0), false, "only cells are waited for");
	} },
	{ name: "an open that delivers a waiting message answers first, and the turn it starts asks the model after that", run: onEndpoint(async (m, t) => {
		const open = async (opened: boolean) => {
			let answer: (opened: boolean) => void = () => {};
			const waiting = await openSession(m, t, sessionFile(m, t, { queued: { customType: HANDOFF, content: NOTICE } }), OPENED, (session) => {
				answer = own(session, "awaitOpenAnswer").call(session) as typeof answer;
			});
			deepStrictEqual([waiting.requests(), waiting.session.isIdle], [[], false], "the turn runs and has not asked");
			answer(opened);
			await within("the turn's end", waiting.session.waitForIdle());
			return waiting.requests();
		};
		const requests = await open(true);
		strictEqual(requests.length, 1);
		ok(requests[0]!.includes(NOTICE));
		deepStrictEqual(await open(false), [], "an open that failed asks nothing");
	}) },
	{ name: "two waiting messages do not make an open wait for the turn that waits for it", run: onEndpoint(async (m, t) => {
		let answer: (opened: boolean) => void = () => {};
		const queued = [{ customType: HANDOFF, content: NOTICE }, { customType: "senpi-monitor:event", content: "build finished" }];
		const waiting = await within("the open", openSession(m, t, sessionFile(m, t, { queued }), OPENED, (session) => { answer = own(session, "awaitOpenAnswer").call(session) as typeof answer; }));
		deepStrictEqual(waiting.requests(), []);
		const told = Promise.withResolvers<void>();
		waiting.session.subscribe((event) => {
			if (event.type === "agent_idle" && queued.every(({ content }) => waiting.requests().some((request) => request.includes(content)))) told.resolve();
		});
		answer(true);
		await within("both messages", told.promise);
	}) },
	{ name: "a session the gateway opens before the new host does goes on with what the move left, a cut run too", run: onEndpoint(async (m, t) => {
		for (const cut of [{ drained: true }, { startedBy: "person", drained: true }, { startedBy: "engine" }] as const) {
			const opened = await openSession(m, t, sessionFile(m, t, { ...cut, queued: { customType: HANDOFF, content: NOTICE } }), OPENED);
			await opened.turn();
			deepStrictEqual(opened.held(), []);
			strictEqual(opened.requests().filter((request) => request.includes(NOTICE)).length, 1, JSON.stringify(cut));
		}
	}) },
	{ name: "an idle session that moved has no notice: the drain's hold alone lets the gateway's open deliver what waited", run: onEndpoint(async (m, t) => {
		const opened = await openSession(m, t, sessionFile(m, t, { drained: true, queued: { customType: "senpi-monitor:event", content: "build finished" } }), OPENED);
		await opened.turn();
		deepStrictEqual(opened.held(), []);
		strictEqual(opened.requests().filter((request) => request.includes("build finished")).length, 1);
	}) },
	{ name: "a drain asks every session, and one with a live cell stays", run: onEndpoint(async (m, t) => {
		const host = await serving(m, t, { cell: { awaitsCellsForHandoff: true }, running: RUNNING, done: {} });
		host.context.draining = true;
		await own(m.rpc[OCCUPANCY]!, "sweepDrain")(host.context);
		deepStrictEqual([[...new Set(host.asked)].sort(), host.left()], [["cell", "done", "running"], ["done"]]);
	}) },
	{ name: "one session leaves a serving host, which keeps the others and may open it again", run: onEndpoint(async (m, t) => {
		const handOff = own(m.rpc[OCCUPANCY]!, "handOffSession") as (context: object, command: object) => { success: boolean; error?: string };
		const host = await serving(m, t, { main: {}, work: {}, late: {}, busy: RUNNING,
			asks: { ...RUNNING, agent: { hasQueuedMessages: () => false, state: { pendingToolCalls: new Set(["question-1"]) } } } });
		own(m.core[QUESTIONS]!, "registerPendingQuestion")(host.context.registry.peek(host.ids.asks!)!.runtime!.session.sessionId,
			{ request: { requestId: "question-1", waitForAnswer: true }, pending: { state: "pending" }, detach: () => {} });
		const command = (sessionId: string) => ({ id: "1", type: "zgw_handoff_session", sessionId });
		strictEqual(handOff(host.context, command("gone")).error, "unknown_session");
		host.context.draining = true;
		strictEqual(handOff(host.context, command(host.ids.main!)).error, "host_draining");
		host.context.draining = false;
		type Timer = { run: () => void; cleared: boolean; free: boolean; unref(): void };
		const timers: Timer[] = [];
		const { setInterval: set, clearInterval: clear } = globalThis;
		globalThis.clearInterval = ((timer: Timer) => { if (timers.includes(timer)) timer.cleared = true; else clear(timer as never); }) as never;
		try {
			globalThis.setInterval = ((run: () => void) => {
				const timer: Timer = { run, cleared: false, free: false, unref() { timer.free = true; } };
				timers.push(timer);
				return timer;
			}) as never;
			for (const name of ["main", "late", "busy", "asks"]) strictEqual(handOff(host.context, command(host.ids[name]!)).success, true);
			globalThis.setInterval = set;
			const [main, late, busy, asks] = timers as [Timer, Timer, Timer, Timer];
			main.run();
			deepStrictEqual([host.asked, main.cleared, main.free, host.context.handoffClosed.size], [["main"], false, true, 0]);
			notStrictEqual(host.state("main"), "open");
			main.run();
			deepStrictEqual(host.asked, ["main"], "a session that is leaving is not asked again");
			await within("main's close", Promise.resolve(host.gone("main")));
			main.run();
			deepStrictEqual([host.state("main"), main.cleared, host.state("work")], [undefined, true, "open"]);
			strictEqual(await host.reopen("main"), undefined, "this host may open the file again");
			busy.run();
			deepStrictEqual([host.asked, host.state("busy")], [["main", "busy"], "open"], "a running session stays until its step ends");
			asks.run();
			notStrictEqual(host.state("asks"), "open", "a session that only waits for the answer to a required question leaves, too");
			host.context.draining = true;
			late.run();
			deepStrictEqual([host.asked, late.cleared], [["main", "busy", "asks"], true], "a drain takes over");
			host.context.draining = false;
		} finally {
			Object.assign(globalThis, { setInterval: set, clearInterval: clear });
		}
	}) },
	{ name: "a session handle names its host", run(m) {
		for (const [owner, name] of [[m.stock["session-registry.ts"]!, "RpcSessionRegistry"], [m.rpc[WORKERS]!, "WorkerSessionRegistry"]] as const) {
			const registry: Fake = { nextHandle: 0, serial: 0 };
			const reserve = own((owner[name] as { prototype: object }).prototype, "reserveHandle");
			match(reserve.call(registry) as string, /^rpc-[0-9a-f-]{13}-1$/);
			match(reserve.call(registry) as string, /^rpc-[0-9a-f-]{13}-2$/);
		}
	} },
	{ name: "a background command that ended with its engine wakes the session, and nothing to tell does not", run(m) {
		const actionable = own(m.rpc[DIGEST]!, "isActionable");
		const digest = (over: Fake) => ({ results: [], backgroundSessions: [], ...over });
		strictEqual(actionable(digest({ backgroundSessions: [{ id: "bash_1", command: "x", outcome: "exited" }] })), true);
		strictEqual(actionable(digest({ backgroundSessions: [{ id: "bash_1", command: "x", outcome: "running" }] })), true);
		strictEqual(actionable(digest({})), false);
		strictEqual(actionable(digest({ results: [{ outcome: "restored" }] })), false);
		const { content } = own(m.rpc[DIGEST]!, "buildRestoreDigest")({ ...digest({ backgroundSessions: [{ id: "bash_1", command: "make test", outcome: "exited" }] }), downtimeMs: 0 }, { generation: 1, outcome: "decided" }) as { content: string };
		ok(content.includes('bash_1 "make test" was cut when the previous engine process ended'), content);
	} },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the gateway's open of a session a crash cut starts nothing and keeps its updates held", run: onEndpoint(async (m, t) => {
		const opened = await openSession(m, t, sessionFile(m, t, { startedBy: "engine", queued: { customType: "senpi-monitor:event", content: "build finished" } }), OPENED);
		deepStrictEqual([opened.held(), opened.session.isIdle, opened.requests()], [["interrupted-run"], true, []]);
	}) },
	{ name: "a drain parks an idle session and leaves a running one until its turn ends", run: onEndpoint(async (m, t) => {
		const host = await serving(m, t, { running: RUNNING, done: {} });
		host.context.draining = true;
		await own(m.rpc[OCCUPANCY]!, "sweepDrain")(host.context);
		deepStrictEqual([host.left(), host.state("running")], [["done"], "open"]);
	}) },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes the files this list names", run: ({ targets }) => deepStrictEqual([...targets].sort(), [
		"packages/agent/src/agent.ts", CORE + "/agent-session-runtime.ts", SESSION, DIGEST, CORE + "/host-restart-continuation.ts", CORE + "/lifecycle-session-binding.ts", CORE + "/work-obligations.ts",
		...["host-capabilities.ts", "method-classes-schema-host.ts", "method-classes.ts", "method-effects.ts", "rpc-host-command-types.ts", "rpc-host-response-types.ts", "session-drain.ts", "session-registry.ts",
			"session-router-occupancy.ts", "session-router-open.ts", "session-router-routing.ts", "worker-session-registry.ts"].map((name) => RPC + "/" + name),
	].sort()) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\trequestStepHandoff(): void {", lines: 92 },
	{ file: PATCH, anchor: "+\t\t\tif (startsTurn && this._closing) {", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\t\tif (this._closing) return;", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\t\tthis._stepHandoffAskedAt !== undefined &&", lines: 3 },
	{ file: PATCH, anchor: "+\t\t\tif (this._openAnswer !== undefined", lines: 1 },
	{ file: PATCH, anchor: "+\t\tconst moved =", lines: 4 },
	{ file: PATCH, anchor: "+\t\t\treturn session?.awaitsCellsForHandoff === true", lines: 1 },
	{ file: PATCH, anchor: "+export const sessionHandle =", lines: 1 },
	{ file: PATCH, anchor: "+\t\tdigest.backgroundSessions.length > 0", lines: 1 },
	{ file: PATCH, anchor: '+\t\tif (entry.state !== "open") return;', lines: 4 },
	{ file: PATCH, anchor: "+\tif (host.draining) host.handoffClosed.add(sessionId);", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "statement-dropped", pattern: /^\+\t+(?!return|const|let|if|else|for)[\w.$?]+(?: = .+|\(.*\));$/g, replace: (line) => line.replace(/^(\+\t+).*$/, "$1;") },
	{ name: "leaving-asked-again", pattern: /if \(entry\.state !== "open"\) return;/g, replace: () => "" },
	{ name: "serving-host-refuses-later", pattern: /if \(host\.draining\) host\.handoffClosed/g, replace: () => "host.handoffClosed" },
	{ name: "prepared-turn-runs", pattern: /if \(this\._closing\) return;/g, replace: () => "" },
	{ name: "wait-shifted", pattern: />= STEP_HANDOFF_WAIT_MS/g, replace: () => "> STEP_HANDOFF_WAIT_MS" },
	{ name: "cell-wait-shifted", pattern: /< STEP_HANDOFF_CELL_WAIT_MS/g, replace: () => "<= STEP_HANDOFF_CELL_WAIT_MS" },
	{ name: "closing-ignored", pattern: /if \(startsTurn && this\._closing\)/g, replace: () => "if (false)" },
	{ name: "results-ignored", pattern: /turn\.toolResults\.length > 0 &&/g, replace: () => "true &&" },
	{ name: "steering-ignored", pattern: /!this\.agent\.hasSteeringMessages\(\)/g, replace: () => "true" },
	{ name: "answer-ignored", pattern: /this\._openAnswer !== undefined && /g, replace: () => "false && " },
	{ name: "drain-hold-ignored", pattern: /this\._engineTurnHold\.getHold\(HOST_DRAIN_HOLD_KEY\) !== undefined \|\|/g, replace: () => "false ||" },
	{ name: "notice-ignored", pattern: /gatewayAskedToContinue\(this\._engineTurnHold\.holds\);/g, replace: () => "false;" },
	{ name: "cells-ignored", pattern: /awaitsCellsForHandoff === true \? "busy" : "idle"/g, replace: () => 'awaitsCellsForHandoff === true ? "idle" : "idle"' },
	{ name: "host-unnamed", pattern: /\$\{hostInstanceId\(\)\.slice\(0, 13\)\}-/g, replace: () => "" },
	{ name: "exited-untold", pattern: /digest\.backgroundSessions\.length > 0/g, replace: () => 'digest.backgroundSessions.some((session) => session.outcome === "running")' },
	{ name: "busy-session-parked", pattern: /=== "busy"\) return;/g, replace: () => '=== "gone") return;' },
];
