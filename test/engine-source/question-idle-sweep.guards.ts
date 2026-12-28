import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { patchFile } from "../fixtures/engine-source.ts";
import { call, connected, fn, loadConnection, type Loose, make, type Modules, within } from "../fixtures/engine-source-connection.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 811, the question-idle-sweep patch. A required question that was asked again after a handoff or a restart waits without a
// run, so the session looked idle and the idle sweep closed it, which cancelled the question for good. Such a session now
// stays until the question is settled. The guards run the real router and session registry on a clock they set themselves, and
// one real session on the scripted model.
export type { Modules };
const NAME = "question-idle-sweep";
export const PATCH = patchFile("senpi", NAME);
const RPC = "modes/rpc";
const ASK = "core/extensions/builtin/ask-user";
const ENTRIES = ["core/trust-manager.ts", `${RPC}/session-command-router.ts`, `${RPC}/session-drain.ts`, `${RPC}/session-event-writer.ts`,
	`${RPC}/session-registry.ts`, `${RPC}/session-router-occupancy.ts`, `${RPC}/session-router-open.ts`, `${RPC}/session-sweep.ts`];
export const load = (src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> => loadConnection(src, root, NAME, ENTRIES, options);

const INTERRUPTED = "ask-user:interrupted";
const WINDOW = 30 * 60_000;
/** DETACHED_RETIREMENT_GRACE_MS of session-sweep.ts. */
const GRACE = 5_000;

interface Entry { state: string; attachments: number; readonly runtime?: { readonly session: { readonly sessionId: string } } }

/** One RPC host over a real session registry with one open worker session, as the gateway opens a work. Nothing runs in it. */
async function startHost(m: Modules) {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-idle-sweep-")));
	const folder = join(dir, "sessions");
	mkdirSync(folder);
	const log: string[] = [];
	const state = { now: 1_000_000, busy: false };
	const createRuntime = async (options: { readonly cwd: string; readonly agentDir: string; readonly sessionManager: Loose }) => {
		await call(make(m.at("core/trust-manager.ts"), "ProjectTrustStore", options.agentDir), "set", options.cwd, true);
		const append = (options.sessionManager.appendCustomEntry as (type: string, data: Loose) => unknown).bind(options.sessionManager);
		options.sessionManager.appendCustomEntry = (type: string, data: Loose) => { if (type === INTERRUPTED) log.push(`${type} ${String(data.toolCallId)}`); return append(type, data); };
		return {
			session: {
				...fn(m.fakes, "fakeSessionBase")(options) as object,
				sessionId: call(options.sessionManager, "getSessionId"), isFastModeActive: () => false, isStreaming: false, isBashRunning: false,
				get isSessionBusy() { return state.busy; },
				activitySnapshot: { isStreaming: false, isBashRunning: false, isCompacting: false, hasSessionWork: false, hasActiveWakeSource: false },
				agent: { state: { messages: [], pendingToolCalls: new Set() }, hasQueuedMessages: () => false },
				externalAdmission: { hasInputWork: false, list: () => ({ pending: [] }) },
				getContextUsage: () => undefined, favoriteModels: [], scopedModels: [], messages: [], pendingMessageCount: 0, thinkingLevel: "high",
				extensionRunner: { getFlagValues: () => new Map(), hasHandlers: () => false, emit: async () => {} },
				holdAutomaticTurns() {}, beginClose() {}, abort: async () => {}, abortForHostShutdown: async () => {}, waitForIdle: async () => {}, dispose() {},
			},
			services: { cwd: options.cwd, agentDir: options.agentDir }, diagnostics: [],
		};
	};
	const exited = Promise.withResolvers<void>();
	const now = () => state.now;
	const registry = make(m.at(`${RPC}/session-registry.ts`), "RpcSessionRegistry", { agentDir: dir, createRuntime, now });
	const router = make(m.at(`${RPC}/session-command-router.ts`), "SessionCommandRouter", registry, make(m.at(`${RPC}/session-event-writer.ts`), "SessionEventWriter", () => {}),
		{ cwd: dir, hostContext: { host_instance: "guard-host" } },
		async () => ({ handle: async () => {}, dispose: async () => { log.push("dispose"); }, cancelPendingExtensionUiRequests() {}, pendingPrompts: () => [], openPreflights: () => [] }),
		{}, { now, idleEvictionMs: WINDOW, onEmptyExit: () => exited.resolve() }) as {
		readonly context: { readonly handoffClosed: ReadonlySet<string> };
		beginDrain(): Promise<void>; setMemoryPressure(on: boolean): void; sweepIdleSessions(): Promise<void>; dispose(): Promise<void> };
	// Only the guard sweeps, never the host's own timer.
	fn(m.at(`${RPC}/session-router-occupancy.ts`), "stopSweep")(router.context);
	const sessionPath = join(folder, "question.jsonl");
	writeFileSync(sessionPath, `${JSON.stringify({ type: "session", id: crypto.randomUUID(), cwd: dir, timestamp: "2026-12-25T00:00:00.000Z", version: 3 })}\n`);
	strictEqual(await fn(m.at(`${RPC}/session-router-open.ts`), "open")(router.context,
		{ type: "open_session", id: "open", sessionPath, cwd: dir, kind: "worker", retain_on_disconnect: true }, undefined, { reply: false }), undefined);
	const handle = (call(registry, "list") as { sessionId: string }[])[0]!.sessionId;
	const entry = call(registry, "peek", handle) as Entry;
	const { sessionId } = entry.runtime!.session;
	const questions: (() => void)[] = [];
	log.length = 0;
	return {
		state, log, router,
		/** Opens a question in the engine's registry and answers the function that settles it. */
		ask(options: { readonly waits?: boolean; readonly session?: string } = {}) {
			const settle = fn(m.at(`${ASK}/registry.ts`), "registerPendingQuestion")(options.session ?? sessionId,
				{ request: { requestId: "q1", waitForAnswer: options.waits ?? true }, pending: { state: "pending" }, detach() {} }) as () => void;
			questions.push(settle);
			return settle;
		},
		/** The last client goes away; the session was opened to outlive it. */
		detach() { call(registry, "beginClose", handle, undefined, { detach: true }); strictEqual(entry.attachments, 0); },
		/** One sweep `ms` later; answers whether the session is still open. */
		async keptAfter(ms: number) { state.now += ms; await within("a sweep", router.sweepIdleSessions()); return entry.state === "open"; },
		parks: async () => { await within("a drain pass", router.beginDrain()); return router.context.handoffClosed.has(handle); },
		exited: () => within("the end of the drain", exited.promise),
		async close() { for (const settle of questions) settle(); await router.dispose(); rmSync(dir, { recursive: true, force: true }); },
	};
}
type Host = Awaited<ReturnType<typeof startHost>>;
const onHost = (run: (h: Host) => Promise<void>) => async (m: Modules) => {
	const h = await startHost(m);
	try { await run(h); } finally { await h.close(); }
};

interface Verdicts { readonly idle: readonly string[] }
interface Row { readonly attachments: number; lastCommandAt: number; readonly worker?: object; readonly runtime?: object }
/** The sweep's own decision about one attached entry, `WINDOW` after its last command. */
const swept = (m: Modules, entry: Row): boolean => (fn(m.at(`${RPC}/session-sweep.ts`), "selectSweepEvictions")(
	{ list: () => [{ sessionId: "row", status: "open", sessionPath: "/sessions/row.jsonl" }], peek: () => entry },
	WINDOW, WINDOW, () => false, () => false) as Verdicts).idle.length === 1;

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a waiting required question keeps its session past the idle window, and the window counts from the settlement",
		run: onHost(async (h) => {
			const settle = h.ask();
			strictEqual(await h.keptAfter(WINDOW), true);
			strictEqual(await h.keptAfter(20 * WINDOW), true);
			settle();
			strictEqual(await h.keptAfter(WINDOW - 1), true);
			strictEqual(await h.keptAfter(1), false);
		}),
	},
	{
		name: "memory pressure halves the window, but does not take a waiting question",
		run: onHost(async (h) => {
			h.router.setMemoryPressure(true);
			const settle = h.ask();
			strictEqual(await h.keptAfter(WINDOW), true);
			settle();
			strictEqual(await h.keptAfter(WINDOW / 2 - 1), true);
			strictEqual(await h.keptAfter(1), false);
		}),
	},
	{
		name: "a session whose client went away stays while its question waits, and goes at the first sweep after the settlement",
		run: onHost(async (h) => {
			const settle = h.ask();
			h.detach();
			strictEqual(await h.keptAfter(GRACE), true);
			strictEqual(await h.keptAfter(WINDOW), true);
			settle();
			strictEqual(await h.keptAfter(0), false);
		}),
	},
	{
		name: "a drain still parks a session that the sweep kept, and records its question as interrupted first",
		run: onHost(async (h) => {
			h.ask();
			strictEqual(await h.keptAfter(WINDOW), true);
			strictEqual(await h.parks(), true);
			await h.exited();
			deepStrictEqual(h.log, [`${INTERRUPTED} q1`, "dispose"]);
		}),
	},
	{
		name: "a real session that was asked again waits without a run: the sweep keeps it, a handoff parks it, the next engine asks again, and the answer lets it go",
		run: connected({ capabilities: ["question"], extensions: [`${ASK}/index.ts`] }, async (c, m) => {
			c.faux.setResponses([c.ask("call-1", true), c.say("done")]);
			await c.data({ type: "prompt", message: "ask me" });
			await c.question();
			const session = c.session as unknown as Loose & typeof c.session;
			const interrupt = () => fn(m.at(`${ASK}/resume.ts`), "interruptRequiredQuestionsForHostShutdown")(session.sessionManager);
			const asked: { readonly id: string; readonly answer: (response: Loose) => void }[] = [];
			const askAgain = async () => fn(m.at(`${ASK}/resume.ts`), "resumeDanglingQuestion")({ appendEntry() {}, events: { emit() {} }, sendUserMessage() {} }, {
				sessionManager: session.sessionManager, getAskUserSettings: () => ({ timeoutMinutes: 30 }), isIdle: () => true,
				ui: { notify() {}, question: (request: { requestId: string }) => { const { promise, resolve } = Promise.withResolvers<Loose>(); asked.push({ id: request.requestId, answer: resolve }); return promise; } },
			}, await call(session.sessionManager, "getBranch"));
			const pending = () => fn(m.at(`${ASK}/registry.ts`), "getPendingQuestions")(session.sessionId) as { readonly completion: Promise<Loose>; cancel(origin: string): void }[];
			const entry = () => ({ attachments: 1, lastCommandAt: 0, runtime: { session } });
			// The first engine stops, the second one asks again.
			interrupt();
			await within("the end of the run", session.abortForHostShutdown());
			await askAgain();
			deepStrictEqual([asked.map(({ id }) => id), session.isSessionBusy], [["call-1"], false]);
			strictEqual(swept(m, entry()), false);
			const drained = fn(m.at(`${RPC}/session-drain.ts`), "selectDrainVerdicts")(
				{ list: () => [{ sessionId: "row", status: "open", sessionPath: "/sessions/row.jsonl" }], peek: entry },
				() => false, (_id: string, cause: unknown) => { throw cause; }, () => false) as { readonly park: readonly string[] };
			deepStrictEqual(drained.park, ["row"]);
			// The handoff closes the session after its record, and the third engine asks again.
			interrupt();
			for (const question of pending()) question.cancel("session_closed");
			await askAgain();
			deepStrictEqual(asked.map(({ id }) => id), ["call-1", "call-1"]);
			strictEqual(swept(m, entry()), false);
			const settled = pending()[0]!.completion;
			asked[1]!.answer({ status: "answered", answers: {}, unanswered: [] });
			await within("the settlement", settled);
			strictEqual(swept(m, entry()), true);
		}),
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a session without a question goes after the window, not before",
		run: onHost(async (h) => {
			strictEqual(await h.keptAfter(WINDOW - 1), true);
			strictEqual(await h.keptAfter(1), false);
		}),
	},
	{
		name: "a session without a question goes after half the window under memory pressure",
		run: onHost(async (h) => {
			h.router.setMemoryPressure(true);
			strictEqual(await h.keptAfter(WINDOW / 2 - 1), true);
			strictEqual(await h.keptAfter(1), false);
		}),
	},
	{
		name: "a detached session without a question goes after the grace, not before",
		run: onHost(async (h) => {
			h.detach();
			strictEqual(await h.keptAfter(GRACE - 1), true);
			strictEqual(await h.keptAfter(1), false);
		}),
	},
	{
		name: "an optional question, a settled one and one of another session do not keep a session",
		async run(m) {
			await onHost(async (h) => { h.ask({ waits: false }); strictEqual(await h.keptAfter(WINDOW), false); })(m);
			await onHost(async (h) => { h.ask()(); strictEqual(await h.keptAfter(WINDOW), false); })(m);
			await onHost(async (h) => { h.ask({ session: crypto.randomUUID() }); strictEqual(await h.keptAfter(WINDOW), false); })(m);
		},
	},
	{
		name: "a busy session stays and its window starts again once it is idle",
		run: onHost(async (h) => {
			h.state.busy = true;
			strictEqual(await h.keptAfter(WINDOW), true);
			h.state.busy = false;
			strictEqual(await h.keptAfter(WINDOW - 1), true);
			strictEqual(await h.keptAfter(1), false);
		}),
	},
	{
		name: "a session in a worker of its own, which has no runtime here, stays while it is busy and goes when it is idle",
		run(m) {
			strictEqual(swept(m, { attachments: 1, lastCommandAt: 0, worker: { busy: true } }), false);
			strictEqual(swept(m, { attachments: 1, lastCommandAt: 0, worker: { busy: false } }), true);
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes only the idle sweep",
		run: ({ targets }) => deepStrictEqual([...targets], [`packages/coding-agent/src/${RPC}/session-sweep.ts`]),
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ anchor: "+\t\tconst waitsForAnswer = session !== undefined &&", lines: 1 },
	{ anchor: "+\t\tif (entry.worker?.busy || session?.isSessionBusy || waitsForAnswer) {", lines: 1 },
].map((region) => ({ file: PATCH, ...region }));
