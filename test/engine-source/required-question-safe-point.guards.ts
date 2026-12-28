import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { patchFile } from "../fixtures/engine-source.ts";
import { call, connected, type Connection, fn, loadConnection, type Loose, make, type Modules, within } from "../fixtures/engine-source-connection.ts";
import { type Guard, type MutationOperator, type MutationRegion, RELATIONAL_FLIP } from "../fixtures/mutation.ts";

// Bugs 511 and 809, the required-question-safe-point patch. A required question waits for a person, so it pauses the turn's
// inactivity lease and its max runtime, and a generation handoff may park a session whose run waits on required questions only:
// the question is recorded as interrupted, the run ends, and the successor asks the same call again. Any other work still holds the park.
// The guards run the patched modules with the real router and session registry, and one real session on the scripted model.
export type { Modules };
const NAME = "required-question-safe-point";
export const PATCH = patchFile("senpi", NAME);
const RPC = "modes/rpc";
const ASK = "core/extensions/builtin/ask-user";
const ENTRIES = ["core/trust-manager.ts", "core/turn-deadline.ts", `${RPC}/host-conditional-drain.ts`, `${RPC}/session-command-router.ts`,
	`${RPC}/session-drain.ts`, `${RPC}/session-event-writer.ts`, `${RPC}/session-registry.ts`, `${RPC}/session-router-open.ts`];
