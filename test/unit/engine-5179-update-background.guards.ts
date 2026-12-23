import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import { type Guard, type MutationOperator, type MutationRegion, RELATIONAL_FLIP } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Bug 704: the update-background patch. An update takes a session to the next engine at a step boundary instead of the end of its turn,
// one session (main) can go first, and the next engine is told how to go on. The end-to-end cases are test/contract/update-*.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-update-background.patch`;
const RPC = `${SENPI}/modes/rpc`;
const SESSION = `${SENPI}/core/agent-session.js`;
const OCCUPANCY = `${RPC}/session-router-occupancy.js`;
const DRAIN = `${RPC}/session-drain.js`;
const REGISTRY = `${RPC}/session-registry.js`;
const DIGEST = `${SENPI}/core/extensions/builtin/terminal/restore-digest.js`;

type Fake = Record<string, unknown>;
interface SessionProto {
	beginClose(): void;
	requestStepHandoff(): void;
	awaitOpenAnswer(): (opened: boolean) => void;
	readonly awaitsCellsForHandoff: boolean;
}
type HostEntry = { state?: string; worker?: undefined; runtime?: { session: Fake } };
interface Occupancy {
	handOffSession(host: Fake, command: { id: string; type: string; sessionId: string }): { success: boolean; error?: string };
	sweepDrain(host: Fake): void;
}
interface Digest { isActionable(digest: Fake): boolean }
interface Delivery {
	sendCustomMessage(message: Fake, options: Fake, claim?: Fake, releasedWake?: undefined, itemized?: Fake): Promise<void>;
	_deliverCustomMessage(message: Fake, options: Fake, claim?: Fake): Promise<void>;
}
export interface Modules {
	/** The patch's own members of AgentSession on a fake `this`; `now` moves the clock they read. */
	readonly session: (members: Fake, clock: { now: number }) => SessionProto & Fake;
	/** The engine's two delivery methods on a fake `this`. */
	readonly delivery: (members: Fake) => Delivery & Fake;
	readonly occupancy: Occupancy;
	readonly handle: (serial: number) => string;
	readonly digest: Digest;
	/** The engine's own list of open questions, which the patched drain reads. */
	readonly questions: { registerPendingQuestion(session: string, entry: Fake): () => void };
	readonly integrity: () => void;
}

/** agent-session.js loads the whole engine graph, so the added members are compiled on their own (they read only `this` and the clock). */
function sessionMembers(text: string): Modules["session"] {
	const between = (from: string, to: string) => {
		const start = text.indexOf(from);
		const end = text.indexOf(to, start);
		if (start < 0 || end < 0) throw new Error(`engine_5179_member_missing:${from}`);
		return text.slice(start, end);
	};
	const constants = between("const STEP_HANDOFF_WAIT_MS =", "export class AgentSession {");
	const members = between("    beginClose() {", "    /**\n     * Remove all listeners and disconnect from agent.");
	const compiled = new Function("Date", "process", `${constants}\nreturn class {\n${members}\n};`);
	return (own, clock) => {
		const proto = compiled({ now: () => clock.now }, { env: {} }) as { new(): SessionProto };
		return Object.assign(new proto(), own) as SessionProto & Fake;
	};
}

