import { AssertionError, deepStrictEqual, equal, ok } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Approvals from "../../src/approvals.ts";
import type * as Retry from "../../src/engine/provider-retry.ts";
import type Bridge from "../../host/omo-bridge/provider-retry.ts";
import type * as HubModule from "../../src/hub.ts";
import type * as StoreModule from "../../src/store.ts";
import type * as Watch from "../../src/work-watch.ts";
import type { Guard } from "../fixtures/mutation.ts";

/** `src` lets the Hub guards import the Hub only when they run: the queue guards stay fast. */
type Modules = { readonly retry: typeof Retry; readonly bridge: typeof Bridge; readonly watch: typeof Watch; readonly src: string };

/** A guard deadline is a failed expectation, so a mutant that never sends counts as killed. */
function guardDeadline(name: string, ms: number): { readonly promise: Promise<never>; stop(): void } {
	const deadline = Promise.withResolvers<never>();
	const timer = setTimeout(() => deadline.reject(new AssertionError({ message: name })), ms);
	return { promise: deadline.promise, stop: () => clearTimeout(timer) };
}

const due = 2_000;
const offer = { runId: "failed-run", humanInputRevision: 4, retryAtMs: due };
function lifecycle() {
	return { state: "waiting_human", persisted: true, runPaused: false, holds: [],
		runId: offer.runId, humanInputRevision: offer.humanInputRevision,
		failure: { reason: "provider_error", retryAtMs: due },
		waitingOn: { children: 0, human: [{ kind: "goal_blocked" }], background: [] },
		lastTurnEnd: { endedBy: "provider-error", providerRetryAtMs: due, budgetSpent: false, deadlineStop: false } };
}
function state() {
	return { lifecycle: lifecycle(), isStreaming: false, isBashRunning: false, isCompacting: false,
		paused: false, pendingMessageCount: 0, pendingQuestions: [], pendingDialogs: [] };
}

/** A failed main run due at a real time: the hub's retry queue uses the wall clock. */
function failedRun(runId: string, retryAtMs: number) {
	const live = lifecycle();
	return { ...live, runId, failure: { ...live.failure, retryAtMs }, lastTurnEnd: { ...live.lastTurnEnd, providerRetryAtMs: retryAtMs } };
}

