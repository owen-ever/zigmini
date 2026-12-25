import { deepStrictEqual } from "node:assert/strict";
import { setSystemTime } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ClientModule from "../../src/omo/client.ts";
import type * as StoreModule from "../../src/store.ts";
import type * as WatchModule from "../../src/work-watch.ts";
import type * as WorkModule from "../../src/work.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 791, the root: the engine refuses open_session for now while the router sends a command. The router must try again by itself, as it
// does for a refused recovery read (bug 655), or the command and all behind it wait for a new command, a reconnect or a restart.
// The Store, the WorkRouter and the WorkWatcher are real; only the engine and the time are not.
export interface Modules {
	readonly client: typeof ClientModule;
	readonly store: typeof StoreModule;
	readonly watch: typeof WatchModule;
	readonly work: typeof WorkModule;
}

export const load = async (src: string, _root: string): Promise<Modules> => ({
	client: await import(join(src, "omo/client.ts")), store: await import(join(src, "store.ts")), watch: await import(join(src, "work-watch.ts")), work: await import(join(src, "work.ts")),
});

const T0 = Date.parse("2026-12-21T00:00:00.000Z");
const SECOND = 1_000;

/** Date and every setTimeout are fake, as in the bug 655 guards; all other waits are promises, which a few setImmediate turns settle. */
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
	const settle = async () => { for (let i = 0; i < 4; i++) await new Promise<void>((done) => { setImmediate(done); }); };
	return {
		settle,
		async until(at: number): Promise<void> {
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

interface Refusal { readonly code: string; readonly data?: Record<string, unknown> }
const MEMORY: Refusal = { code: "host_memory_pressure" };
const FOR_GOOD: Refusal = { code: "session_open_failed" };

/** The start command of a work and an instruction behind it were both refused at second 0, and the engine goes on refusing. */
function rig(m: Modules, first: Refusal) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-admission-resend-"));
	const time = fakeTime();
	const store = new m.store.Store(dir);
	const path = join(dir, "work.jsonl");
	const opens: number[] = [];
	const prompts: string[] = [];
	const known = new Set<unknown>();
	const errors: unknown[] = [];
	let refusal: Error | null = null;
	let stateRefusal: Error | null = null;
	/** Opens the engine leaves without an answer, while [holding]. */
	let holding = false;
	const held: ((error: Error) => void)[] = [];
	const refusalOf = ({ code, data }: Refusal) => {
		const error = new m.client.OmoCommandError("open_session", code, data);
		known.add(error);
		return error;
	};
	const state = { sessionId: "durable", isStreaming: false, lifecycle: { state: "waiting_human", waitingOn: { children: 0, background: [] } } };
	const engine = {
		currentStatus: "ready", send() {},
		async command(type: string, params: Record<string, unknown> = {}) {
			if (type === "open_session") {
				opens.push(Math.floor((Date.now() - T0) / SECOND));
				if (holding) await new Promise((_, reject) => { held.push(reject); });
				if (refusal) throw refusal;
				return { sessionId: "s1", state };
			}
			if (type === "get_state" && stateRefusal) throw stateRefusal;
			if (type === "prompt") prompts.push(String(params.clientInputId));
			return { get_state: state, get_entries: { entries: [] }, list_sessions: { sessions: [] }, extension_request: { tasks: [] }, prompt: { disposition: "started" } }[type] ?? {};
		},
	};
	const watcher = new m.watch.WorkWatcher(store, { requestStatus() {}, alerted() {}, changed() {} });
	const router = new m.work.WorkRouter(store, engine as never, { sessionDir: dir, permissionPreset: "read-only", onPublished() {}, onUpdate: () => watcher.schedule(),
		// A recovery read without an answer is reported too (bug 655).
		onError: (error) => { if (!known.has(error) && !String(error).includes("omo_unanswered")) errors.push(error); }, ...watcher.routerHooks() });
	const ids: string[] = [];
	let workId = "";
	let key = 0;
	const t = {
		store, router, prompts, ids,
		get workId() { return workId; },
		/** The seconds at which the engine was asked to open the session; tries in the same second count once. */
		tries: () => [...new Set(opens)],
		opens: () => opens.length,
		/** What the next opens are refused with; null opens the session. */
		refuse(next: Refusal | null) { refusal = next && refusalOf(next); },
		/** What the next state reads are refused with; null answers them. */
		refuseState(next: Refusal | null) { stateRefusal = next && refusalOf(next); },
		hold() { holding = true; },
		async release(next: Refusal) {
			holding = false;
			for (const reject of held.splice(0)) reject(refusalOf(next));
			await time.settle();
		},
		deliveries: () => ids.map((id) => store.getWorkCommand(id)?.delivery),
		/** Not awaited: a held open holds the dispatch too. */
		async dispatch() { void router.dispatch(workId); await time.settle(); },
		async send() {
			ids.push(store.addWorkCommand(workId, { kind: "instruct", requestKey: `next-${++key}`, sourceSessionPath: path, payload: { instructions: "next" } }).id);
			await t.dispatch();
		},
		/** The session leaves the engine, so the next command has to open it again. */
		async leave() { router.onEvent({ type: "session_closed", sessionId: "s1", reason: "handoff_parked" } as never); await time.settle(); },
		async disconnect() { engine.currentStatus = "disconnected"; void router.onStatus("disconnected"); await time.settle(); },
		until: (second: number) => time.until(T0 + second * SECOND),
		card: () => { const v = watcher.verdict(store.getWork(workId)!); return `${v.state}/${v.reason}`; },
		/** The seconds of the watcher's alerts to main and the commands they name. */
		told: () => store["listWorkUpdates"](workId).filter(m.watch.isWatchAlert).map((update) => [Math.floor((Date.parse(update.receivedAt) - T0) / SECOND), update.commandSeq]),
		async start() {
			await router.onStatus("ready");
			watcher.beginObserving();
			watcher.resume();
			store.createConversation("main", "main");
			t.refuse(first);
			const { work, command } = store.createWork({ ownerConv: "main", title: "w", goal: "g", cwd: dir, sessionPath: path,
				requestKey: "start", sourceSessionPath: join(dir, "main.jsonl"), payload: { instructions: "go" } });
			workId = work.id;
			ids.push(command.id);
			await t.dispatch();
			await t.send();
			deepStrictEqual([t.opens(), t.deliveries(), store.getWorkCommand(command.id)?.error], [2, ["pending", "pending"], first.code], "rig: both tries were refused");
		},
		close() {
			watcher.stop();
			router.stop();
			time.restore();
			store.close();
			rmSync(dir, { recursive: true, force: true });
		},
	};
	return { t, errors };
}
type Rig = ReturnType<typeof rig>["t"];

const guard = (name: string, refusal: Refusal, body: (t: Rig) => Promise<void>): Guard<Modules> => ({ name, run: async (m) => {
	const { t, errors } = rig(m, refusal);
	try {
		await t.start();
		await body(t);
		deepStrictEqual(errors, []);
	} finally { t.close(); }
} });

const PASSING: readonly Refusal[] = [MEMORY, { code: "session_closing" }, { code: "busy", data: { retry_after_ms: 5_000 } }];
const named = ({ code, data }: Refusal) => `${code}${data ? " with retry_after_ms" : ""}`;

export const GUARDS: readonly Guard<Modules>[] = [
	...PASSING.map((refusal) => guard(`${named(refusal)}: the session opens again, so both commands go once and in order without anything else happening`, refusal, async (t) => {
		t.refuse(null);
		await t.until(1_800);
		deepStrictEqual({ tries: t.tries(), deliveries: t.deliveries(), prompts: t.prompts }, { tries: [0, 30], deliveries: ["accepted", "accepted"], prompts: t.ids });
	})),
	guard("the delay doubles from 30 seconds to 10 minutes while the engine goes on refusing", MEMORY, async (t) => {
		await t.until(2_200);
		deepStrictEqual(t.tries(), [0, 30, 90, 210, 450, 930, 1_530, 2_130]);
	}),
	guard("a new command that is refused while a try waits does not start the delay again", MEMORY, async (t) => {
		await t.until(100);
		await t.send();
		await t.until(1_000);
		deepStrictEqual(t.tries(), [0, 30, 90, 100, 210, 450, 930]);
	}),
	guard("a time the engine asked for is kept: no try comes earlier, not the first one and not a later one", { code: "busy", data: { retry_after_ms: 1_200_000 } }, async (t) => {
		await t.until(3_000);
		deepStrictEqual(t.tries(), [0, 1_200, 2_400]);
	}),
	guard("a time the engine asked for that is longer than 30 seconds is the first delay, and it doubles", { code: "busy", data: { retry_after_ms: 120_000 } }, async (t) => {
		await t.until(1_000);
		deepStrictEqual(t.tries(), [0, 120, 360, 840]);
	}),
	guard("an ended work is not tried again; reopened by a new command that is refused too, it is", MEMORY, async (t) => {
		await t.until(10);
		deepStrictEqual(t.store.closeByReconcile(t.workId, 2, "failed", "reconcile_session_closed", {})?.status, "failed", "rig: the work ended with its commands unsent");
		await t.until(40);
		deepStrictEqual(t.tries(), [0]);
		await t.send();
		await t.until(100);
		deepStrictEqual(t.tries(), [0, 40, 70]);
	}),
	guard("commands that went out by another try are not sent again", MEMORY, async (t) => {
		await t.until(35);
		t.refuse(null);
		await t.dispatch();
		await t.until(1_800);
		deepStrictEqual({ tries: t.tries(), prompts: t.prompts, deliveries: t.deliveries() }, { tries: [0, 30, 35], prompts: t.ids, deliveries: ["accepted", "accepted"] });
	}),
	guard("after a good read ended the wait, a new refusal is tried again after 30 seconds", MEMORY, async (t) => {
		await t.until(10);
		t.refuse(null);
		await t.dispatch();
		await t.router.reconcile(t.workId);
		await t.leave();
		t.refuse(MEMORY);
		await t.until(20);
		await t.send();
		await t.until(60);
		deepStrictEqual(t.tries(), [0, 10, 20, 50]);
	}),
	guard("after a late refusal for good ended the wait, a new refusal that can pass is tried again after 30 seconds", MEMORY, async (t) => {
		t.hold();
		// The try at 30 gets no answer, so another one waits for 120 when the answer comes.
		await t.until(70);
		t.refuse(FOR_GOOD);
		await t.release(FOR_GOOD);
		await t.until(130);
		deepStrictEqual(t.tries(), [0, 30, 70]);
		t.refuse(MEMORY);
		await t.send();
		await t.until(170);
		deepStrictEqual(t.tries(), [0, 30, 70, 130, 160]);
	}),
	guard("a try that opens the session but whose read is refused for now sends the commands once, and the next good read ends the refusal", MEMORY, async (t) => {
		t.refuse(null);
		t.refuseState({ code: "session_closing" });
		await t.until(80);
		deepStrictEqual([t.tries(), t.prompts, t.router.reconcileItems()], [[0, 30], t.ids, []]);
		t.refuseState(null);
		await t.until(1_000);
		// Judged by what was read, not by the old refusal: the work stopped without a report.
		deepStrictEqual([t.tries(), t.prompts, t.router.reconcileItems().map((item) => item.reason)], [[0, 30], t.ids, ["reconcile_confirm_no_report"]]);
	}),
	guard("the card and main over the whole story: stopped while the tries fail, one notice after ten minutes, normal when a try succeeds", MEMORY, async (t) => {
		await t.until(599);
		deepStrictEqual([t.card(), t.told(), t.tries()], ["unresponsive/command_admission_failed", [], [0, 30, 90, 210, 450]]);
		await t.until(929);
		deepStrictEqual([t.card(), t.told()], ["unresponsive/command_admission_failed", [[600, 1]]]);
		t.refuse(null);
		await t.until(1_000);
		deepStrictEqual([t.card(), t.told(), t.deliveries(), t.prompts], ["unknown/stopped", [[600, 1]], ["accepted", "accepted"], t.ids]);
	}),
];

/** These hold before the fix too. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	...PASSING.map((refusal) => guard(`${named(refusal)}: the next dispatch opens the session and sends both`, refusal, async (t) => {
		t.refuse(null);
		await t.dispatch();
		deepStrictEqual({ opens: t.opens(), deliveries: t.deliveries(), prompts: t.prompts }, { opens: 3, deliveries: ["accepted", "accepted"], prompts: t.ids });
	})),
	guard("a refusal for good is not tried again by time", FOR_GOOD, async (t) => {
		await t.until(3_600);
		deepStrictEqual({ opens: t.opens(), deliveries: t.deliveries() }, { opens: 2, deliveries: ["pending", "pending"] });
	}),
	guard("a disconnect ends the tries, and a refusal that arrives after it starts none", MEMORY, async (t) => {
		await t.until(10);
		t.hold();
		await t.send();
		await t.disconnect();
		await t.release(MEMORY);
		await t.until(3_600);
		deepStrictEqual(t.tries(), [0, 10]);
	}),
	guard("a stopped router tries nothing", MEMORY, async (t) => {
		await t.until(10);
		t.router.stop();
		await t.until(3_600);
		deepStrictEqual(t.tries(), [0]);
	}),
];

const ROUTER = "src/work.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: ROUTER, anchor: "if (this.refused.get(workId)?.retryable && !this.rechecks.has(workId))", lines: 1 },
	{ file: ROUTER, anchor: "private refusedRead(workId: string" },
	{ file: ROUTER, anchor: "private recheck(workId: string" },
	{ file: ROUTER, anchor: "private endRecheck(workId: string" },
	{ file: ROUTER, anchor: "// Bug 655: the work is read now", lines: 3 },
	{ file: ROUTER, anchor: "this.refused.set(workId, {", lines: 1 },
];