/** The same for the whole methods the patch adds a refusal to; a module function they call is a no-op here unless `known` has it. */
function deliveryMembers(text: string): Modules["delivery"] {
	const method = (name: string) => {
		const start = text.indexOf(`\n    async ${name}(`);
		const end = text.indexOf("\n    }\n", start);
		if (start < 0 || end < 0) throw new Error(`engine_5179_member_missing:${name}`);
		return text.slice(start, end + 7);
	};
	const known: Fake = { DeliveryTicketRefused: class extends Error { constructor(ticket: string, reason: string) { super(`${ticket} ${reason}`); } }, ENGINE_DELIVERY_KEY_PREFIX: "delivery:" };
	const scope = new Proxy(known, { has: (target, key) => typeof key === "string" && (key in target || !(key in globalThis)), get: (target, key) => typeof key === "symbol" ? undefined : target[key] ?? (() => undefined) });
	const compiled = new Function("scope", `with (scope) { return class {\n${method("sendCustomMessage")}${method("_deliverCustomMessage")}\n}; }`)(scope) as { new(): Delivery };
	return (own) => Object.assign(new compiled(), own) as Delivery & Fake;
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const rpc = await importPlaced(patched, [OCCUPANCY, DRAIN, REGISTRY]);
	const digest = await importPlaced(patched, [DIGEST]);
	const session = patched.texts.get(SESSION);
	if (session === undefined) throw new Error(`engine_5179_patched_missing:${SESSION}`);
	return {
		session: sessionMembers(session),
		delivery: deliveryMembers(session),
		occupancy: rpc[OCCUPANCY] as unknown as Occupancy,
		handle: rpc[REGISTRY]!.sessionHandle as Modules["handle"],
		digest: digest[DIGEST] as unknown as Digest,
		questions: await import(join(patched.candidate, SENPI, "core/extensions/builtin/ask-user/registry.js")) as Modules["questions"],
		integrity: () => patched.integrity([
			`${SENPI}/core/agent-session-runtime.js`, SESSION, DIGEST, `${SENPI}/core/lifecycle-session-binding.js`, `${RPC}/host-capabilities.js`,
			`${RPC}/method-classes-schema-host.js`, `${RPC}/method-classes.js`, DRAIN, REGISTRY, OCCUPANCY, `${RPC}/session-router-open.js`,
			`${RPC}/session-router-routing.js`, `${RPC}/worker-session-registry.js`,
		]),
	};
}

const MINUTE = 60_000;

function engineSession(m: Modules, over: Fake = {}) {
	const clock = { now: 1_000_000 };
	const sent: { content: string; display: unknown; triggerTurn: unknown }[] = [];
	const calls: string[] = [];
	const s = m.session({
		_stepHandoffListeners: new Set([() => { calls.push("detach"); }]), _isAgentRunActive: false, _wakeSources: { activeSources: [] as string[] }, isCompacting: false,
		agent: { state: { pendingToolCalls: new Set<string>() } }, _sessionLogger: { warn: (event: string) => { calls.push(event); } },
		_findLastAssistantMessage: () => undefined, abortCompaction: () => { calls.push("abort compaction"); },
		abortForHostShutdown: async () => { calls.push("abort turn"); },
		sendCustomMessage: async (message: { content: string; display: unknown }, options: { triggerTurn?: unknown }) => { sent.push({ content: message.content, display: message.display, triggerTurn: options.triggerTurn }); },
		...over,
	}, clock);
	return { s, clock, sent, calls };
}