/** Bug 556: a real Hub on a temp store and a scripted engine that counts provider retry requests. */
async function withHub(m: Modules, run: (rig: {
	readonly hub: HubModule.Hub; readonly retries: () => number; readonly retried: Promise<void>; fail(life: ReturnType<typeof failedRun>): Promise<void>;
}) => Promise<void>): Promise<void> {
	const hubModule: typeof HubModule = await import(join(m.src, "hub.ts"));
	const storeModule: typeof StoreModule = await import(join(m.src, "store.ts"));
	const approvals: typeof Approvals = await import(join(m.src, "approvals.ts"));
	const dir = mkdtempSync(join(tmpdir(), "zgw-retry556-"));
	const store = new storeModule.Store(dir);
	const retried = Promise.withResolvers<void>();
	let life: unknown;
	let retries = 0;
	const omo = {
		async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
			if (type === "open_session") return { sessionId: "rpc-1", state: { sessionId: "native-1", isStreaming: false } };
			if (type === "get_state") return { sessionId: "native-1", isStreaming: false, isCompacting: false, isBashRunning: false,
				pendingMessageCount: 0, pendingQuestions: [], lifecycle: life };
			if (type === "get_entries") return { entries: [], leafId: null };
			if (type === "get_available_models") return { models: [] };
			if (type === "list_sessions") return { sessions: [] };
			if (type === "extension_request" && params.name === m.retry.PROVIDER_RETRY_RPC) {
				retries += 1;
				retried.resolve();
				return { kind: "started" };
			}
			return {};
		},
		send() {},
	};
	const hub = new hubModule.Hub(store, new approvals.DialogGate(10_000), { name: "fixture", transcribe: async () => "" },
		{ cwd: dir, sessionDir: dir, permissionPreset: "read-only", sttLanguage: "en" }, () => {});
	hub.attachOmo(omo as never);
	try {
		hub.finishActivityRecovery(await hub.onOmoStatus("ready"));
		await hub.models("main");
		await run({ hub, retries: () => retries, retried: retried.promise, async fail(value) {
			life = value;
			await hub.onEvent({ type: "session_lifecycle", sessionId: "rpc-1", lifecycle: value } as never);
		} });
	} finally {
		hub.stopProviderRetries();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Time is the behavior under test: no retry may be sent after the deadline a Stop cancelled. */
const pastRetry = (retryAtMs: number) => new Promise<void>(resolve => setTimeout(resolve, Math.max(0, retryAtMs + 250 - Date.now())));

function admission(bridge: typeof Bridge) {
	type Api = Parameters<typeof Bridge>[0];
	type Context = Parameters<Parameters<Api["on"]>[1]>[1];
	let invoke: (data: unknown) => unknown = () => { throw new Error("missing_retry_rpc"); };
	let current: unknown = lifecycle();
	let open = true;
	let hold = false;
	const ids = new Set<string>();
	const seen: string[] = [];
	const ctx: Context = { sessionManager: { getEntries: () => [{ type: "custom", customType: "session-lifecycle", data: current }] },
		isIdle: () => true, hasPendingMessages: () => false, isCompacting: () => false, engineTurnsHeld: () => hold };
	bridge({ sessionKind: "worker", sessionContext: { zgw_role: "work", zgw_work: "work" },
		on(_event, start) { start({}, ctx); },
		rpc: { handle(_name, handler) { invoke = handler; } },
		session: { admissionGate: () => ({ can_admit: open, turn_epoch: 2 }), listAdmittedDeliveries: () => ({ pending: [] }),
			admitExternalMessage(input) {
				if (ids.has(input.delivery_id)) return { kind: "already_admitted" };
				ids.add(input.delivery_id);
				seen.push(input.text);
				return { kind: "started" };
			} },
	});
	return { seen, invoke, snapshot(value: unknown) { current = value; }, gate(value: boolean) { open = value; },
		stop() { hold = true; } };
}

/**
 * Bug 555: only the native send (claimDispatch) uses up a run. An attempt that ends before it keeps the run pending, and
 * the run is sent later: by the queue's own retry, or at once by the deliver of a fresh observation of the same offer.
 */
function unsentAttempt(name: string, endAttempt: () => Promise<void>, reobserve: boolean): Guard<Modules> {
	return { name, async run({ retry }) {
		const reported: (number | null)[] = [];
		const queue = new retry.ProviderRetryQueue((_id, at) => { reported.push(at); }, () => due);
		const first = Promise.withResolvers<void>();
		const claimed = Promise.withResolvers<boolean>();
		const deadline = guardDeadline("retry_queue_guard_deadline", 2_000);
		let calls = 0;
		const claim = async (current: Retry.ProviderRetry) => { claimed.resolve(queue.claimDispatch("work", current)); };
		// When the offer is observed again, the first deliver never claims: only the fresh observation's deliver can send.
		const deliver = async (current: Retry.ProviderRetry) => {
			calls += 1;
			if (calls === 1) first.resolve();
			return calls === 1 || reobserve ? endAttempt() : claim(current);
		};
		try {
			queue.observe("work", offer, deliver);
			await Promise.race([first.promise, deadline.promise]);
			// One macrotask turn: the first attempt and every reaction to it have settled.
			await new Promise<void>(resolve => setImmediate(resolve));
			equal(queue.at("work"), due);
			equal(reported.at(-1), due);
			if (reobserve) queue.observe("work", { ...offer }, claim);
			equal(await Promise.race([claimed.promise, deadline.promise]), true);
		} finally {
			deadline.stop();
			queue.disconnect();
		}
	} };
}

export const GUARDS: readonly Guard<Modules>[] = [
	unsentAttempt("(bug 555) a due attempt blocked before the native send keeps the run for a fresh observation", async () => {}, true),
	unsentAttempt("(bug 555) a due state read that fails keeps the run, and the queue sends it later by itself",
		async () => { throw new Error("fixture_rpc_error"); }, false),
	{ name: "only a persisted unowned provider failure can be offered", run({ retry }) {
		const live = lifecycle(), wait = live.waitingOn;
		deepStrictEqual(retry.providerRetry(live), offer);
		for (const value of [
			{ ...live, persisted: false }, { ...live, restoring: true }, { ...live, runPaused: true },
			{ ...live, failure: { reason: "task_error", retryAtMs: due } },
			{ ...live, failure: { reason: "provider_error", retryAtMs: Infinity } },
			{ ...live, state: "done" }, { ...live, state: "running" },
			{ ...live, lastStop: { cause: "aborted" } },
			{ ...live, holds: [{ kind: "session_hold" }] },
			{ ...live, waitingOn: { ...wait, children: 1 } },
			{ ...live, waitingOn: { ...wait, background: [{ source: "provider-retry" }] } },
			{ ...live, waitingOn: { ...wait, human: [{ kind: "goal_paused" }] } },
			{ ...live, waitingOn: { ...wait, human: [{ kind: "goal_blocked" }, { kind: "approval" }] } },
		]) equal(retry.providerRetry(value), null);
	} },
	{ name: "a fresh question, prompt or compaction revokes the offer", run({ retry }) {
		const live = state();
		deepStrictEqual(retry.idleProviderRetry(live), offer);
		for (const value of [{ ...live, isStreaming: true }, { ...live, pendingMessageCount: 1 },
			{ ...live, isCompacting: true }, { ...live, paused: true },
			{ ...live, pendingQuestions: [{}] }, { ...live, pendingDialogs: [{}] }]) equal(retry.idleProviderRetry(value), null);
	} },
	{ name: "a reconnect may replace a due read but cannot repeat a claimed native dispatch", async run({ retry }) {
		const queue = new retry.ProviderRetryQueue(() => {}, () => due);
		const oldRead = Promise.withResolvers<void>();
		const releaseRead = Promise.withResolvers<void>();
		const freshDispatch = Promise.withResolvers<void>();
		// Bug 555: a mutant can now drop the fresh offer before it sends; that is a failed expectation, not a harness error.
		const deadline = guardDeadline("retry_queue_guard_deadline", 2_000);
		const sends: string[] = [];
		try {
			queue.observe("work", offer, async current => {
				oldRead.resolve();
				await releaseRead.promise;
				if (queue.claimDispatch("work", current)) sends.push("old");
			});
			await Promise.race([oldRead.promise, deadline.promise]);
			queue.disconnect();
			queue.observe("work", { ...offer }, async current => {
				if (queue.claimDispatch("work", current)) sends.push("new");
				if (queue.claimDispatch("work", current)) sends.push("duplicate");
				freshDispatch.resolve();
			});
			equal(queue.at("work"), due);
			releaseRead.resolve();
			await Promise.race([freshDispatch.promise, deadline.promise]);
			deepStrictEqual(sends, ["new"]);
			queue.disconnect();
			queue.observe("work", offer, async () => { sends.push("replayed"); });
			equal(queue.at("work"), null);
		} finally {
			deadline.stop();
			releaseRead.resolve();
			queue.disconnect();
		}
	} },
	{ name: "an old run, input revision, deadline or Stop cannot enter native admission", async run({ bridge }) {
		const h = admission(bridge);
		const clock = Date.now;
		try {
			Date.now = () => due - 1;
			await h.invoke(offer);
			Date.now = () => due;
			await h.invoke({ ...offer, runId: "different-run" });
			await h.invoke({ ...offer, humanInputRevision: 3 });
			h.snapshot({ ...lifecycle(), lastTurnEnd: { ...lifecycle().lastTurnEnd, providerRetryAtMs: due + 1 } });
			await h.invoke(offer);
			h.snapshot(lifecycle());
			h.gate(false);
			await h.invoke(offer);
			h.gate(true);
			equal(h.seen.length, 0);
			await h.invoke(offer);
			await h.invoke(offer);
			equal(h.seen.length, 1);
			h.stop();
			h.snapshot({ ...lifecycle(), runId: "stopped-run" });
			await h.invoke({ ...offer, runId: "stopped-run" });
			equal(h.seen.length, 1);
			ok(h.seen[0]?.includes("previous turn"));
		} finally { Date.now = clock; }
	} },
	{ name: "a scheduled retry keeps the work waiting rather than broken", run({ watch }) {
		const at = new Date(due - 100).toISOString();
		const live: Watch.Live = { ...watch.newLive(due - 50), streaming: false, stoppedAt: due - 50,
			lastError: { kind: "retry_exhausted" as const, message: "Fixture 429", at: due - 50 }, providerRetry: due };
		const input = {
			work: { id: "w", status: "running", statusReason: null, createdAt: at, updatedAt: at, latestCommandSeq: 1 },
			commands: [{ id: "c", workId: "w", seq: 1, kind: "start", delivery: "accepted", createdAt: at, acceptedAt: at, payload: {} }],
			updates: [], openDecisions: 0, live, ready: true, now: due - 1,
		} as never;
		const waiting = watch.judge(input);
		equal(waiting.state, "waiting");
		equal(waiting.reason, "provider_retry_scheduled");
		deepStrictEqual(waiting.evidence, { retryAt: new Date(due).toISOString() });
		live.providerRetry = "settling";
		equal(watch.judge(input).reason, "provider_retry_settling");
		delete live.providerRetry;
		equal(watch.judge(input).reason, "retry_exhausted");
	} },
];

/** Bug 556: Hub-level guards, a separate list so their Hub import does not slow the queue guards' mutation runs. */
export const HUB_GUARDS: readonly Guard<Modules>[] = [
	{ name: "(bug 556) a main Stop that reaches no engine cancels the failed run the reconnect reads, until the next turn", async run(m) {
		await withHub(m, async ({ hub, retries, retried, fail }) => {
			// Outage: the scheduled retry is dropped, the Stop finds no session, and the reconnect reads the same failure.
			const stopped = failedRun("stopped-run", Date.now() + 50);
			await fail(stopped);
			await hub.onOmoStatus("disconnected");
			await hub.admitNative(() => hub.interrupt("main"));
			hub.finishActivityRecovery(await hub.onOmoStatus("ready"));
			await fail(stopped);
			await pastRetry(stopped.failure.retryAtMs);
			equal(retries(), 0);
			// A Stop on an idle main also reaches no engine; the next turn ends that Stop, and its own failure is retried once.
			await hub.admitNative(() => hub.interrupt("main"));
			await hub.onEvent({ type: "agent_start", sessionId: "rpc-1" } as never);
			await hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" } as never);
			await fail(failedRun("next-run", Date.now() + 50));
			const deadline = guardDeadline("hub_retry_guard_deadline", 2_000);
			try { await Promise.race([retried, deadline.promise]); } finally { deadline.stop(); }
			equal(retries(), 1);
		});
	} },
];

export async function load(src: string, root: string): Promise<Modules> {
	return { retry: await import(join(src, "engine/provider-retry.ts")),
		bridge: (await import(join(root, "host/omo-bridge/provider-retry.ts"))).default,
		watch: await import(join(src, "work-watch.ts")), src };
}
