import { deepStrictEqual, ok, rejects } from "node:assert/strict";
import { setSystemTime } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ClientModule from "../../src/omo/client.ts";
import type * as StoreModule from "../../src/store.ts";
import type * as RecoveryModule from "../../src/work-recovery.ts";
import type * as WatchModule from "../../src/work-watch.ts";
import type * as WorkModule from "../../src/work.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 655 mutation guards: one engine command without an answer, or refused, during a reconnect must not keep the stall watch of the
// other works off. The Store, WorkRouter, WorkWatcher and session files are real; only the engine and the time are not.
export interface Modules {
	readonly client: typeof ClientModule;
	readonly recovery: typeof RecoveryModule;
	readonly store: typeof StoreModule;
	readonly watch: typeof WatchModule;
	readonly work: typeof WorkModule;
}

const T0 = Date.parse("2026-12-21T00:00:00.000Z");
const SECOND = 1_000;
const MIN = 60 * SECOND;

/** One engine command that goes wrong. A session command does so for work 2 only; `list_sessions` belongs to no work. */
interface Fault {
	readonly command: "list_sessions" | "open_session" | "get_entries" | "get_state" | "prompt";
	readonly how: "silent" | "refused" | "retryable";
	/** The work a session command goes wrong for; 2 when absent. */
	readonly work?: 1 | 2;
}
/** A command the engine has not answered yet. */
interface Held {
	readonly command: string;
	readonly work: number;
	answer(over?: Record<string, unknown>): void;
	refuse(): void;
}
const faultName = (fault: Fault) => `${fault.command}${fault.command === "list_sessions" ? "" : " of work 2"} ${fault.how === "silent" ? "never answers" : "is refused"}`;

/**
 * Fake time: Date and every setTimeout, so a time limit in the code under test runs here without real waiting. All other waits of
 * the rig are promises, so one setImmediate turn (left real) runs everything that became possible.
 */
function fakeTime() {
	const real = { set: globalThis.setTimeout, clear: globalThis.clearTimeout };
	const timers = new Map<object, { readonly at: number; readonly run: () => void }>();
	setSystemTime(new Date(T0));
	globalThis.setTimeout = ((run: (...args: unknown[]) => void, ms = 0, ...args: unknown[]) => {
		const handle = { ref: () => handle, unref: () => handle };
		timers.set(handle, { at: Date.now() + ms, run: () => run(...args) });
		return handle;
	}) as unknown as typeof setTimeout;
	globalThis.clearTimeout = ((handle: object) => { timers.delete(handle); }) as unknown as typeof clearTimeout;
	const turn = () => new Promise<void>((done) => { setImmediate(done); });
	// The router schedules a dispatch with setImmediate, so what follows a read needs a few turns.
	const settle = async () => { for (let i = 0; i < 4; i++) await turn(); };
	return {
		settle,
		/** Runs every timer due until `at`, each at its own time and with its effects settled before the next one. */
		async until(at: number): Promise<void> {
			// What the test just did takes effect now, not after the next timer.
			await settle();
			for (;;) {
				const due = [...timers].filter(([, timer]) => timer.at <= at).sort(([, a], [, b]) => a.at - b.at)[0];
				if (!due) break;
				timers.delete(due[0]);
				setSystemTime(new Date(Math.max(Date.now(), due[1].at)));
				due[1].run();
				await settle();
			}
			setSystemTime(new Date(at));
			await settle();
		},
		restore() {
			globalThis.setTimeout = real.set;
			globalThis.clearTimeout = real.clear;
			setSystemTime();
		},
	};
}

/** The engine side: every session is stopped and healthy, except for the commands a fault covers. */
class Engine {
	currentStatus: ClientModule.OmoStatus = "ready";
	readonly held: Held[] = [];
	readonly sent: { readonly command: string; readonly work: number; readonly second: number; readonly params: Record<string, unknown> }[] = [];

	constructor(private readonly m: Modules, public faults: readonly Fault[], private readonly workOf: (session: string) => number,
		private readonly state: Record<string, unknown>) {}

	send(): void {}