export const load = (src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> => loadConnection(src, root, NAME, ENTRIES, options);

const INTERRUPTED = "ask-user:interrupted";

/** Opens a question in the engine's registry and answers the function that settles it. */
const openQuestion = (m: Modules, sessionId: string, requestId: string, options: { readonly waits?: boolean; readonly state?: string; readonly detach?: () => void } = {}) =>
	fn(m.at(`${ASK}/registry.ts`), "registerPendingQuestion")(sessionId,
		{ request: { requestId, waitForAnswer: options.waits ?? true }, pending: { state: options.state ?? "pending" }, detach: options.detach ?? (() => {}) }) as () => void;

interface Tracker { inactivityTimer: unknown; maxRuntimeTimer: unknown; readonly current: { readonly limitMs: number } | undefined; renew: () => void; arm(): void; disarm(): void; expire(kind: string): Promise<void> }

function deadline(m: Modules, sessionId: string = crypto.randomUUID(), inactivityMs = 60_000, maxRuntimeMs = 21_600_000, now = () => 123) {
	const stops: string[] = [];
	const elapsed: number[] = [];
	const aborts: string[] = [];
	/** The tool calls of the run that are still open. */
	const calls = new Set<string>();
	const tracker = make(m.at("core/turn-deadline.ts"), "AgentDeadlineTracker", {
		sessionId, isIdle: false, isRetryInFlight: false, agent: { state: { pendingToolCalls: calls } },
		_recordDeadlineStop: ({ kind, elapsedMs }: { kind: string; elapsedMs: number }) => { stops.push(kind); elapsed.push(elapsedMs); },
		abortTurnForDeadline: async () => { aborts.push("abort"); },
		_warnDeadline: (reason: string) => { throw new Error(reason); },
	}, () => ({ inactivityMs, maxRuntimeMs }), now) as Tracker;
	tracker.arm();
	return { tracker, sessionId, stops, elapsed, aborts, calls, leased: () => tracker.inactivityTimer !== undefined };
}

/** Virtual time for the two timers of the deadline tracker. Every other timer runs as usual, the grace it gives an abort too. */
function virtualTime(m: Modules) {
	const grace = m.at("core/turn-deadline.ts").TURN_DEADLINE_GRACE_MS;
	const real = { set: globalThis.setTimeout, clear: globalThis.clearTimeout };
	const live = new Map<unknown, { readonly at: number; readonly run: () => void }>();
	const time = {
		now: 1_000,
		/** The time each live timer has left. */
		left: () => [...live.values()].map(({ at }) => at - time.now),
		/** Lets `ms` pass and runs the timers that come due, in their order. */
		pass(ms: number) {
			const end = time.now + ms;
			for (;;) {
				const due = [...live].filter(([, { at }]) => at <= end).sort(([, a], [, b]) => a.at - b.at)[0];
				if (due === undefined) break;
				live.delete(due[0]);
				time.now = Math.max(time.now, due[1].at);
				due[1].run();
			}
			time.now = end;
		},
		restore() { Object.assign(globalThis, { setTimeout: real.set, clearTimeout: real.clear }); },
	};
	const set = (run: () => void, ms?: number, ...args: []) => {
		if (ms === grace || !/\/core\/turn-deadline\.ts/.test(new Error().stack?.split("\n")[2] ?? "")) return real.set(run, ms, ...args);
		const timer = real.set(() => {}, 0);
		real.clear(timer);
		live.set(timer, { at: time.now + (ms ?? 0), run });
		return timer;
	};
	const clear = (timer: Parameters<typeof clearTimeout>[0]) => { live.delete(timer); real.clear(timer); };
	Object.assign(globalThis, { setTimeout: Object.assign(set, real.set), clearTimeout: clear });
	return time;
}

const LIMIT = 1_000_000;
type Turn = ReturnType<typeof deadline> & { readonly time: ReturnType<typeof virtualTime>; readonly ask: (id: string, options?: { readonly waits?: boolean; readonly own?: boolean }) => () => void };
/** One turn with a max runtime and no inactivity lease on virtual time. A question it asks is one of its open tool calls, unless it is not its `own`. */
const onClock = (run: (turn: Turn, m: Modules) => void | Promise<void>, limit = LIMIT) => async (m: Modules) => {
	const time = virtualTime(m);
	const settles: (() => void)[] = [];
	const turn = deadline(m, crypto.randomUUID(), 0, limit, () => time.now);
	const ask: Turn["ask"] = (id, { waits = true, own = true } = {}) => {
		if (own) turn.calls.add(id);
		const settle = openQuestion(m, turn.sessionId, id, { waits });
		settles.push(settle);
		return settle;
	};
	try { await run({ ...turn, time, ask }, m); } finally {
		turn.tracker.disarm();
		for (const settle of settles) settle();
		time.restore();
	}
};

/** A real session with a max runtime of LIMIT that asks a required question after `worked` ms of its turn; `run` answers it. */
const asksAfter = (worked: number, run: (c: Connection, time: ReturnType<typeof virtualTime>, tracker: Tracker, answer: () => Promise<void>) => Promise<void>) =>
	connected({ capabilities: ["question"], extensions: [`${ASK}/index.ts`] }, async (c, m) => {
		const time = virtualTime(m);
		try {
			const { _deadlineTracker: tracker } = c.session as unknown as { readonly _deadlineTracker: Tracker & { now: () => number } };
			tracker.now = () => time.now;
			call(c.settingsManager, "applyOverrides", { turn_max_runtime_ms: LIMIT });
			c.faux.setResponses([() => { time.pass(worked); return c.ask("call-1", true); }, c.say("done")]);
			await c.data({ type: "prompt", message: "ask me" });
			const question = await c.question();
			await run(c, time, tracker, async () => {
				await c.answer(question.id, { answers: { [(question.questions as { id: string }[])[0]!.id]: { selected: ["SQLite"] } } });
				await within("the end of the run", c.session.waitForIdle());
			});
		} finally {
			time.restore();
		}
	});
/** The results of the question that the session's file holds: whether it is an error, and whether it names the answer. */
const savedAnswers = async (c: Connection) => (await call(c.session.sessionManager, "getBranch") as { readonly message?: { readonly role: string; readonly toolCallId?: string; readonly isError?: boolean } }[])
	.flatMap(({ message }) => message?.role === "toolResult" && message.toolCallId === "call-1" ? [{ isError: message.isError, answered: JSON.stringify(message).includes("SQLite") }] : []);

type Activity = Record<"isStreaming" | "isBashRunning" | "isCompacting" | "hasSessionWork" | "hasActiveWakeSource", boolean>;
const IDLE: Activity = { isStreaming: false, isBashRunning: false, isCompacting: false, hasSessionWork: false, hasActiveWakeSource: false };
const RUNNING: Activity = { ...IDLE, isStreaming: true };
interface Verdicts { readonly park: readonly string[]; readonly gone: readonly string[]; readonly questionWaits?: ReadonlySet<string> }

/** One session as the drain sees it. */
function drained(m: Modules, sessionId: string, activity: Activity, calls: readonly string[]) {
	const state = { activity, calls: new Set(calls), queued: false, worker: undefined as { handoffBusy: boolean } | undefined, path: "/sessions/question.jsonl" as string | undefined, removed: false, inFlight: false };
	const entry = {
		get worker() { return state.worker; },
		runtime: { session: {
			sessionId, get activitySnapshot() { return state.activity; },
			agent: { state: { get pendingToolCalls() { return state.calls; } }, hasQueuedMessages: () => state.queued },
		} },
	};
	const verdicts = (): Verdicts => fn(m.at(`${RPC}/session-drain.ts`), "selectDrainVerdicts")(
		{ list: () => [{ sessionId, status: "open", sessionPath: state.path }], peek: () => entry },
		() => state.inFlight, (_id: string, cause: unknown) => { throw cause; }, () => state.removed) as Verdicts;
	return {
		state, verdicts,
		busy: () => fn(m.at(`${RPC}/session-drain.ts`), "handoffBusy")(entry, sessionId, (_id: string, cause: unknown) => { throw cause; }),
		parks: () => { const { park, questionWaits } = verdicts(); return { park, waits: [...questionWaits ?? []] }; },
	};
}

/** One RPC host over a real session registry with one open session whose activity the guard sets. */
async function startHost(m: Modules, activity: Activity, calls: readonly string[] = []) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-safe-point-")));
	const folder = join(dir, "sessions");
	mkdirSync(folder);
	const log: string[] = [];
	// A run keeps the call of the prompt that started it until it ends (connection-handler.ts promptCalls).
	const state = { activity, queued: false, prompts: activity.isStreaming ? [{}] : [] as object[], preflights: [] as { abandon(): void }[], onHold: () => {} };
	const createRuntime = async (options: { readonly cwd: string; readonly agentDir: string; readonly sessionManager: Loose }) => {
		await call(make(m.at("core/trust-manager.ts"), "ProjectTrustStore", options.agentDir), "set", options.cwd, true);
		const append = (options.sessionManager.appendCustomEntry as (type: string, data: Loose) => unknown).bind(options.sessionManager);
		options.sessionManager.appendCustomEntry = (type: string, data: Loose) => { if (type === INTERRUPTED) log.push(`${type} ${String(data.toolCallId)}`); return append(type, data); };
		return {
			session: {
				...fn(m.fakes, "fakeSessionBase")(options) as object,
				sessionId: call(options.sessionManager, "getSessionId"), get activitySnapshot() { return state.activity; }, isFastModeActive: () => false,
				agent: { state: { messages: [], pendingToolCalls: new Set(calls) }, hasQueuedMessages: () => state.queued }, isStreaming: activity.isStreaming,
				getContextUsage: () => undefined, favoriteModels: [], scopedModels: [], isBashRunning: false, messages: [], pendingMessageCount: 0, thinkingLevel: "high",
				extensionRunner: { getFlagValues: () => new Map(), hasHandlers: () => false, emit: async () => {} },
				holdAutomaticTurns: () => state.onHold(), abort: async () => {}, abortForHostShutdown: async () => { log.push("abort"); }, waitForIdle: async () => {}, dispose() {},
			},
			services: { cwd: options.cwd, agentDir: options.agentDir }, diagnostics: [],
		};
	};
	const exited = Promise.withResolvers<void>();
	const registry = make(m.at(`${RPC}/session-registry.ts`), "RpcSessionRegistry", { agentDir: dir, createRuntime });
	const router = make(m.at(`${RPC}/session-command-router.ts`), "SessionCommandRouter", registry, make(m.at(`${RPC}/session-event-writer.ts`), "SessionEventWriter", () => {}),
		{ cwd: dir, hostContext: { host_instance: "guard-host" } },
		async () => ({ handle: async () => {}, dispose: async () => { log.push("dispose"); }, cancelPendingExtensionUiRequests() {},
			pendingPrompts: () => state.prompts, openPreflights: () => state.preflights }),
		{}, { onEmptyExit: () => exited.resolve() }) as {
		readonly context: { readonly handoffClosed: ReadonlySet<string>; readonly registry: { list(): { sessionId: string }[]; peek(id: string): { runtime?: { session: { sessionId: string } } } | undefined } };
		beginDrain(): Promise<void>; dispose(): Promise<void> };
	const sessionPath = join(folder, "question.jsonl");
	writeFileSync(sessionPath, `${JSON.stringify({ type: "session", id: crypto.randomUUID(), cwd: dir, timestamp: "2026-12-23T00:00:00.000Z", version: 3 })}\n`);
	strictEqual(await fn(m.at(`${RPC}/session-router-open.ts`), "open")(router.context,
		{ type: "open_session", id: "open", sessionPath, cwd: dir, retain_on_disconnect: true }, undefined, { reply: false }), undefined);
	const handle = router.context.registry.list()[0]!.sessionId;
	const sessionId = router.context.registry.peek(handle)!.runtime!.session.sessionId;
	log.length = 0;
	return {
		state, log, sessionId, router, folder,
		ask: (requestId: string) => openQuestion(m, sessionId, requestId, { detach: () => { log.push("detach"); } }),
		/** One whole drain pass; answers whether it parked the session. */
		drain: async () => { await within("a drain pass", router.beginDrain()); return router.context.handoffClosed.has(handle); },
		exited: () => within("the end of the drain", exited.promise),
		async close() { await router.dispose(); rmSync(dir, { recursive: true, force: true }); },
	};
}
type Host = Awaited<ReturnType<typeof startHost>>;
const onHost = (activity: Activity, calls: readonly string[], run: (h: Host, m: Modules) => Promise<void>) => async (m: Modules) => {
	const h = await startHost(m, activity, calls);
	try { await run(h, m); } finally { await h.close(); }
};

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a required wait pauses the inactivity lease, and the last settlement starts a full new one",
		async run(m) {
			const { tracker, sessionId, stops, aborts, leased } = deadline(m);
			strictEqual(leased(), true);
			const first = openQuestion(m, sessionId, "one");
			const last = openQuestion(m, sessionId, "two");
			try {
				strictEqual(leased(), false);
				tracker.renew();
				strictEqual(leased(), false);
				await tracker.expire("inactivity");
				deepStrictEqual([stops, aborts], [[], []]);
				first();
				strictEqual(leased(), false);
				last();
				strictEqual(leased(), true);
				await tracker.expire("inactivity");
				deepStrictEqual([stops, aborts, tracker.current?.limitMs], [["inactivity"], ["abort"], 60_000]);
			} finally {
				first();
				last();
				tracker.disarm();
			}
		},
	},
	{
		name: "a turn that starts while a question waits has no lease; an ended turn no longer follows questions and leaves the next one alone",
		run(m) {
			const sessionId = crypto.randomUUID();
			const waiting = openQuestion(m, sessionId, "one");
			const ended = deadline(m, sessionId);
			const next = deadline(m, sessionId);
			try {
				strictEqual(ended.leased(), false);
				ended.tracker.disarm();
				waiting();
				strictEqual(next.leased(), true);
				next.tracker.disarm();
				let renewed = 0;
				next.tracker.renew = () => { renewed++; };
				openQuestion(m, sessionId, "two")();
				strictEqual(renewed, 0);
			} finally {
				ended.tracker.disarm();
				next.tracker.disarm();
			}
		},
	},
	{
		name: "a drain parks a run that waits on required questions only, and every other work still holds it",
		run(m) {
			const sessionId = crypto.randomUUID();
			const settle = [openQuestion(m, sessionId, "q1"), openQuestion(m, sessionId, "q2")];
			const { state, parks, verdicts } = drained(m, sessionId, RUNNING, ["q1", "q2"]);
			const parked = { park: [sessionId], waits: [sessionId] };
			const held = { park: [], waits: [] };
			const holds = (change: () => void, undo: () => void) => { change(); deepStrictEqual(parks(), held); undo(); deepStrictEqual(parks(), parked); };
			try {
				deepStrictEqual(parks(), parked);
				for (const key of ["isBashRunning", "isCompacting", "hasSessionWork"] as const)
					holds(() => { state.activity = { ...RUNNING, [key]: true }; }, () => { state.activity = RUNNING; });
				holds(() => { state.inFlight = true; }, () => { state.inFlight = false; });
				holds(() => { state.queued = true; }, () => { state.queued = false; });
				holds(() => { state.worker = { handoffBusy: true }; }, () => { state.worker = { handoffBusy: false }; });
				holds(() => { state.calls.add("bash-1"); }, () => { state.calls.delete("bash-1"); });
				holds(() => { state.calls = new Set(); }, () => { state.calls = new Set(["q1"]); });
				// A wake source comes back with the file, as for any parked session.
				state.activity = { ...RUNNING, hasActiveWakeSource: true };
				deepStrictEqual(parks(), parked);
				// Without a file the successor can open, nothing would bring the question back.
				holds(() => { state.path = undefined; }, () => { state.path = "/sessions/question.jsonl"; });
				holds(() => { state.removed = true; }, () => { state.removed = false; });
				state.removed = true;
				deepStrictEqual(verdicts().gone, []);
				state.removed = false;
				for (const end of settle) end();
				deepStrictEqual(parks(), held);
			} finally {
				for (const end of settle) end();
			}
		},
	},
	{
		name: "a handoff records the waiting question before it ends the run, and ends the run before it closes the session",
		run: onHost(RUNNING, ["q1"], async (h) => {
			h.ask("q1");
			strictEqual(await h.drain(), true);
			await h.exited();
			deepStrictEqual(h.log, [`${INTERRUPTED} q1`, "detach", "abort", "dispose"]);
		}),
	},
	{
		name: "a question that was asked again and waits without a run survives the next handoff too",
		run: onHost(IDLE, [], async (h) => {
			h.ask("q1");
			strictEqual(await h.drain(), true);
			await h.exited();
			deepStrictEqual(h.log.slice(0, 2), [`${INTERRUPTED} q1`, "detach"]);
			strictEqual(h.log.at(-1), "dispose");
		}),
	},
	{
		name: "input that arrives while the drain holds the automatic turns keeps the session until a later pass",
		run: onHost(RUNNING, ["q1"], async (h) => {
			h.ask("q1");
			h.state.onHold = () => { h.state.queued = true; };
			strictEqual(await h.drain(), false);
			deepStrictEqual(h.log, []);
			h.state.queued = false;
			strictEqual(await h.drain(), true);
			await h.exited();
		}),
	},
	{
		name: "a new prompt whose preflight is still open keeps the session until a later pass",
		run: onHost(RUNNING, ["q1"], async (h) => {
			h.ask("q1");
			h.state.onHold = () => { h.state.preflights = [{ abandon() {} }]; };
			strictEqual(await h.drain(), false);
			deepStrictEqual(h.log, []);
			h.state.preflights = [];
			strictEqual(await h.drain(), true);
			await h.exited();
		}),
	},
	{
		name: "a real session that waits in a required question can park; after the handoff's stop its file asks the same call again and holds no answer",
		run: connected({ capabilities: ["question"], extensions: [`${ASK}/index.ts`] }, async (c, m) => {
			c.faux.setResponses([c.ask("call-1", true), c.say("not reached")]);
			await c.data({ type: "prompt", message: "ask me" });
			strictEqual((await c.question()).requestId, "call-1");
			const { sessionId } = c.session;
			const verdicts = fn(m.at(`${RPC}/session-drain.ts`), "selectDrainVerdicts")(
				{ list: () => [{ sessionId, status: "open", sessionPath: "/sessions/real.jsonl" }], peek: () => ({ runtime: { session: c.session } }) },
				() => false, (_id: string, cause: unknown) => { throw cause; }, () => false) as Verdicts;
			deepStrictEqual([verdicts.park, [...verdicts.questionWaits ?? []]], [[sessionId], [sessionId]]);
			fn(m.at(`${ASK}/resume.ts`), "interruptRequiredQuestionsForHostShutdown")(c.session.sessionManager);
			await within("the end of the run", c.session.abortForHostShutdown());
			strictEqual(c.session.isIdle, true);
			strictEqual(c.faux.getCallLog().length, 1);
			const asked: string[] = [];
			const successor = crypto.randomUUID();
			fn(m.at(`${ASK}/resume.ts`), "resumeDanglingQuestion")({ appendEntry() {}, events: { emit() {} }, sendUserMessage() {} }, {
				sessionManager: { getSessionId: () => successor }, getAskUserSettings: () => ({ timeoutMinutes: 30 }), isIdle: () => true,
				ui: { notify() {}, question: (request: { requestId: string }) => { asked.push(request.requestId); return new Promise(() => {}); } },
			}, await call(c.session.sessionManager, "getBranch"));
			deepStrictEqual(asked, ["call-1"]);
		}),
	},
	{
		name: "the wait on a required question does not count: the max runtime goes on after the answer with exactly what was left",
		run: onClock(({ ask, time, stops, aborts, elapsed }) => {
			time.pass(400_000);
			const settle = ask("one");
			deepStrictEqual(time.left(), []);
			time.pass(10 * LIMIT);
			deepStrictEqual(stops, []);
			settle();
			deepStrictEqual(time.left(), [600_000]);
			time.pass(599_999);
			deepStrictEqual(stops, []);
			time.pass(1);
			deepStrictEqual([stops, aborts, elapsed], [["max_runtime"], ["abort"], [LIMIT]]);
		}),
	},
	{
		name: "asking again and again does not lift the max runtime: the work between the waits adds up",
		run: onClock(({ ask, time, stops, elapsed }) => {
			for (const [id, left] of [["one", 700_000], ["two", 400_000], ["three", 100_000]] as const) {
				time.pass(300_000);
				const settle = ask(id);
				time.pass(5 * LIMIT);
				settle();
				deepStrictEqual([time.left(), stops], [[left], []]);
			}
			time.pass(100_000);
			deepStrictEqual([stops, elapsed], [["max_runtime"], [LIMIT]]);
		}),
	},
	{
		name: "with two required questions open the max runtime goes on after the last answer only",
		run: onClock(({ ask, time, stops }) => {
			time.pass(100_000);
			const first = ask("one");
			time.pass(LIMIT);
			const last = ask("two");
			time.pass(LIMIT);
			first();
			deepStrictEqual(time.left(), []);
			time.pass(LIMIT);
			last();
			deepStrictEqual([time.left(), stops], [[900_000], []]);
		}),
	},
	{
		name: "a question asked again after a restart does not stop the max runtime of a later turn, and a question of that turn beside it does",
		run: onClock(({ ask, time, tracker, stops, elapsed }) => {
			tracker.disarm();
			const again = ask("earlier", { own: false });
			tracker.arm();
			deepStrictEqual(time.left(), [LIMIT]);
			time.pass(100_000);
			const own = ask("own");
			deepStrictEqual(time.left(), []);
			time.pass(5 * LIMIT);
			own();
			deepStrictEqual(time.left(), [900_000]);
			time.pass(100_000);
			again();
			deepStrictEqual(time.left(), [800_000]);
			time.pass(800_000);
			deepStrictEqual([stops, elapsed], [["max_runtime"], [LIMIT]]);
		}),
	},
	{
		name: "a turn that ended while its question waited leaves nothing of that wait to the next turn",
		run: onClock(({ ask, time, tracker }) => {
			const cut = ask("one");
			deepStrictEqual(time.left(), []);
			tracker.disarm();
			time.pass(LIMIT);
			cut();
			tracker.arm();
			time.pass(100_000);
			const settle = ask("two");
			deepStrictEqual(time.left(), []);
			settle();
			deepStrictEqual(time.left(), [900_000]);
		}),
	},
	{
		name: "a real session goes on in the same run with the answer after its question waited far past the max runtime",
		run: asksAfter(400_000, async (c, time, tracker, answer) => {
			time.pass(5 * LIMIT);
			deepStrictEqual([tracker.current], [undefined]);
			await answer();
			deepStrictEqual([tracker.current], [undefined]);
			strictEqual(c.faux.getCallLog().length, 2);
			deepStrictEqual(await savedAnswers(c), [{ isError: false, answered: true }]);
			ok(JSON.stringify(c.faux.getCallLog()[1]!.context.messages).includes("SQLite"), "the next model step has no answer");
			strictEqual(c.records.filter(({ type }) => type === "agent_start").length, 1);
		}),
	},
	{
		name: "a real session keeps the answer as the tool result even when the max runtime ends the turn before that result is saved",
		run: asksAfter(LIMIT - 1, async (c, time, tracker, answer) => {
			time.pass(LIMIT);
			deepStrictEqual([tracker.current], [undefined]);
			const results: number[] = [];
			// The question's tool is over here, and its result is not in the conversation yet.
			c.session.subscribe(({ type }) => {
				if (type !== "tool_execution_end") return;
				results.push((c.session as unknown as { readonly messages: readonly { readonly role: string }[] }).messages.filter(({ role }) => role === "toolResult").length);
				time.pass(1);
			});
			await answer();
			deepStrictEqual(results, [0]);
			strictEqual(tracker.current?.limitMs, LIMIT);
			deepStrictEqual(await savedAnswers(c), [{ isError: false, answered: true }]);
			strictEqual(c.session.isIdle, true);
		}),
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an optional question and another session's question do not change the lease",
		async run(m) {
			const { tracker, sessionId, stops, aborts } = deadline(m);
			const before = tracker.inactivityTimer;
			const settle = [openQuestion(m, sessionId, "optional", { waits: false }), openQuestion(m, crypto.randomUUID(), "foreign")];
			try {
				strictEqual(tracker.inactivityTimer, before);
				settle[0]!();
				strictEqual(tracker.inactivityTimer, before);
				await tracker.expire("inactivity");
				deepStrictEqual([stops, aborts], [["inactivity"], ["abort"]]);
			} finally {
				for (const end of settle) end();
				tracker.disarm();
			}
		},
	},
	{
		name: "a limit of 0 keeps the lease off",
		run(m) {
			const { tracker, leased } = deadline(m, crypto.randomUUID(), 0);
			tracker.renew();
			const off = leased();
			tracker.disarm();
			strictEqual(off, false);
		},
	},
	{
		name: "an optional question, another session's question and one asked again after a restart leave the max runtime's timer as it is",
		run: onClock(({ ask, time, tracker, stops }, m) => {
			const before = tracker.maxRuntimeTimer;
			notStrictEqual(before, undefined);
			// The last one has the turn look at its open questions: the optional one is a tool call of its own that does not wait.
			const settles = [ask("optional", { waits: false }), openQuestion(m, crypto.randomUUID(), "optional"), ask("earlier", { own: false })];
			try {
				strictEqual(tracker.maxRuntimeTimer, before);
				time.pass(LIMIT - 1);
				for (const settle of settles) settle();
				strictEqual(tracker.maxRuntimeTimer, before);
				deepStrictEqual([time.left(), stops], [[1], []]);
				time.pass(1);
				deepStrictEqual(stops, ["max_runtime"]);
			} finally {
				for (const settle of settles) settle();
			}
		}),
	},
	{
		name: "a turn that its deadline stopped or that ended starts no max runtime again when a question settles",
		run: onClock(({ ask, time, tracker, stops }) => {
			const open = ask("one");
			tracker.disarm();
			open();
			deepStrictEqual(time.left(), []);
			tracker.arm();
			time.pass(LIMIT);
			deepStrictEqual(stops, ["max_runtime"]);
			ask("two")();
			deepStrictEqual(time.left(), []);
		}),
	},
	{
		name: "a max runtime of 0 never starts a timer",
		run: onClock(({ ask, time }) => {
			deepStrictEqual(time.left(), []);
			const settle = ask("one");
			time.pass(LIMIT);
			settle();
			deepStrictEqual(time.left(), []);
		}, 0),
	},
	{
		name: "a run beside an optional question or a settled one is work, and late input still counts a question wait as a running turn",
		run(m) {
			const sessionId = crypto.randomUUID();
			const settle = openQuestion(m, sessionId, "q1", { waits: false });
			const { busy, parks, state } = drained(m, sessionId, RUNNING, ["q1"]);
			try {
				deepStrictEqual(parks().park, []);
				settle();
				const answered = openQuestion(m, sessionId, "q1", { state: "answered" });
				deepStrictEqual(parks().park, []);
				answered();
				const waiting = openQuestion(m, sessionId, "q1");
				strictEqual(busy(), true);
				waiting();
				state.activity = IDLE;
				strictEqual(busy(), false);
				deepStrictEqual(parks().park, [sessionId]);
				state.removed = true;
				deepStrictEqual(parks().park, []);
			} finally {
				settle();
			}
		},
	},
	{
		name: "an idle session keeps its place while a message it accepted has not started its run yet, and parks once that is over",
		run: onHost(IDLE, [], async (h) => {
			h.state.prompts = [{}];
			strictEqual(await h.drain(), false);
			h.state.prompts = [];
			strictEqual(await h.drain(), true);
			await h.exited();
		}),
	},
	{
		name: "an idle session without a question parks as before: nothing is recorded and no run is ended",
		run: onHost(IDLE, [], async (h) => {
			strictEqual(await h.drain(), true);
			await h.exited();
			deepStrictEqual(h.log, ["dispose"]);
		}),
	},
	{
		name: "a session whose folder is gone ends without an interruption record",
		run: onHost(IDLE, [], async (h) => {
			const settle = h.ask("q1");
			rmSync(h.folder, { recursive: true });
			strictEqual(await h.drain(), true);
			await h.exited();
			deepStrictEqual(h.log, ["dispose"]);
			settle();
		}),
	},
	{
		name: "a drain asked for only if the host is idle is refused while a question waits, and an idle host is not busy",
		async run(m) {
			const decide = (h: Host) => fn(m.at(`${RPC}/host-conditional-drain.ts`), "closeIdleDrainAdmission")(h.router.context, "guard-host") as { readonly reason?: string };
			await onHost(RUNNING, ["q1"], async (h) => {
				const settle = h.ask("q1");
				strictEqual(decide(h).reason, "host_busy");
				// A run that a notice started has no open prompt of its own: only its question says the host is not idle.
				h.state.prompts = [];
				strictEqual(decide(h).reason, "host_busy");
				settle();
			})(m);
			await onHost(IDLE, [], async (h) => { notStrictEqual(decide(h).reason, "host_busy"); })(m);
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

const SRC = "packages/coding-agent/src";
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes only the files the guards run, and the owner type of one upstream test",
		run: ({ targets }) => deepStrictEqual([...targets].sort(), [
			`${SRC}/${ASK}/registry.ts`, `${SRC}/core/turn-deadline.ts`,
			...["host-conditional-drain.ts", "session-drain.ts", "session-router-close.ts", "session-router-occupancy.ts"].map((name) => `${SRC}/${RPC}/${name}`),
			"packages/coding-agent/test/suite/regressions/3227-turn-deadline-tracker.test.ts",
		].sort()),
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ anchor: "+\t\tif (blockingListeners.get(sessionId) === listener)", lines: 1 },
	{ anchor: "+\tif (entry.request.waitForAnswer)", lines: 1 },
	{ anchor: "+\t\tif (entry.request.waitForAnswer)", lines: 1 },
	{ anchor: "+\t\tthis.renew();", lines: 1 },
	{ anchor: "+\t\tthis.waitingSinceMs = undefined;", lines: 1 },
	{ anchor: "+\t\t\tthis.renew();", lines: 1 },
	{ anchor: "+\t\t\tthis.followOwnQuestions();", lines: 1 },
	{ anchor: "+\t\tthis.startMaxRuntimeTimer();", lines: 1 },
	{ anchor: "+\t\tif (this.deadlineValue !== undefined) return;", lines: 1 },
	{ anchor: "+\t\t\t({ request }) => request.waitForAnswer && calls.has(", lines: 1 },
	{ anchor: "+\t\tif (waits === (this.waitingSinceMs !== undefined))", lines: 1 },
	{ anchor: "+\t\tif (this.waitingSinceMs === undefined) {", lines: 1 },
	{ anchor: "+\t\t\tthis.waitingSinceMs = this.now();", lines: 1 },
	{ anchor: "+\t\t\tclearTimeout(this.maxRuntimeTimer);", lines: 1 },
	{ anchor: "+\t\t\tthis.startedAtMs += ", lines: 1 },
	{ anchor: "+\t\t\tthis.waitingSinceMs = undefined;", lines: 1 },
	{ anchor: "+\t\t\tthis.startMaxRuntimeTimer();", lines: 1 },
	{ anchor: "+\t\tconst leftMs = ", lines: 1 },
	{ anchor: "+\t\tif (maxRuntimeMs > 0) this.maxRuntimeTimer = ", lines: 1 },
	{ anchor: "+\t\tif (inactivityMs <= 0 || hasBlockingQuestion(", lines: 1 },
	{ anchor: "+\t\tthis.stopWatchingQuestions?.();", lines: 1 },
	{ anchor: '+\t\tif (kind === "inactivity" && hasBlockingQuestion(', lines: 1 },
	{ anchor: "+\tif (verdicts.questionWaits.size > 0) return", lines: 1 },
	{ anchor: '+\t\tif (activity === "busy") continue;', lines: 1 },
	{ anchor: '+\t\tif (activity === "question") {', lines: 1 },
	{ anchor: "+\t\t\tif (sessionPath === undefined || removed) continue;", lines: 1 },
	{ anchor: '+\treturn drainActivity(entry, sessionId, unreadable) !== "idle";', lines: 1 },
	{ anchor: '+\t\tif (entry.worker?.handoffBusy === true) return "busy";', lines: 1 },
	{ anchor: "+\t\treturn waitsOnlyOnRequiredQuestions(session, snapshot)", lines: 1 },
	{ anchor: "+\t\t\t.filter(({ request, pending }) =>", lines: 1 },
	{ anchor: "+\tif (snapshot.isBashRunning ||", lines: 1 },
	{ anchor: "+\tif (session.agent.hasQueuedMessages())", lines: 1 },
	{ anchor: "+\treturn calls.size > 0 &&", lines: 1 },
	{ anchor: "+\t\tif (verdicts.questionWaits.has(sessionId) &&", lines: 1 },
	{ anchor: "+\tif (entry === undefined || drainRequestInFlight(host, sessionId))", lines: 1 },
	{ anchor: "+\tif (entry === undefined || drainActivity(entry, sessionId, () => {}) !== \"question\")", lines: 1 },
	{ anchor: "+\treturn host.activeRequests.has(sessionId) ||", lines: 1 },
	{ anchor: '+\treturn drainActivity(entry, sessionId, () => {}) === "question";', lines: 1 },
	{ anchor: '+\t\treason === "handoff_parked" &&', lines: 1 },
	{ anchor: "+\t\tsession !== undefined &&", lines: 1 },
	{ anchor: "+\t\tinterruptRequiredQuestionsForHostShutdown(session.sessionManager);", lines: 1 },
	{ anchor: "+\t\tawait abortForHostShutdownWithin(sessionId, retained);", lines: 1 },
].map((region) => ({ file: PATCH, ...region }));
// apply-patch checks hunk line counts and the leading "+", so every mutant rewrites one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	RELATIONAL_FLIP,
	{ name: "statement-dropped", pattern: /(?<=^\+\t+)(?:this\.(?:renew|followOwnQuestions|startMaxRuntimeTimer)\(\)|clearTimeout\(.*\)|this\.(?:waitingSinceMs|startedAtMs) \+?= .*|this\.stopWatchingQuestions\?\.\(\)|interruptRequiredQuestionsForHostShutdown\(.*\)|await abortForHostShutdownWithin\(.*\));$/g, replace: () => "" },
	{ name: "check-dropped", pattern: /(?<=^\+\t+)if \(.*\) return(?: .*)?;$/g, replace: () => "" },
	{ name: "question-not-told", pattern: /(?<=^\+\t+)if \(entry\.request\.waitForAnswer\) .*;$/g, replace: () => "" },
	{ name: "optional-question-told", pattern: /(?<=^\+\t+)if \(entry\.request\.waitForAnswer\) /g, replace: () => "" },
	{ name: "optional-question-waits", pattern: /request\.waitForAnswer && (?=calls)/g, replace: () => "" },
	{ name: "worked-time-forgotten", pattern: / - \(this\.now\(\) - this\.startedAtMs\)/g, replace: () => "" },
	{ name: "limit-check-dropped", pattern: /(?<=^\+\t+)if \(maxRuntimeMs > 0\) /g, replace: () => "" },
	{ name: "any-question-call-parks", pattern: /\.every\(/g, replace: () => ".some(" },
];
