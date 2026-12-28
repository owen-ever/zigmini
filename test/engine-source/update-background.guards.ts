import { AssertionError, deepStrictEqual, match, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { copyFileSync } from "node:fs";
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
const SDK = CORE + "/sdk.ts";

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
		sessionManager: { getSessionId: () => "moving", appendCustomEntry: (type: string, data: { toolCallId: string }) => { calls.push(type + " " + data.toolCallId); } },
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

/** Opens a question of the fake session above; answers the function that settles it. */
const opened = (m: Modules, calls: string[], requestId: string, waitForAnswer = true) => own(m.core[QUESTIONS]!, "registerPendingQuestion")("moving",
	{ request: { requestId, waitForAnswer }, pending: { state: "pending" }, detach: () => { calls.push("detach " + requestId); } }) as () => void;

const ASK = "call_question", TOOL = "call_tool";
type Told = { readonly type: string; readonly customType?: string; readonly content?: unknown; readonly message?: { readonly role: string; readonly toolCallId?: string; readonly isError?: boolean; readonly content: unknown } };
/**
 * A real session whose turn waits in a required question, beside a running tool (`tool`) or a queued message (`queued`). `cut` moves it as
 * the host does after ten minutes and opens its file on the next engine. The clock is read only while the session is asked.
 */
async function asking(m: Modules, t: Endpoint, beside: { readonly tool?: boolean; readonly queued?: string }) {
	const compat = m.stock["compat.ts"]! as Record<string, Fn>;
	let faux: { setResponses(answers: readonly unknown[]): void } | undefined;
	let runs = 0;
	const started = Promise.withResolvers<void>();
	const tool = { name: "hold", label: "hold", description: "hold", parameters: { type: "object", properties: {} }, execute: () => { runs++; started.resolve(); return new Promise(() => {}); } };
	// The scripted model of the session, and the tool that runs beside the question.
	const rigged: Modules = { ...m, stock: { ...m.stock, "compat.ts": { ...compat, registerFauxProvider: (options: unknown) => faux = compat.registerFauxProvider!(options) as typeof faux } },
		core: { ...m.core, [SDK]: { ...m.core[SDK], createAgentSession: (options: Fake) => own(m.core[SDK]!, "createAgentSession")({ ...options, noTools: "builtin", customTools: [tool] }) } } };
	const path = sessionFile(m, t, {});
	const first = await openSession(rigged, t, path, OPENED);
	const session = first.session as Session & Fake;
	const move = own(session, "requestStepHandoff");
	const question = { type: "toolCall", id: ASK, name: "ask_user_question", arguments: { waitForAnswer: true,
		questions: [{ header: "Database", question: "Which database?", multiSelect: false, options: [{ label: "SQLite" }, { label: "Postgres" }] }] } };
	faux!.setResponses([compat.fauxAssistantMessage!([question, ...(beside.tool ? [{ type: "toolCall", id: TOOL, name: "hold", arguments: {} }] : [])], { stopReason: "toolUse" })]);
	const running = session.prompt("Do the work");
	const request = await within("the question", first.asked);
	if (beside.tool) await within("the tool beside the question", started.promise);
	if (beside.queued !== undefined) {
		await session.sendCustomMessage({ customType: "senpi-monitor:event", content: beside.queued, display: false }, { triggerTurn: true });
		ok((session.agent as { hasQueuedMessages(): boolean }).hasQueuedMessages(), "the message waits behind the question");
	}
	const pick = { status: "answered", answers: { [request.questions[0]!.id]: { selected: ["SQLite"] } }, unanswered: [] };
	const pass = (after: number) => at(1_000_000 + after, () => { move.call(session); });
	const entries = async () => await session.sessionManager.getBranch() as unknown as readonly Told[];
	return {
		runs: () => runs, entries,
		result: async (id: string) => (await entries()).find((entry) => entry.message?.toolCallId === id)?.message,
		async answer() {
			const recorded = Promise.withResolvers<void>();
			session.subscribe((event) => { if (event.type === "tool_execution_end" && (event as Fake).toolCallId === ASK) recorded.resolve(); });
			first.answer(pick);
			await within("the answer's tool result", recorded.promise);
		},
		/** `during`: the answer comes right after the cut, while the run still ends. `person`: a queued message the host's ledger restores. */
		async cut(during = false, person?: string) {
			pass(0);
			pass(10 * MINUTE);
			if (during) first.answer(pick);
			await within("the end of the cut run", running);
			await within("the idle session", session.waitForIdle());
			let sent: Promise<unknown> | undefined;
			const send = own(session, "sendCustomMessage");
			session.sendCustomMessage = ((...args: unknown[]) => sent = send.apply(session, args) as Promise<unknown>) as never;
			pass(10 * MINUTE);
			await sent;
			const moved = path.replace(/\.jsonl$/, "-moved.jsonl");
			copyFileSync(path, moved);
			let answer: (opened: boolean) => void = () => {};
			const next = await openSession(rigged, t, moved, OPENED, (session) => {
				answer = own(session, "awaitOpenAnswer").call(session) as typeof answer;
				if (person === undefined) return;
				void own(session, "restoreQueuedInput").call(session, { text: person, mode: "steer", enqueueOrder: 1 });
				own(session, "queuedInputRestored").call(session);
			});
			answer(true);
			await next.turn();
			const asked = await Promise.race([next.asked, Promise.resolve(undefined)]);
			return { ...next, asked, reply: () => { next.answer(pick); } };
		},
	};
}
const ANSWERED = "[Answer to question " + ASK + "]";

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
	{ name: "a cut records the required questions before it ends the turn, and the notice names them as open and not as cut", run(m) {
		const last = { content: [call("asks", "ask_user_question"), call("live", "bash")] };
		const cut = (pending: readonly string[], questions: readonly string[], over: Fake = {}) => {
			const move = moving(m, { _isAgentRunActive: true, _findLastAssistantMessage: () => last, agent: { state: { pendingToolCalls: new Set(pending) } }, ...over });
			const settle = questions.map((id) => opened(m, move.calls, id));
			try {
				move.ask();
				move.ask(10 * MINUTE - 1);
				deepStrictEqual(move.calls, ASKED, "nothing is recorded before the limit");
				move.ask(10 * MINUTE);
				move.ask(10 * MINUTE);
			} finally { for (const end of settle) end(); }
			move.close(10 * MINUTE);
			return { calls: move.calls.slice(ASKED.length), notice: move.sent[0]!.content };
		};
		const recorded = (id: string) => ["ask-user:interrupted " + id, "detach " + id];
		const open = "Your required question is open again", between = "between two steps";
		const beside = cut(["asks", "live"], ["asks"]);
		deepStrictEqual(beside.calls, [...recorded("asks"), "abort turn"]);
		ok(beside.notice.includes("the running tool call (bash) was cut") && beside.notice.includes(open) && !beside.notice.includes("ask_user_question"), beside.notice);
		const alone = cut(["asks"], ["asks"]);
		deepStrictEqual(alone.calls, [...recorded("asks"), "abort turn"]);
		ok(alone.notice.includes("while your turn waited for the answer to a required question") && alone.notice.includes(open) && !alone.notice.includes("was cut") && !alone.notice.includes(between), alone.notice);
		// A question of an earlier turn, which this engine asked again, stays open beside whatever this turn does.
		const earlier = cut(["live"], ["earlier"]);
		deepStrictEqual(earlier.calls, [...recorded("earlier"), "abort turn"]);
		ok(earlier.notice.includes("(bash) was cut") && earlier.notice.includes(open), earlier.notice);
		const writing = cut([], ["earlier"]);
		ok(writing.notice.includes("the answer you were writing was cut") && writing.notice.includes(open), writing.notice);
		const compacting = cut([], ["earlier"], { isCompacting: true });
		ok(compacting.notice.includes("a compaction was cut") && compacting.notice.includes(open), compacting.notice);
		const permission = cut(["live"], ["earlier"], { _toolPreflights: 1 });
		ok(permission.notice.includes("had not started and did nothing: bash.") && permission.notice.includes(open), permission.notice);
	} },
	{ name: "a cut without a required question records nothing, and its notice is the one it was", run(m) {
		const last = { content: [call("asks", "ask_user_question"), call("live", "bash")] };
		const { sent, calls, ask, close } = moving(m, { _isAgentRunActive: true, _findLastAssistantMessage: () => last, agent: { state: { pendingToolCalls: new Set(["live"]) } } });
		const settle = opened(m, calls, "asks", false);
		try {
			ask();
			ask(10 * MINUTE);
		} finally { settle(); }
		close(10 * MINUTE);
		deepStrictEqual(calls, [...ASKED, "abort turn"]);
		strictEqual(sent[0]!.content, "<system-reminder>The engine was updated during a step of your turn, and the running tool call (bash) was cut after a wait of 10 minutes. Check what it already did before you repeat it. " +
			"Variables of earlier eval cells are gone; build again what you need. Go on with the work from here, do not repeat finished steps, and do not answer this notice.</system-reminder>");
	} },
	{ name: "a required question beside a running tool is asked again by the next engine under its own call id, and the tool is not run again", run: onEndpoint(async (m, t) => {
		for (const during of [false, true]) {
			const old = await asking(m, t, { tool: true });
			const next = await old.cut(during);
			strictEqual(next.asked?.requestId, ASK, "asked again, answer during the cut: " + during);
			const [request = "", ...more] = next.requests();
			deepStrictEqual(more, []);
			ok(request.includes("the running tool call (hold) was cut") && request.includes("Your required question is open again"), request);
			for (const id of [ASK, TOOL]) deepStrictEqual([(await old.result(id))?.isError, JSON.stringify((await old.result(id))?.content)], [true, '[{"type":"text","text":"Tool execution aborted"}]']);
			ok(!request.includes("SQLite\"]") && !request.includes(ANSWERED), "an answer that came too late is not half recorded");
			const told = Promise.withResolvers<void>();
			next.session.subscribe((event) => { if (event.type === "agent_idle") told.resolve(); });
			next.reply();
			await within("the turn of the answer", told.promise);
			strictEqual(next.requests().at(-1)!.split(ANSWERED).length - 1, 1, "the answer arrives once");
			strictEqual(old.runs(), 1);
		}
	}) },
	{ name: "a question answered before the cut keeps its answer and is not asked again", run: onEndpoint(async (m, t) => {
		const old = await asking(m, t, { tool: true });
		await old.answer();
		const next = await old.cut();
		strictEqual(next.asked, undefined);
		const answer = await old.result(ASK);
		ok(answer?.isError !== true && JSON.stringify(answer?.content).includes("SQLite"), JSON.stringify(answer));
		const request = next.requests().join("\n");
		ok(request.includes("the running tool call (hold) was cut") && !request.includes("question is open again"), request);
		strictEqual(old.runs(), 1);
	}) },
	{ name: "a required question beside a queued message is asked again, and the model reads the notice before or with the message", run: onEndpoint(async (m, t) => {
		const queued = "build finished";
		const told = (request: string) => {
			ok(request.includes("while your turn waited for the answer to a required question"), "the notice is missing");
			ok(!request.includes("was cut after a wait"), "something is named as cut");
		};
		// The engine's own message starts a turn after the one of the notice.
		const old = await asking(m, t, { queued });
		const next = await old.cut();
		strictEqual(next.asked?.requestId, ASK);
		told(next.requests()[0]!);
		const taken = Promise.withResolvers<void>();
		const look = () => { if (next.session.isIdle && next.requests().at(-1)!.includes(queued)) taken.resolve(); };
		next.session.subscribe((event) => { if (event.type === "agent_idle") look(); });
		look();
		await within("the queued message", taken.promise);
		strictEqual(next.requests().at(-1)!.split(queued).length - 1, 1);
		// A person's message is restored by the host's ledger, often before the notice is delivered: it joins the turn of the notice.
		const person = await (await asking(m, t, {})).cut(false, "And one more thing");
		strictEqual(person.asked?.requestId, ASK);
		const [request = "", ...more] = person.requests();
		deepStrictEqual(more, []);
		told(request);
		strictEqual(request.split("And one more thing").length - 1, 1);
	}) },
	{ name: "a person's message waits only for a notice of the move that is starting its turn right now", run(m) {
		const starts = (releasing: boolean, sources: readonly string[]) => {
			let turns = 0;
			const s = fakeSession(m, { _handOver: { inputRestored: true, reopenedDrained: true, ran: false }, _drainingHere: false, isStreaming: false, pendingMessageCount: 1,
				_engineTurnHold: { releasing, messages: () => sources.map((source) => ({ source })), getHold: () => undefined }, _drainJoinedInput: () => { turns++; } });
			own(s, "_runHandedOverInput").call(s);
			return turns;
		};
		deepStrictEqual([starts(true, ["monitor", HANDOFF]), starts(false, [HANDOFF]), starts(true, ["monitor"]), starts(true, [])], [0, 1, 1, 1]);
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
		"packages/agent/src/agent.ts", CORE + "/agent-session-runtime.ts", SESSION, DIGEST, CORE + "/engine-turn-hold-notices.ts", CORE + "/host-restart-continuation.ts", CORE + "/lifecycle-session-binding.ts", CORE + "/work-obligations.ts",
		...["host-capabilities.ts", "method-classes-schema-host.ts", "method-classes.ts", "method-effects.ts", "rpc-host-command-types.ts", "rpc-host-response-types.ts", "session-drain.ts", "session-registry.ts",
			"session-router-occupancy.ts", "session-router-open.ts", "session-router-routing.ts", "worker-session-registry.ts"].map((name) => RPC + "/" + name),
	].sort()) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\trequestStepHandoff(): void {", lines: 100 },
	{ file: PATCH, anchor: "+\t\t\t: cut === undefined", lines: 2 },
	{ file: PATCH, anchor: "+\tconst open = asks", lines: 1 },
	{ file: PATCH, anchor: "+\t\tconst isMove =", lines: 2 },
	{ file: PATCH, anchor: "+\t\tconst starting =", lines: 2 },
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
	{ name: "open-question-told-wrong", pattern: /(?:\? |const open = )asks$/g, replace: (match) => match.replace("asks", "!asks") },
	{ name: "open-question-untold", pattern: /\basks(?= \};$|,$)/g, replace: () => "asks: false" },
	{ name: "optional-question-counted", pattern: /\.filter\(\(\{ request \}\) => request\.waitForAnswer\)/g, replace: () => "" },
	{ name: "no-question-counted", pattern: /questions\.length > 0/g, replace: () => "questions.length >= 0" },
	{ name: "notice-last", pattern: /isMove\(right\) - isMove\(left\)/g, replace: () => "isMove(left) - isMove(right)" },
	{ name: "held-notice-waited-for", pattern: /this\._engineTurnHold\.releasing \? /g, replace: () => "true ? " },
	{ name: "input-first", pattern: /if \(starting\.some/g, replace: () => "if (false && starting.some" },
	{ name: "waiting-turn-told-as-writing", pattern: /\.some\(isQuestion\)/g, replace: () => ".some(() => false)" },
	{ name: "busy-session-parked", pattern: /=== "busy"\) return;/g, replace: () => '=== "gone") return;' },
];