	command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
		const session = String(params.sessionPath ?? params.sessionId);
		const work = this.workOf(session);
		this.sent.push({ command: type, work, second: (Date.now() - T0) / SECOND, params });
		const answer = this.answer(type, session);
		const fault = this.faults.find((one) => one.command === type && (type === "list_sessions" || work === (one.work ?? 2)));
		if (!fault) return Promise.resolve(answer as T);
		if (fault.how !== "silent") return Promise.reject(new this.m.client.OmoCommandError(type, fault.how === "refused" ? "busy" : "session_closing"));
		return new Promise<T>((resolve, reject) => {
			this.held.push({ command: type, work, answer: (over = {}) => resolve({ ...answer, ...over } as T),
				refuse: () => reject(new this.m.client.OmoCommandError(type, "busy")) });
		});
	}

	/** The engine is healthy again; the commands it left unanswered are answered now, or stay lost. */
	recover(held: "answered" | "lost"): void {
		this.faults = [];
		if (held === "answered") for (const command of this.held.splice(0)) command.answer();
	}

	/** When a command was sent for a work, in seconds since T0. */
	seconds(command: string, work: number): number[] {
		return this.sent.filter((one) => one.command === command && one.work === work).map((one) => one.second);
	}

	private answer(type: string, session: string): Record<string, unknown> {
		const state = { sessionId: `durable-${session}`, ...this.state };
		if (type === "list_sessions") return { sessions: [] };
		if (type === "open_session") return { sessionId: session, state };
		if (type === "get_state") return state;
		if (type === "get_entries") return { entries: [] };
		if (type === "extension_request") return { tasks: [] };
		return {};
	}
}

type Counts = readonly [work1: number, work2: number];

/**
 * Two works that each reported progress and stopped at minute 0, and a reconnect at minute 1. `first` is the work the router reads
 * first: a stuck work must not hold back the works after it either.
 */