/** A draining or serving host with the sessions of `entries`. A park claims the close: the claim is recorded and the session is gone. */
function rpcHost(entries: Record<string, HostEntry>, over: Fake = {}) {
	const claimed: string[] = [];
	const host: Fake = {
		draining: false, activeRequests: new Map(), handoffClosed: new Set(), handoffParks: 0, parks: { size: 1 }, finalizations: new Map(), sessionsByConnection: new Map(),
		registry: {
			size: 1, peek: (id: string) => entries[id], list: () => Object.keys(entries).map((sessionId) => ({ sessionId, status: "open" })),
			getForCommand: (id: string) => { if (!entries[id]) throw new Error("unknown_session"); return entries[id]; },
			beginClose: (id: string) => {
				claimed.push(id);
				delete entries[id];
				throw new Error("closed elsewhere");
			},
		},
		...over,
	};
	return { host, claimed };
}
const idle = (calls: string[], over: Fake = {}): HostEntry => ({ state: "open", runtime: { session: {
	activitySnapshot: { isStreaming: false, isBashRunning: false, isCompacting: false, hasSessionWork: false, hasActiveWakeSource: false },
	requestStepHandoff() { calls.push("ask"); }, awaitsCellsForHandoff: false, ...over } } });

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{ name: "704 a running session is asked once, leaves its cells, and an idle one starts no automatic turn any more", run(m) {
		const { s, clock, sent, calls } = engineSession(m, { _isAgentRunActive: true });
		s.requestStepHandoff();
		clock.now += MINUTE;
		s.requestStepHandoff();
		deepStrictEqual([calls, s._closing, sent], [["detach"], undefined, []]);
		s._isAgentRunActive = false;
		s.requestStepHandoff();
		deepStrictEqual([calls, s._closing, sent], [["detach"], true, []], "a turn that ended by itself needs no notice");
	} },
	{ name: "704 a turn that ended for the move is gone on with by exactly one notice", async run(m) {
		const failed = engineSession(m, { _stepHandoffEnded: {}, sendCustomMessage: () => Promise.reject(new Error("custody")) });
		failed.s.beginClose();
		await new Promise((resolve) => setImmediate(resolve));
		deepStrictEqual(failed.calls, ["step_handoff_notice_failed"]);
		const { s, sent } = engineSession(m);
		s._stepHandoffEnded = {};
		s.beginClose();
		s.beginClose();
		strictEqual(sent.length, 1);
		deepStrictEqual([sent[0]!.triggerTurn, sent[0]!.display], [true, false]);
		ok(sent[0]!.content.includes("between two steps") && sent[0]!.content.includes("do not repeat finished steps"));
	} },
	{ name: "704 a step is cut only after ten minutes, once, and the notice names what was cut", async run(m) {
		const last = { content: [{ type: "text" }, { type: "toolCall", id: "done", name: "read" }, { type: "toolCall", id: "live", name: "eval" }] };
		const tool = engineSession(m, { _isAgentRunActive: true, _findLastAssistantMessage: () => last, agent: { state: { pendingToolCalls: new Set(["live"]) } } });
		tool.s.requestStepHandoff();
		tool.clock.now += 10 * MINUTE - 1;
		tool.s.requestStepHandoff();
		deepStrictEqual(tool.calls, ["detach"]);
		tool.clock.now += 1;
		tool.s.requestStepHandoff();
		tool.s.requestStepHandoff();
		deepStrictEqual(tool.calls, ["detach", "abort turn"]);
		tool.s._isAgentRunActive = false;
		tool.s.requestStepHandoff();
		ok(tool.sent[0]!.content.includes("the running tool call (eval) was cut after a wait of 10 minutes"), tool.sent[0]!.content);
		for (const [over, what] of [[{}, "the answer you were writing was cut"], [{ isCompacting: true }, "a compaction was cut"]] as const) {
			const other = engineSession(m, { _isAgentRunActive: true, ...over });
			other.s.requestStepHandoff();
			other.clock.now += 10 * MINUTE;
			other.s.requestStepHandoff();
			other.s.beginClose();
			ok(other.sent[0]!.content.includes(what), other.sent[0]!.content);
		}
		const compacting = engineSession(m, { isCompacting: true });
		compacting.s.requestStepHandoff();
		compacting.clock.now += 10 * MINUTE - 1;
		compacting.s.requestStepHandoff();
		deepStrictEqual(compacting.calls, ["detach"]);
		compacting.clock.now += 1;
		compacting.s.requestStepHandoff();
		deepStrictEqual([compacting.calls, compacting.sent], [["detach", "abort compaction"], []]);
	} },
	{ name: "704 the wait of a close counts from its first call, and again from the end of a turn that was cut for it", run(m) {
		const { s, clock } = engineSession(m, { _isAgentRunActive: true });
		const first = clock.now;
		s.beginClose();
		clock.now += 5;
		s.beginClose();
		strictEqual(s._closeBegunAt, first);
		s.requestStepHandoff();
		clock.now += 10 * MINUTE;
		s.requestStepHandoff();
		s.beginClose();
		strictEqual(s._closeBegunAt, clock.now);
	} },
	{ name: "704 a call that still waited for its permission is named as not run, with every call after it", run(m) {
		const call = (id: string, name: string) => ({ type: "toolCall", id, name });
		const last = { content: [call("done", "read"), { type: "text" }, call("asks", "bash"), call("next", "write")] };
		const cutAfter = (over: Fake) => {
			const { s, clock, sent } = engineSession(m, { _isAgentRunActive: true, _findLastAssistantMessage: () => last, agent: { state: { pendingToolCalls: new Set(["asks"]) } }, ...over });
			s.requestStepHandoff();
			clock.now += 10 * MINUTE;
			s.requestStepHandoff();
			s.beginClose();
			return sent[0]!.content;
		};
		const waiting = cutAfter({ _toolPreflights: 1 });
		ok(waiting.includes("had not started and did nothing: bash, write.") && waiting.includes("Make each call again if you still need it") && !waiting.includes("was cut"), waiting);
		ok(cutAfter({ _toolPreflights: 0 }).includes("the running tool call (bash) was cut"));
		ok(cutAfter({ _toolPreflights: 1, agent: { state: { pendingToolCalls: new Set() } } }).includes("the answer you were writing was cut"));
	} },
	{ name: "704 a session that closes starts no turn: the message stays in custody, and an itemized batch learns that it was refused", async run(m) {
		const send = async (over: Fake, options: Fake, itemized?: Fake) => {
			const seen: string[] = [];
			const claim = { resolve: (value: string) => { seen.push(`claim ${value}`); } };
			const s = m.delivery({
				_closing: true, isStreaming: false, _userAbortGeneration: 0, _pendingNextTurnMessages: [], _writtenTicketEntries: new Map(), _pendingCustomTurnHeaders: 0,
				_carryHeldReceipts() {}, _queuedTicketCarrier: () => undefined, sessionManager: { persistHeaderNow: async () => {} },
				workObligations: { open: () => ({ ticket: () => "t1" }), admission: () => "admitted", queue: () => { seen.push("queued"); }, endDelivery: () => { seen.push("released"); } },
				_deliverCustomMessage: async () => { seen.push("delivered"); }, ...over,
			});
			await s.sendCustomMessage({ customType: "x", content: "y" }, options, claim, undefined, itemized);
			return seen;
		};
		const turn = { triggerTurn: true };
		deepStrictEqual(await send({}, turn), ["queued", "claim finished-without-start", "released"]);
		deepStrictEqual(await send({ _closing: false }, turn), ["queued", "delivered", "released"]);
		deepStrictEqual(await send({ isStreaming: true }, turn), ["queued", "delivered", "released"], "the last turn takes it");
		deepStrictEqual(await send({}, {}), ["delivered"], "a message that starts no turn is recorded");
		const refused: string[] = [];
		const batch = { itemIds: ["a"], failed: (error: Error) => { refused.push(error.message); }, persisted() {}, droppedByAbort() {} };
		deepStrictEqual([await send({}, turn, batch), refused], [["claim finished-without-start"], ["t1 session_closing"]]);
		for (const [over, options] of [[{ _closing: false }, turn], [{ isStreaming: true }, turn], [{}, {}]] as const) ok((await send(over, options, batch)).includes("delivered"));
		strictEqual(refused.length, 1);
	} },
	{ name: "704 a turn still being prepared when its session closes asks the model nothing", async run(m) {
		const prompted = async (closes: boolean) => {
			let asked = 0;
			const s = m.delivery({
				_closing: false, isStreaming: false, _userAbortGeneration: 0, _queuedTicketCarrier: () => undefined, _carryHeldReceipts() {}, _persistWatchers: new Map(),
				_wakeGateApplies: () => false, _sessionWorkBarrier: { hasActiveWork: false, begin: () => () => {} }, _compactionLifecycle: { state: { status: "idle" } },
				_lifecycleBinding: { isRestored: true }, _stopEngineTurn: () => false, _recordEngineTurnStart() {}, _pendingEnvironmentContextMessage: () => undefined, _assertModelReadyForTurn: async () => {},
				_enforceCompactionBeforeProvider: async () => {}, _findLastAssistantMessage: () => undefined, _refreshToolDeclarationsForModel() {}, _promptCachePrefixBuilds: { cancelAll() {} },
				_applyBeforeAgentStartResult() {}, _enforceFinalProviderAdmission: async () => {}, workObligations: { passive() {} },
				_extensionRunner: { emitBeforeAgentStart: async () => { s._closing = closes; } }, _promptAgent: async () => { asked++; },
			});
			await s._deliverCustomMessage({ customType: "x", content: "y" }, { triggerTurn: true });
			return asked;
		};
		deepStrictEqual([await prompted(false), await prompted(true)], [1, 0]);
	} },
	{ name: "704 a session waits two minutes for its cells, counted from the end of its turn", run(m) {
		const cells = { activeSources: ["terminal-monitors", "senpi-codemode"] };
		const { s, clock } = engineSession(m, { _isAgentRunActive: true, _wakeSources: cells });
		strictEqual(s.awaitsCellsForHandoff, false, "nobody asked");
		s.requestStepHandoff();
		clock.now += 9 * MINUTE;
		strictEqual(s.awaitsCellsForHandoff, true);
		s._isAgentRunActive = false;
		s._stepHandoffEnded = {};
		s.requestStepHandoff();
		clock.now += MINUTE;
		s.requestStepHandoff();
		clock.now += MINUTE - 1;
		strictEqual(s.awaitsCellsForHandoff, true);
		s.requestStepHandoff();
		clock.now += 1;
		strictEqual(s.awaitsCellsForHandoff, false);
		const none = engineSession(m, { _wakeSources: { activeSources: ["terminal-monitors"] } });
		none.s.requestStepHandoff();
		strictEqual(none.s.awaitsCellsForHandoff, false, "only cells are waited for");
	} },
	{ name: "704 a turn that an open starts asks the model after the open was answered", async run(m) {
		const { s } = engineSession(m);
		strictEqual(s.openTurnStarted, undefined, "no host waits for an open");
		const opened = s.awaitOpenAnswer();
		ok((s.openTurnStarted as unknown) instanceof Promise);
		const answer = s._openAnswer as Promise<boolean>;
		opened(true);
		deepStrictEqual([await answer, s._openAnswer], [true, undefined]);
		const failed = s.awaitOpenAnswer();
		failed(false);
		failed(true);
		strictEqual(await (s._openAnswer as Promise<boolean> | undefined ?? Promise.resolve("released")), "released");
	} },
	{ name: "704 a drain asks every session before it parks one, and a session with a live cell stays", run(m) {
		const asked: string[] = [];
		const { host, claimed } = rpcHost({
			cell: idle(asked, { awaitsCellsForHandoff: true }), running: idle(asked, { activitySnapshot: { isStreaming: true }, agent: { hasQueuedMessages: () => false, state: { pendingToolCalls: new Set() } } }), done: idle(asked),
		}, { draining: true });
		m.occupancy.sweepDrain(host);
		deepStrictEqual([asked.length, claimed], [3, ["done"]]);
		deepStrictEqual([...host.handoffClosed as Set<string>], ["done"]);
	} },
	{ name: "704 one session leaves a serving host, which keeps the others and may open it again", run(m) {
		const asked: string[] = [], others: string[] = [], late: string[] = [];
		const entries: Record<string, HostEntry> = { main: idle(asked), work: idle(others), late: idle(late), old: { state: "open", runtime: { session: {} } },
			asks: idle([], { sessionId: "asks", activitySnapshot: { isStreaming: true, isBashRunning: false, isCompacting: false, hasSessionWork: false, hasActiveWakeSource: false },
				agent: { hasQueuedMessages: () => false, state: { pendingToolCalls: new Set(["question-1"]) } } }) };
		const answered = m.questions.registerPendingQuestion("asks", { request: { requestId: "question-1", waitForAnswer: true }, pending: { state: "pending" } });
		const { host, claimed } = rpcHost(entries);
		const command = (sessionId: string) => ({ id: "1", type: "zgw_handoff_session", sessionId });
		strictEqual(m.occupancy.handOffSession(host, command("gone")).success, false);
		strictEqual(m.occupancy.handOffSession(host, command("old")).error, "handoff_unsupported");
		strictEqual(m.occupancy.handOffSession({ ...host, draining: true }, command("main")).error, "host_draining");
		type Timer = { run: () => void; cleared: boolean; free: boolean; unref(): void };
		const timers: Timer[] = [];
		const real = { set: globalThis.setInterval, clear: globalThis.clearInterval };
		globalThis.setInterval = ((run: () => void) => {
			const timer: Timer = { run, cleared: false, free: false, unref() { timer.free = true; } };
			timers.push(timer);
			return timer;
		}) as never;
		globalThis.clearInterval = ((timer: Timer) => { timer.cleared = true; }) as never;
		try {
			for (const id of ["main", "late", "asks"]) strictEqual(m.occupancy.handOffSession(host, command(id)).success, true);
			const [main, second, asks] = timers as [Timer, Timer, Timer];
			main.run();
			deepStrictEqual([asked, others, claimed, main.cleared, main.free, (host.handoffClosed as Set<string>).size], [["ask"], [], ["main"], false, true, 0]);
			main.run();
			deepStrictEqual([asked, claimed, main.cleared], [["ask"], ["main"], true], "the session has left");
			asks.run();
			deepStrictEqual(claimed, ["main", "asks"], "a session that only waits for the answer to a required question leaves, too");
			host.draining = true;
			second.run();
			deepStrictEqual([late, second.cleared], [[], true], "a drain takes over");
		} finally {
			globalThis.setInterval = real.set;
			globalThis.clearInterval = real.clear;
			answered();
		}
	} },
	{ name: "704 a session handle names its host and is one the thread tools take", run(m) {
		const handle = m.handle(7);
		ok(/^rpc-[0-9a-f-]{13}-7$/.test(handle), handle);
		ok(/^[A-Za-z0-9_-]{16,}$/.test(handle), handle);
		notStrictEqual(m.handle(8), handle);
	} },
	{ name: "704 a background command that ended with its engine wakes the session, and nothing to tell does not", run(m) {
		const digest = (over: Fake) => ({ results: [], backgroundSessions: [], ...over });
		strictEqual(m.digest.isActionable(digest({ backgroundSessions: [{ id: "bash_1", command: "x", outcome: "exited" }] })), true);
		strictEqual(m.digest.isActionable(digest({ backgroundSessions: [{ id: "bash_1", command: "x", outcome: "running" }] })), true);
		strictEqual(m.digest.isActionable(digest({})), false);
		strictEqual(m.digest.isActionable(digest({ results: [{ outcome: "restored" }] })), false);
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "704 the patch and the manifest name the same files and hashes", run: (m) => m.integrity() },
	...BEHAVIOR_GUARDS,
];

const region = (file: string, lines: number): MutationRegion => ({ file: PATCH, anchor: `+++ b/${file}`, lines });
/** The added lines the guards above run; the contract tests run the others. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+    beginClose() {", lines: 97 },
	{ file: PATCH, anchor: "+function stepHandoffNotice(", lines: 8 },
	region(DRAIN, 9), region(REGISTRY, 30), region(DIGEST, 20),
	{ file: PATCH, anchor: "+export function handOffSession(host, command) {", lines: 26 },
	{ file: PATCH, anchor: "+    for (const { sessionId } of host.registry.list())", lines: 2 },
];

/** The default operators, and a dropped statement: apply-patch checks the line counts of a hunk, so an added line is only emptied. */
export const MUTATION_OPERATORS: readonly MutationOperator[] = [RELATIONAL_FLIP, {
	name: "statement-dropped", pattern: /^\+ +(?!return|const|let)[\w.$?]+(?: = .+|\(.*\));$/g, replace: (match) => match.replace(/^(\+ +).*$/, "$1;"),
}];
/** Only added code is under test: a changed context line stops the patch from applying, a comment changes nothing. */
export const isCode = (line: string) => line.startsWith("+") && !/^\+\s*(?:\/\/|\*|\/\*)/.test(line);
