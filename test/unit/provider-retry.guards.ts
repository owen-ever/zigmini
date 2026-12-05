import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { join } from "node:path";
import type * as Retry from "../../src/engine/provider-retry.ts";
import type Bridge from "../../host/omo-bridge/provider-retry.ts";
import type * as Watch from "../../src/work-watch.ts";
import type { Guard } from "../fixtures/mutation.ts";

type Modules = { readonly retry: typeof Retry; readonly bridge: typeof Bridge; readonly watch: typeof Watch };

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

export const GUARDS: readonly Guard<Modules>[] = [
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
		const deadline = Promise.withResolvers<never>();
		const timeout = setTimeout(() => deadline.reject(new Error("retry_queue_guard_deadline")), 2_000);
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
			clearTimeout(timeout);
			releaseRead.resolve();
			queue.disconnect();
		}
	} },
	{ name: "an old run, input revision, deadline or Stop cannot enter native admission", run({ bridge }) {
		const h = admission(bridge);
		const clock = Date.now;
		try {
			Date.now = () => due - 1;
			h.invoke(offer);
			Date.now = () => due;
			h.invoke({ ...offer, runId: "different-run" });
			h.invoke({ ...offer, humanInputRevision: 3 });
			h.snapshot({ ...lifecycle(), lastTurnEnd: { ...lifecycle().lastTurnEnd, providerRetryAtMs: due + 1 } });
			h.invoke(offer);
			h.snapshot(lifecycle());
			h.gate(false);
			h.invoke(offer);
			h.gate(true);
			equal(h.seen.length, 0);
			h.invoke(offer);
			h.invoke(offer);
			equal(h.seen.length, 1);
			h.stop();
			h.snapshot({ ...lifecycle(), runId: "stopped-run" });
			h.invoke({ ...offer, runId: "stopped-run" });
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

export async function load(src: string, root: string): Promise<Modules> {
	return { retry: await import(join(src, "engine/provider-retry.ts")),
		bridge: (await import(join(root, "host/omo-bridge/provider-retry.ts"))).default,
		watch: await import(join(src, "work-watch.ts")) };
}