interface Rig {
	readonly engine: Engine;
	readonly router: WorkModule.WorkRouter;
	readonly store: StoreModule.Store;
	readonly watcher: WatchModule.WorkWatcher;
	readonly ids: Readonly<Record<1 | 2, string>>;
	readonly paths: Readonly<Record<1 | 2, string>>;
	readonly errors: readonly string[];
	/** Every isStreaming the router applied for work 2, and how often it bound a session of work 2. */
	readonly runtime: readonly boolean[];
	readonly bound: () => number;
	/** When each recovery ended, in seconds since T0. */
	readonly finished: readonly number[];
	at(minutes: number, expected: Counts, when: string): Promise<void>;
	/** Runs the time on to this second after T0. */
	until(second: number): Promise<void>;
	disconnect(): void;
	ready(main?: Promise<unknown>): void;
}
interface Setup {
	/** The main conversation's recovery; it ended when absent. */
	readonly main?: () => Promise<unknown>;
	/** False: the works never reported. */
	readonly reported?: boolean;
	/** Engine state fields of every session, over the stopped and healthy ones. */
	readonly state?: Record<string, unknown>;
	readonly replies?: WorkModule.WorkRouterOptions["replies"];
	/**
	 * Bug 674: the waiting questions and dialogs a state read lists go to the watcher as requests without a card, as src/main.ts
	 * does through hub.uncardedRequests before the UI replay brought their cards (this rig has no replay).
	 */
	readonly uncarded?: boolean;
	/** Runs while the engine is away. */
	readonly away?: (store: StoreModule.Store, ids: Readonly<Record<1 | 2, string>>) => void;
}
async function reconnected(m: Modules, fault: Fault | readonly Fault[] | null, first: 1 | 2, run: (h: Rig) => Promise<void>, setup: Setup = {}): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-recovery-"));
	const time = fakeTime();
	const store = new m.store.Store(dir);
	const paths = { 1: join(dir, "work-1.jsonl"), 2: join(dir, "work-2.jsonl") };
	const engine = new Engine(m, fault === null ? [] : "command" in fault ? [fault] : fault, (session) => session === paths[1] ? 1 : session.startsWith(paths[2]) ? 2 : 0,
		{ isStreaming: false, lifecycle: { state: "waiting_human", waitingOn: { children: 0, background: [] } }, ...setup.state });
	const watcher = new m.watch.WorkWatcher(store, { requestStatus() {}, alerted() {}, changed() {} });
	const errors: string[] = [];
	const runtime: boolean[] = [];
	const finished: number[] = [];
	let bound = 0;
	const hooks = watcher.routerHooks();
	const router = new m.work.WorkRouter(store, engine, {
		sessionDir: dir, permissionPreset: "read-only", onPublished() {}, onUpdate: () => watcher.schedule(),
		onError: (error) => errors.push(String(error)), ...hooks,
		...(setup.replies ? { replies: setup.replies } : {}),
		...(setup.uncarded ? { onPendingUi: ((owner, questions, dialogs) =>
			watcher.humanRequests(owner.scope.slice("work:".length), [...(questions ?? []), ...(dialogs ?? [])].flatMap((frame) => typeof frame.id === "string" ? [frame.id] : []))) satisfies WorkModule.WorkRouterOptions["onPendingUi"] } : {}),
		onRuntime: (workId, streaming) => {
			if (workId === ids[2]) runtime.push(streaming);
			hooks.onRuntime(workId, streaming);
		},
		onBound: (owner) => { if (owner.sessionPath === paths[2]) bound++; },
	});
	const ids = { 1: "", 2: "" };
	const disconnect = () => {
		engine.currentStatus = "disconnected";
		watcher.pause();
		void router.onStatus("disconnected");
	};
	const ready = (main: Promise<unknown> = Promise.resolve()) => {
		engine.currentStatus = "ready";
		void m.recovery.recoverWorks({ main, watcher, works: router, current: () => engine.currentStatus === "ready",
			report: (error) => errors.push(`work recovery: ${String(error)}`) })
			.then(() => { finished.push((Date.now() - T0) / SECOND); }).catch((error: unknown) => errors.push(`work recovery failed: ${String(error)}`));
	};
	try {
		store.createConversation("main", "main");
		store.setThread("main", join(dir, "main.jsonl"));
		for (const n of first === 1 ? [1, 2] as const : [2, 1] as const) {
			// The router reads works in the order of their creation times.
			setSystemTime(new Date(T0 + (n === first ? 0 : 1)));
			const { work, command } = store.createWork({ ownerConv: "main", title: `work ${n}`, goal: "g", cwd: dir, sessionPath: paths[n],
				requestKey: `start-${n}`, sourceSessionPath: join(dir, "main.jsonl"), payload: { instructions: "go" } });
			ids[n] = work.id;
			store.setWorkCommandDelivery(command.id, "accepted");
			store.observeWork(work.id, "running", "agent_start");
			if (setup.reported !== false) store.recordWorkUpdate(work.id, { sourceKey: `report-${n}`, kind: "progress", commandSeq: command.seq, summary: "working", details: {} });
			writeFileSync(paths[n], `${JSON.stringify({ type: "message", id: "e", parentId: null, timestamp: new Date(T0).toISOString(), message: { role: "assistant", content: [] } })}\n`);
		}
		const alerts = (id: string) => store["listWorkUpdates"](id).filter((update) => update.sourceKey.startsWith("watch:stall:")).length;

		disconnect();
		setup.away?.(store, ids);
		await time.until(T0 + MIN);
		ready(setup.main?.());
		await time.settle();

		await run({ engine, router, store, watcher, ids, paths, errors, runtime, bound: () => bound, finished, disconnect, ready, until: (second) => time.until(T0 + second * SECOND), async at(minutes, expected, when) {
			await time.until(T0 + minutes * MIN);
			deepStrictEqual({ work1: alerts(ids[1]), work2: alerts(ids[2]) }, { work1: expected[0], work2: expected[1] },
				`stall alerts at minute ${minutes.toFixed(1)} (${when}), work ${first} read first, errors: ${errors.join("; ") || "none"}`);
		} });
	} finally {
		watcher.stop();
		router.stop();
		time.restore();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

const JUST_BEFORE = 10 - SECOND / MIN;
const ORDERS = [1, 2] as const;
const LIST_FAULTS: readonly Fault[] = [{ command: "list_sessions", how: "refused" }, { command: "list_sessions", how: "silent" }];
const SILENT_WORK: readonly Fault[] = (["get_state", "get_entries", "open_session"] as const).map((command) => ({ command, how: "silent" }));
const WORK_FAULTS: readonly Fault[] = [...SILENT_WORK, { command: "get_state", how: "refused" }];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a healthy engine: each stopped work gets its stall alert at 10 minutes", run: async (m) => {
		for (const first of ORDERS) await reconnected(m, null, first, async ({ at }) => {
			await at(JUST_BEFORE, [0, 0], "before the stall time");
			await at(11, [1, 1], "after the stall time");
			await at(59, [1, 1], "before the second alert");
			await at(180, [2, 2], "three hours later");
		});
	} },
	// list_sessions says nothing about one work, so both works are judged as with a healthy engine.
	...LIST_FAULTS.map((fault): Guard<Modules> => ({ name: `${faultName(fault)}: each stopped work still gets its stall alert at 10 minutes`, run: async (m) => {
		for (const first of ORDERS) await reconnected(m, fault, first, async ({ at }) => {
			await at(JUST_BEFORE, [0, 0], "before the stall time");
			await at(11, [1, 1], "after the stall time");
			await at(59, [1, 1], "before the second alert");
			await at(180, [2, 2], "three hours later");
		});
	} })),
	...WORK_FAULTS.map((fault): Guard<Modules> => ({ name: `${faultName(fault)}: work 1 gets its stall alert at 10 minutes, and the unread work 2 ${fault.how === "silent" ? "one after 150 minutes" : "none, because reconcile asked main about the refusal"}`, run: async (m) => {
		for (const first of ORDERS) await reconnected(m, fault, first, async ({ at }) => {
			await at(JUST_BEFORE, [0, 0], "before the stall time");
			await at(11, [1, 0], "after the stall time");
			await at(149, [2, 0], "before the longest quiet wait ends");
			await at(180, [2, fault.how === "silent" ? 1 : 0], "three hours later");
		});
	} })),
	// The engine recovers at minute 20 on the same connection. Nothing else touches work 2, so its next read is the gateway's own.
	...SILENT_WORK.flatMap((fault) => (["answered", "lost"] as const).map((held): Guard<Modules> => ({
		name: `${faultName(fault)} until minute 20, then ${held === "answered" ? "the late answer comes" : "only a later attempt is answered"}: work 2 is judged too`,
		run: async (m) => {
			for (const first of ORDERS) await reconnected(m, fault, first, async ({ engine, at }) => {
				await at(20, [1, 0], "work 2 still unread");
				engine.recover(held);
				await at(80, [2, 2], "an hour after the engine recovered");
				await at(180, [2, 2], "three hours after the stop");
			});
		},
	}))),

	// The rechecks. Work 2 is read first, at second 60; a miss ends 30 seconds after its command, a refusal at once.
	...([...SILENT_WORK, { command: "get_state", how: "retryable" }, { command: "open_session", how: "retryable" }] as const).map((fault): Guard<Modules> => ({
		name: `${fault.command} of work 2 ${fault.how === "silent" ? "never answers" : "is refused for now"}: it is sent again after a delay that doubles from 30 seconds to 10 minutes`,
		run: (m) => reconnected(m, fault, 2, async ({ engine, until, errors }) => {
			await until(2_399);
			deepStrictEqual(engine.seconds(fault.command, 2), fault.how === "silent" ? [60, 120, 210, 360, 630, 1_140, 1_770] : [60, 90, 150, 270, 510, 990, 1_590, 2_190]);
			ok(errors.some((error) => error.includes(fault.how === "silent" ? "omo_unanswered: work" : "session_closing")), errors.join("; "));
		}),
	})),
	{ name: "a hard refusal is not sent again, and the work is judged by it", run: (m) => reconnected(m, { command: "get_state", how: "silent" }, 2, async ({ engine, router, ids, until }) => {
		await until(70);
		deepStrictEqual(router.reconcileItems(), []);
		engine.held[0]?.refuse();
		await until(1_800);
		deepStrictEqual(engine.seconds("get_state", 2), [60]);
		deepStrictEqual(router.reconcileItems().map((item) => [item.workId, item.reason]), [[ids[2], "reconcile_confirm_unreachable"]]);
	}) },
	{ name: "a recheck that is answered ends the refusal: the work is judged by what was read", run: (m) => reconnected(m, { command: "get_state", how: "retryable" }, 2, async ({ engine, router, ids, until }) => {
		await until(89);
		deepStrictEqual(router.reconcileItems().map((item) => item.workId), [ids[1]]);
		engine.recover("lost");
		await until(1_800);
		deepStrictEqual(engine.seconds("get_state", 2), [60, 90]);
		deepStrictEqual(router.reconcileItems().map((item) => [item.workId, item.reason]).sort(), [[ids[1], "reconcile_confirm_no_report"], [ids[2], "reconcile_confirm_no_report"]].sort());
	}, { reported: false }) },
	{ name: "the rechecks stop when the work ends", run: (m) => reconnected(m, { command: "get_state", how: "silent" }, 2, async ({ engine, store, ids, until }) => {
		await until(180);
		store.recordWorkUpdate(ids[2], { sourceKey: "done", kind: "completed", commandSeq: store.getWork(ids[2])!.latestCommandSeq, summary: "done", details: {} });
		await until(1_800);
		deepStrictEqual(engine.seconds("get_state", 2), [60, 120]);
	}) },
	{ name: "the rechecks stop when the router stops", run: (m) => reconnected(m, { command: "get_state", how: "silent" }, 2, async ({ engine, router, until }) => {
		await until(180);
		router.stop();
		await until(1_800);
		deepStrictEqual(engine.seconds("get_state", 2), [60, 120]);
	}) },
	{ name: "the rechecks stop with the connection, and the next one starts with the first delay again", run: (m) => reconnected(m, { command: "get_state", how: "silent" }, 2, async ({ engine, disconnect, ready, until }) => {
		await until(180);
		disconnect();
		for (const command of engine.held.splice(0)) command.refuse();
		await until(300);
		deepStrictEqual(engine.seconds("get_state", 2), [60, 120]);
		ready();
		await until(500);
		deepStrictEqual(engine.seconds("get_state", 2), [60, 120, 300, 360, 450]);
	}) },
	{ name: "the rechecks stop when a late answer or another read of the work arrives", run: async (m) => {
		await reconnected(m, { command: "get_state", how: "silent" }, 2, async ({ engine, until, runtime }) => {
			await until(100);
			engine.recover("answered");
			await until(1_800);
			deepStrictEqual({ sent: engine.seconds("get_state", 2), runtime }, { sent: [60], runtime: [false] });
		});
		await reconnected(m, { command: "get_state", how: "silent" }, 2, async ({ engine, router, paths, until, runtime }) => {
			await until(100);
			engine.recover("lost");
			router.onEvent({ type: "agent_settled", sessionId: paths[2] });
			await until(1_800);
			deepStrictEqual({ sent: engine.seconds("get_state", 2), runtime }, { sent: [60, 100], runtime: [false] });
		});
	} },
	{ name: "one work at a time: a recheck waits for the read before it, and a queued one ends with its connection", run: (m) => reconnected(m,
		[{ command: "get_state", how: "silent" }, { command: "get_state", how: "retryable", work: 1 }], 2, async ({ engine, disconnect, ready, until }) => {
			// Both rechecks are due at second 120; work 2 gets no answer until 150.
			await until(140);
			deepStrictEqual([engine.seconds("get_state", 2), engine.seconds("get_state", 1)], [[60, 120], [90]]);
			await until(150);
			deepStrictEqual(engine.seconds("get_state", 1), [90, 150]);
			// Second 210: both are due again and work 1 is queued behind work 2 when the connection changes.
			await until(220);
			deepStrictEqual([engine.seconds("get_state", 2), engine.seconds("get_state", 1)], [[60, 120, 210], [90, 150]]);
			engine.faults = [];
			disconnect();
			ready();
			for (const command of engine.held.splice(0)) command.refuse();
			await until(1_800);
			deepStrictEqual([engine.seconds("get_state", 2), engine.seconds("get_state", 1)], [[60, 120, 210, 220], [90, 150, 220]]);
		}) },

	{ name: "recovery ends after every work was read or missed its bound", run: (m) => reconnected(m, { command: "get_state", how: "silent" }, 2, async ({ engine, router, finished, until }) => {
		await until(89);
		deepStrictEqual(finished, []);
		// Bug 704: an update lets the old engine drain only when this is true, so a work without an answer must not keep it false.
		deepStrictEqual(router.attached, false);
		await until(100);
		deepStrictEqual({ finished, read: engine.seconds("get_state", 1) }, { finished: [90], read: [90] });
		deepStrictEqual(router.attached, true);
		deepStrictEqual(engine.sent.find((one) => one.command === "list_sessions")?.params, { include_workers: true });
	}) },
	{ name: "two reads of a work at the same time are one", run: (m) => reconnected(m, null, 2, async ({ engine, router, ids, until }) => {
		await until(70);
		await Promise.all([router.reconcile(ids[2]), router.reconcile(ids[2])]);
		deepStrictEqual(engine.seconds("get_state", 2), [60, 70]);
	}) },
	{ name: "a command that was being sent when the gateway went away is unknown, and a delivered one stays delivered", run: (m) => reconnected(m, null, 2, async ({ store, ids, until }) => {
		await until(70);
		deepStrictEqual(store["listWorkCommands"](ids[2]).map((command) => [command.delivery, command.error]), [["accepted", null], ["unknown", "gateway_restarted"]]);
	}, { away: (store, ids) => {
		const command = store.addWorkCommand(ids[2], { kind: "instruct", requestKey: "more", sourceSessionPath: "main", payload: { instructions: "more" } });
		store.setWorkCommandDelivery(command.id, "sending");
	} }) },
	{ name: "a recovery whose connection was replaced touches nothing of the new one", run: async (m) => {
		await reconnected(m, { command: "list_sessions", how: "silent" }, 2, async ({ engine, router, store, ids, disconnect, ready, until }) => {
			await until(70);
			engine.faults = [{ command: "prompt", how: "silent", work: 1 }];
			disconnect();
			ready();
			await until(75);
			router.requestStatus(ids[1], "status", "how is it going?");
			// The old recovery stops waiting for its session list at second 90.
			await until(95);
			deepStrictEqual(store["listWorkCommands"](ids[1]).at(-1)?.delivery, "sending");
		});
		// The old recovery ends as soon as its read does. It does not queue the other work behind the reads of the new connection.
		await reconnected(m, { command: "get_state", how: "silent" }, 2, async ({ engine, finished, disconnect, ready, until }) => {
			await until(70);
			disconnect();
			ready();
			for (const command of engine.held.splice(0)) command.refuse();
			await until(75);
			deepStrictEqual(finished.length, 1, "the new recovery still waits for work 2");
		});
		// The old recovery was reading its last work. That it ended does not say that the works are back on the new connection (bug 704).
		await reconnected(m, { command: "get_state", how: "silent" }, 1, async ({ engine, router, disconnect, ready, until }) => {
			await until(70);
			disconnect();
			ready();
			for (const command of engine.held.splice(0)) command.refuse();
			await until(75);
			deepStrictEqual(router.attached, false, "the new recovery still waits for work 2");
		});
		// The pass over the ended works reads the mode and then, before it waits for anything, a revision for each work it visits. The open
		// works read revisions too, but never in that same step.
		let endedWorks = 0, visited = 0, passing = false;
		const replies = {
			settings: () => { endedWorks++; passing = true; queueMicrotask(() => { passing = false; }); return { mode: "all-replies" }; },
			revision: () => { if (passing) visited++; return 0; }, observe() {},
		} as unknown as WorkModule.WorkRouterOptions["replies"];
		await reconnected(m, { command: "get_state", how: "silent" }, 2, async ({ engine, disconnect, ready, until }) => {
			await until(70);
			engine.faults = [];
			disconnect();
			ready();
			for (const command of engine.held.splice(0)) command.refuse();
			await until(100);
			deepStrictEqual([endedWorks, visited], [1, 1], "only the new recovery looks for the last reply of the work that ended");
		}, { replies, away: (store, ids) => {
			store.recordWorkUpdate(ids[1], { sourceKey: "done", kind: "completed", commandSeq: store.getWork(ids[1])!.latestCommandSeq, summary: "done", details: {} });
		} });
	} },

	// The answers of older attempts.
	{ name: "a state read answered after its session closed changes nothing", run: (m) => reconnected(m, { command: "get_state", how: "silent" }, 2, async ({ engine, router, paths, runtime, until }) => {
		await until(70);
		router.onEvent({ type: "session_closed", sessionId: paths[2], reason: "closed" });
		engine.held[0]?.answer();
		await until(71);
		deepStrictEqual(runtime, []);
	}) },
	{ name: "a state read answered after a newer one was applied changes nothing; in order both are applied", run: async (m) => {
		for (const [order, applied] of [[[1, 0], [true]], [[0, 1], [false, true]]] as const) await reconnected(m, { command: "get_state", how: "silent" }, 2, async ({ engine, runtime, until }) => {
			await until(130);
			const [older, newer] = engine.held;
			for (const index of order) {
				(index === 0 ? older : newer)?.answer({ isStreaming: index === 1 });
				await until(131 + index);
			}
			deepStrictEqual(runtime, applied);
		});
	} },
	{ name: "the first answered open binds the work: a second one neither binds again nor brings a closed session back", run: async (m) => {
		const silent: readonly Fault[] = [{ command: "open_session", how: "silent" }, { command: "get_state", how: "silent" }];
		await reconnected(m, silent, 2, async ({ engine, bound, until }) => {
			await until(130);
			const [older, newer] = engine.held;
			older?.answer();
			await until(131);
			newer?.answer();
			await until(132);
			deepStrictEqual(bound(), 1);
		});
		await reconnected(m, silent, 2, async ({ engine, router, store, ids, paths, bound, until }) => {
			await until(130);
			const [older, newer] = engine.held;
			newer?.answer();
			await until(131);
			router.onEvent({ type: "session_closed", sessionId: paths[2], reason: "closed" });
			older?.answer();
			await until(132);
			deepStrictEqual(bound(), 1);
			// The next command opens the session anew instead of using the closed one.
			engine.faults = [];
			router.requestStatus(ids[2], "status", "how is it going?");
			await until(133);
			deepStrictEqual({ bound: bound(), opens: engine.seconds("open_session", 2).slice(2), delivery: store["listWorkCommands"](ids[2]).at(-1)?.delivery },
				{ bound: 2, opens: [132], delivery: "accepted" });
		});
	} },
	{ name: "a command that waits for the unanswered open goes out with the open sent again, whatever the first one says", run: async (m) => {
		for (const late of ["lost", "refused"] as const) await reconnected(m, { command: "open_session", how: "silent" }, 2, async ({ engine, router, ids, until }) => {
			await until(65);
			router.requestStatus(ids[2], "status", "how is it going?");
			await until(130);
			deepStrictEqual(engine.seconds("open_session", 2), [60, 120]);
			const [older, newer] = engine.held;
			if (late === "refused") older?.refuse();
			await until(131);
			newer?.answer();
			await until(132);
			deepStrictEqual({ opens: engine.seconds("open_session", 2), prompts: engine.seconds("prompt", 2) }, { opens: [60, 120], prompts: [131] });
		});
	} },
	// Bug 674: what the engine answers after the 30 second bound. Work 2 is read first, at second 60.
	...([["busy", "refused"], ["session_closing", "retryable"]] as const).map(([code, how]): Guard<Modules> => ({
		name: `the open sent again is refused (${code}), then the first open is answered late: work 2 is read and judged`,
		run: (m) => reconnected(m, { command: "open_session", how: "silent" }, 2, async ({ engine, at, until }) => {
			await until(100);
			engine.faults = [{ command: "open_session", how }];
			await until(125);
			deepStrictEqual(engine.seconds("open_session", 2), [60, 120]);
			engine.held.splice(0)[0]?.answer();
			await at(11, [1, 1], "after the stall time");
			ok(engine.seconds("get_state", 2).length > 0, `state reads of work 2: ${engine.seconds("get_state", 2).join(",") || "none"}`);
			await at(59, [1, 1], "before the second alert");
			await at(180, [2, 2], "three hours later");
		}),
	})),
	...([25, 40] as const).map((after): Guard<Modules> => ({
		name: `a hard refusal of the read ${after} seconds after it was sent is reconcile evidence, and the read is not sent again`,
		run: (m) => reconnected(m, { command: "get_state", how: "silent" }, 2, async ({ engine, router, ids, errors, until }) => {
			await until(60 + after);
			engine.held.splice(0)[0]?.refuse();
			await until(1_800);
			deepStrictEqual({ sent: engine.seconds("get_state", 2), items: router.reconcileItems().map((item) => [item.workId, item.reason]) },
				{ sent: [60], items: [[ids[2], "reconcile_confirm_unreachable"]] });
			ok(errors.some((error) => error.includes("get_state: busy")), errors.join("; "));
		}),
	})),
	{ name: "an open answered after the bound, then a hard refusal of the read: the refusal is reconcile evidence", run: (m) => reconnected(m,
		{ command: "open_session", how: "silent" }, 2, async ({ engine, router, ids, until }) => {
			await until(100);
			engine.faults = [{ command: "get_state", how: "refused" }];
			engine.held.splice(0)[0]?.answer();
			await until(1_800);
			deepStrictEqual({ opens: engine.seconds("open_session", 2), sent: engine.seconds("get_state", 2), items: router.reconcileItems().map((item) => [item.workId, item.reason]) },
				{ opens: [60], sent: [100], items: [[ids[2], "reconcile_confirm_unreachable"]] });
		}) },
	{ name: "a refusal that comes after a newer read of the work was applied changes nothing", run: (m) => reconnected(m, { command: "get_state", how: "silent" }, 2, async ({ engine, router, until, runtime }) => {
		await until(125);
		const [older, newer] = engine.held.splice(0);
		newer?.answer();
		await until(126);
		older?.refuse();
		await until(1_800);
		deepStrictEqual({ sent: engine.seconds("get_state", 2), runtime, items: router.reconcileItems() }, { sent: [60, 120], runtime: [false], items: [] });
	}) },
	{ name: "a read sent again while the first one was unanswered is no second sighting of a request without a card", run: (m) => reconnected(m, { command: "get_state", how: "silent" }, 2,
		async ({ engine, watcher, store, ids, until }) => {
			await until(125);
			const [older, newer] = engine.held.splice(0);
			older?.answer();
			await until(126);
			newer?.answer();
			await until(127);
			deepStrictEqual(engine.seconds("get_state", 2), [60, 120]);
			const verdict = watcher.verdict(store.getWork(ids[2])!);
			ok(verdict.reason !== "human_request_without_card" && verdict.state !== "broken", `work 2: ${verdict.state}/${verdict.reason}`);
		}, { uncarded: true, state: { pendingDialogs: [{ id: "perm-1", method: "confirm" }] } }) },
	{ name: "two reads one after the other that list the same request without a card still mark the work broken", run: (m) => reconnected(m, null, 2,
		async ({ engine, watcher, router, store, ids, until }) => {
			await until(70);
			deepStrictEqual(watcher.verdict(store.getWork(ids[2])!).reason !== "human_request_without_card", true);
			await router.reconcile(ids[2]);
			await until(71);
			deepStrictEqual(engine.seconds("get_state", 2), [60, 70]);
			const verdict = watcher.verdict(store.getWork(ids[2])!);
			deepStrictEqual([verdict.state, verdict.reason], ["broken", "human_request_without_card"]);
		}, { uncarded: true, state: { pendingDialogs: [{ id: "perm-1", method: "confirm" }] } }) },
	{ name: "the queue of long reads: a history that keeps coming keeps its place, and one without an answer gives it up after 30 seconds", run: (m) => reconnected(m,
		{ command: "get_entries", how: "silent" }, 2, async ({ engine, until }) => {
			await until(80);
			engine.held[0]?.answer({ hasMore: true, nextSince: "e1" });
			// Recovery goes on with work 1 at second 90, but the second page may take until 110.
			await until(109);
			deepStrictEqual([engine.seconds("get_entries", 2), engine.seconds("get_state", 1), engine.seconds("get_entries", 1)], [[60, 80], [90], []]);
			await until(110);
			deepStrictEqual(engine.seconds("get_entries", 1), [110]);
		}) },

	// The main conversation's recovery, which comes before the works on both paths of src/main.ts.
	{ name: "main's recovery never ends: each stopped work still gets its stall alert", run: async (m) => {
		for (const first of ORDERS) await reconnected(m, null, first, async ({ at, errors }) => {
			await at(JUST_BEFORE, [0, 0], "before the stall time");
			await at(13, [1, 1], "after the stall time");
			await at(59, [1, 1], "before the second alert");
			await at(180, [2, 2], "three hours later");
			deepStrictEqual(errors, ["work recovery: Error: omo_unanswered: main recovery"]);
		}, { main: () => new Promise(() => {}) });
	} },
	{ name: "main's recovery fails: each stopped work still gets its stall alert, and the caller gets the error", run: async (m) => {
		for (const first of ORDERS) await reconnected(m, null, first, async ({ at, errors }) => {
			await at(11, [1, 1], "after the stall time");
			deepStrictEqual(errors, ["work recovery failed: Error: main failed"]);
		}, { main: () => Promise.reject(new Error("main failed")) });
	} },
	{ name: "the order: main, then the works, then the watcher; it ends when main's recovery ended", run: async (m) => {
		const time = fakeTime();
		try {
			const start = (current: () => boolean, works: () => Promise<void> = async () => {}) => {
				const log: string[] = [];
				const main = Promise.withResolvers<void>();
				const result = m.recovery.recoverWorks({ main: main.promise, current, report: () => log.push("report"),
					watcher: { beginObserving: () => log.push("observe"), resume: () => log.push("resume") },
					works: { onStatus: (status) => { log.push(`works ${status}`); return works(); } } });
				void result.then((started) => log.push(`ended ${started}`), (error: unknown) => log.push(String(error)));
				return { log, main, result };
			};
			const all = ["observe", "works ready", "resume"];

			const usual = start(() => true);
			await time.until(T0 + m.recovery.MAIN_RECOVERY_WAIT_MS - 1);
			deepStrictEqual(usual.log, []);
			usual.main.resolve();
			await time.until(T0 + 10 * MIN);
			deepStrictEqual(usual.log, [...all, "ended true"]);

			const slow = start(() => true);
			await time.until(T0 + 20 * MIN);
			deepStrictEqual(slow.log, ["report", ...all]);
			slow.main.resolve();
			await time.settle();
			deepStrictEqual(slow.log, ["report", ...all, "ended true"]);

			const gone = start(() => false);
			gone.main.resolve();
			await time.settle();
			deepStrictEqual(gone.log, ["ended false"]);

			let current = true;
			const lost = start(() => current, async () => { current = false; });
			lost.main.resolve();
			await time.settle();
			deepStrictEqual(lost.log, ["observe", "works ready", "ended true"]);

			const broken = start(() => true, () => Promise.reject(new Error("works failed")));
			broken.main.resolve();
			await rejects(broken.result, /works failed/);
			deepStrictEqual(broken.log.slice(0, 3), all);
		} finally {
			time.restore();
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	// onStatus up to the new generation, then "ready" up to its loop. The branch of the ended works inside the loop belongs to
	// work-reconnect.guards.ts and notification-history.guards.ts.
	{ file: "src/work.ts", anchor: "\tasync onStatus(status: OmoStatus): Promise<void> {", lines: 7 },
	{ file: "src/work.ts", anchor: 'listed = await answered(this.omo.command("list_sessions"', lines: 16 },
	{ file: "src/work.ts", anchor: "\tasync reconcile(workId: string): Promise<void> {" },
	{ file: "src/work.ts", anchor: "\tprivate recover(workId: string, generation: number" },
	{ file: "src/work.ts", anchor: "\tprivate async recoverNow(" },
	{ file: "src/work.ts", anchor: "\tprivate recheck(workId: string" },
	{ file: "src/work.ts", anchor: "\tprivate applies(workId: string" },
	{ file: "src/work.ts", anchor: "\tprivate walk<T>(" },
	{ file: "src/work.ts", anchor: "const prior = this.opening.get(work.id);", lines: 2 },
	{ file: "src/work.ts", anchor: "const opening: Opening =", lines: 1 },
	{ file: "src/work.ts", anchor: "const bound = this.bindings.get(work.id);", lines: 3 },
	{ file: "src/work.ts", anchor: "if (this.opening.get(work.id)?.promise === opening.promise)", lines: 1 },
	{ file: "src/work.ts", anchor: "const newest = this.opening.get(work.id);", lines: 2 },
	{ file: "src/work.ts", anchor: "!this.applies(workId, attempt)) return;", lines: 3 },
	// Bug 674.
	{ file: "src/work.ts", anchor: "\tprivate refusedRead(workId: string" },
	{ file: "src/work.ts", anchor: "if (this.opening.get(work.id)?.promise !== opening.promise) void this.recover(", lines: 1 },
	{ file: "src/work.ts", anchor: "const sighting = attempt > (this.uiSightings.get(workId) ?? 0);", lines: 4 },
	{ file: "src/work-recovery.ts", anchor: "export async function answered<T>(" },
	{ file: "src/work-recovery.ts", anchor: "\ttry {", lines: 17 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	client: await import(join(src, "omo/client.ts")),
	recovery: await import(join(src, "work-recovery.ts")),
	store: await import(join(src, "store.ts")),
	watch: await import(join(src, "work-watch.ts")),
	work: await import(join(src, "work.ts")),
});
