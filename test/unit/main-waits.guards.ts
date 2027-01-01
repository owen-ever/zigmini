import { setSystemTime } from "bun:test";
import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoEvent } from "../../src/omo/client.ts";
import { load as loadLine, type Modules as LineModules, type Rig, turns, withRig as withHub } from "../fixtures/message-line.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Work 0f5a41be guards: main's goal rests while the gateway will wake main for its works, and while the operator's switch is off.
export interface Modules {
	readonly client: typeof import("../../src/omo/client.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
	readonly waits: typeof import("../../src/main-waits.ts");
	readonly watch: typeof import("../../src/work-watch.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly voice: typeof import("../../src/voice-setting.ts");
	readonly work: typeof import("../../src/work.ts");
	readonly bridge: typeof import("../../host/omo-bridge/main-waits.ts");
	readonly control: typeof import("../../host/omo-bridge/task-control.ts");
	readonly continuity: typeof import("../../host/omo-bridge/continuity-control.ts");
	readonly line: LineModules;
}

const BRIDGE = "host/omo-bridge/main-waits.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/main-waits.ts", anchor: "export function mainWait(" },
	{ file: "src/work-watch.ts", anchor: "const wait = mainWait({ verdict", lines: 3 },
	{ file: "src/work-watch.ts", anchor: "if (this.ready) for (const [convId, works] of waits)", lines: 1 },
	{ file: "src/work-watch.ts", anchor: "private cardOpen(" },
	{ file: "src/hub.ts", anchor: "this.mainWaits.clear();", lines: 1 },
	{ file: "src/hub.ts", anchor: "setMainWaits(convId: string, works: number): void {" },
	{ file: "src/hub.ts", anchor: "resendMainWaits(convId?: string): void {" },
	{ file: "src/hub.ts", anchor: "private async sendMainWaits(" },
	{ file: "src/hub.ts", anchor: "async mainWaitsHeard(" },
	{ file: "src/work.ts", anchor: "const HANDS_OVER:", lines: 1 },
	{ file: "src/work.ts", anchor: "if (HANDS_OVER.has(request.operation))", lines: 1 },
	{ file: "src/hub.ts", anchor: "this.resendMainWaits(conv.id);", lines: 1 },
	{ file: "src/hub.ts", anchor: "else if (event.name === MAIN_WAITS_WANTED)", lines: 1 },
	{ file: BRIDGE, anchor: "const off = () =>", lines: 3 },
	{ file: BRIDGE, anchor: "const setSource = (live: boolean)" },
	{ file: BRIDGE, anchor: "const watchRun = () =>" },
	{ file: BRIDGE, anchor: "const setHold = () =>" },
	{ file: BRIDGE, anchor: 'pi.events.on("goal_continuation_timer_state"' },
	{ file: BRIDGE, anchor: 'pi.on("session_start"' },
	{ file: BRIDGE, anchor: 'pi.on("message_start"' },
	{ file: BRIDGE, anchor: 'pi.on("tool_result"' },
	{ file: BRIDGE, anchor: 'pi.on("agent_settled"' },
	{ file: BRIDGE, anchor: "pi.rpc.handle(MAIN_WAITS_RPC" },
	{ file: "host/omo-bridge/task-control.ts", anchor: "if (isMain || isWork) mainWaits(pi);", lines: 1 },
	{ file: "src/decisions.ts", anchor: "onChangedIn(listener:" },
	{ file: "src/decisions.ts", anchor: "waitingQuestions(scope: string): number {" },
	{ file: "src/decisions.ts", anchor: "this.changedIn?.(decision.scope);", lines: 1 },
	{ file: "src/hub.ts", anchor: "decisions.onChangedIn(", lines: 1 },
	{ file: "src/hub.ts", anchor: "private setWorkWaits(scope: string): void {" },
	{ file: "src/hub.ts", anchor: "private retryMainWaits(" },
	{ file: "src/hub.ts", anchor: "if (event.name === MAIN_WAITS_WANTED) {", lines: 4 },
	{ file: "src/hub.ts", anchor: "// Bug 1024: a session attached again may have heard another number, or none.", lines: 5 },
	{ file: "src/hub.ts", anchor: "// Bug 1024: a session that leaves hears no more", lines: 2 },
	{ file: "src/work.ts", anchor: 'event.name === "zgw.git_guard_cleared" || event.name === MAIN_WAITS_WANTED', lines: 1 },
];

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

// ---- The bridge part, against the engine's order of events ----

type Task = readonly [content: string, status: "pending" | "in_progress" | "completed"];
type Kind = "monitor" | "userGrace" | "providerRetry";
const DELAY: Readonly<Record<Kind, number>> = { monitor: 270 * SECOND, userGrace: 10 * SECOND, providerRetry: 30 * SECOND };
const STARTS = {
	owner: { role: "user" },
	report: { role: "custom", customType: "zgw.work_update" },
	goal: { role: "custom", customType: "goal-continuation" },
} as const;

/**
 * The goal of the engine (senpi builtin/goal/monitor-continuation.ts), cut down to what decides when it wakes main: #schedule,
 * holdDirectInput, resolveDirectInput, #setWakeSourceCount, #armDrainFire, #continueIfEligible, afterAgentEnd and afterAgentSettled. Its
 * handlers run before those of the bridge.
 */
function engine(m: Modules, sessionKind = "interactive") {
	const listeners = new Map<string, ((data: unknown) => void)[]>();
	const handlers = new Map<string, ((event: unknown, ctx: unknown) => unknown)[]>();
	const rpc = new Map<string, (data: unknown) => unknown>();
	const entries: unknown[] = [];
	const sources = new Map<string, number>();
	const holds = new Set<string>();
	const wakes: string[] = [];
	const asked: string[] = [];
	let now = 0;
	let running = false;
	let scheduled: Kind | undefined;
	let timer: { kind: Kind; at: number; drain: boolean; due?: boolean } | undefined;
	let kept: { kind: Kind; remaining: number; from: number; drain: boolean } | undefined;
	let alarms: { at: number; run: () => void }[] = [];

	const emit = (name: string, data: unknown) => { for (const listener of listeners.get(name) ?? []) listener(data); };
	const on = (name: string, listener: (data: unknown) => void) => { listeners.set(name, [...listeners.get(name) ?? [], listener]); return () => {}; };
	const fire = async (name: string, event: unknown = {}) => { for (const handler of handlers.get(name) ?? []) await handler(event, ctx); };
	const ctx = { isIdle: () => !running, sessionManager: { getBranch: async () => entries } };
	const live = () => [...sources.values()].reduce((sum, count) => sum + count, 0);
	const arm = (kind: Kind, ms: number, drain: boolean) => { timer = { kind, at: now + ms, drain }; };
	const cancel = () => {
		const kind = scheduled;
		scheduled = timer = kept = undefined;
		if (kind) emit("goal_continuation_timer_state", { armed: false, kind });
	};
	const schedule = (kind: Kind) => {
		if (scheduled) return;
		scheduled = kind;
		emit("goal_continuation_timer_state", { armed: true, kind, dueAtMs: now + DELAY[kind] });
		if (holds.size > 0) kept = { kind, remaining: DELAY[kind], from: now, drain: false };
		else arm(kind, DELAY[kind], false);
	};
	const goOn = () => {
		if (!timer) return;
		if (running || holds.size > 0) { timer.due = true; return; }
		const { kind, drain } = timer;
		timer = scheduled = undefined;
		emit("goal_continuation_timer_state", { armed: false, kind });
		if (kind === "monitor" && live() === 0 && !drain) return;
		if (kind === "userGrace" && live() > 0) return schedule("monitor");
		wakes.push(drain ? "drained" : kind);
	};
	on("wake_source_state", (data) => {
		const { source, activeCount } = data as { source: string; activeCount: number };
		const before = live();
		sources.set(source, activeCount);
		if (before === 0 || live() > 0 || scheduled !== "monitor") return;
		if (holds.size > 0) kept = { kind: "monitor", remaining: SECOND, from: now, drain: true };
		else arm("monitor", SECOND, true);
	});
	on("continuation_hold_state", (data) => {
		const { source, active } = data as { source: string; active: boolean };
		if (active) {
			holds.add(source);
			if (!timer) return;
			kept = { kind: timer.kind, remaining: Math.max(0, timer.at - now), from: now, drain: false };
			timer = undefined;
		} else if (holds.delete(source) && holds.size === 0 && kept) {
			arm(kept.kind, Math.max(0, kept.remaining - (now - kept.from)), kept.drain);
			kept = undefined;
		}
	});
	m.bridge.default({
		sessionKind,
		rpc: { handle: (name, handler) => { rpc.set(name, handler); }, emit: (name: string) => { asked.push(name); } }, events: { on, emit },
		on: (name: string, handler: never) => { handlers.set(name, [...handlers.get(name) ?? [], handler]); },
	}, { now: () => now, after(ms, run) {
		const alarm = { at: now + ms, run };
		alarms.push(alarm);
		return () => { alarms = alarms.filter((one) => one !== alarm); };
	} });

	const settle = () => fire("agent_settled");
	return {
		wakes, asked, sources, holds, settle,
		background: (source: string, activeCount: number) => emit("wake_source_state", { source, activeCount }),
		/** The gateway's message. */
		works: (works: unknown) => rpc.get("zgw.main_waits")!({ works }),
		/** Main's todo tool ran; anything that is not a list of tasks is stored as it is. */
		async todo(tasks: readonly Task[] | string, isError = false) {
			const details = typeof tasks === "string" ? tasks : { phases: [{ name: "p", tasks: tasks.map(([content, status]) => ({ content, status })) }] };
			if (!isError) entries.push({ id: `${entries.length}`, type: "message", message: { role: "toolResult", toolName: "todo", details } });
			await fire("tool_result", { toolName: "todo", isError, details });
		},
		async run(by: keyof typeof STARTS, during: () => unknown = () => {}, refused = false) {
			running = true;
			if (by === "owner") cancel();
			await fire("agent_start");
			await fire("message_start", { message: STARTS[by] });
			await fire("message_start", { message: { role: "assistant" } });
			await during();
			if (refused || scheduled !== "monitor") cancel();
			if (!refused) {
				if (by === "owner") schedule(live() > 0 ? "monitor" : "userGrace");
				else if (live() > 0) schedule("monitor");
				else { cancel(); wakes.push("at once"); }
			}
			running = false;
			if (timer?.due) goOn();
			if (refused) schedule("providerRetry");
			await settle();
		},
		/** Another input is read by the run that goes on. */
		join: (by: keyof typeof STARTS) => fire("message_start", { message: STARTS[by] }),
		/** Another session starts in the same process: the goal clears its timer, holds and sources first. */
		async restart() {
			cancel();
			sources.clear();
			holds.clear();
			running = false;
			await fire("session_start");
		},
		/** Time passes; everything due runs in its order. */
		pass(ms: number) {
			const end = now + ms;
			for (;;) {
				const alarm = [...alarms].sort((a, b) => a.at - b.at)[0];
				const at = Math.min(alarm?.at ?? Infinity, timer && !timer.due ? timer.at : Infinity);
				if (at > end) break;
				now = Math.max(now, at);
				if (alarm?.at === at) {
					alarms = alarms.filter((one) => one !== alarm);
					alarm.run();
				} else goOn();
			}
			now = end;
			return wakes.splice(0);
		},
	};
}

/** Runs with the operator's switch in a temporary file. */
async function withMain(m: Modules, run: (main: ReturnType<typeof engine>, allow: (on: boolean) => void) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-main-waits-"));
	const file = join(dir, "main-goal");
	const saved = process.env.ZGW_MAIN_GOAL_FILE;
	process.env.ZGW_MAIN_GOAL_FILE = file;
	try {
		await run(engine(m), (on) => m.voice.writeVoiceSetting(file, on));
	} finally {
		if (saved === undefined) delete process.env.ZGW_MAIN_GOAL_FILE; else process.env.ZGW_MAIN_GOAL_FILE = saved;
		rmSync(dir, { recursive: true, force: true });
	}
}

const OPEN: readonly Task[] = [["a", "in_progress"], ["b", "pending"]];
const CLOSED: readonly Task[] = [["a", "completed"], ["b", "completed"]];

const BRIDGE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "without works, the goal goes on as before: ten seconds after an owner's turn, at once after a report", run: (m) => withMain(m, async (main) => {
		await main.run("owner");
		deepStrictEqual(main.pass(HOUR), ["userGrace"]);
		await main.run("report");
		deepStrictEqual([main.pass(HOUR), main.sources.size, main.holds.size], [["at once"], 0, 0]);
		await main.run("goal");
		deepStrictEqual([main.pass(HOUR), main.sources.size, main.holds.size], [["at once"], 0, 0]);
	}) },
	{ name: "while works run, neither an owner's turn nor a report turn is followed by a goal turn, and between turns no source is live", run: (m) => withMain(m, async (main) => {
		main.works(2);
		for (const by of ["owner", "report"] as const) {
			let during: number | undefined;
			await main.run(by, () => { during = main.sources.get("zigmini-works"); });
			deepStrictEqual([during, main.pass(HOUR), main.sources.get("zigmini-works"), main.holds.size], [1, [], 0, 1], by);
		}
	}) },
	{ name: "open tasks are main's own work: the goal goes on, also after a goal turn that changed the list", run: (m) => withMain(m, async (main) => {
		main.works(1);
		await main.run("owner", () => main.todo(OPEN));
		deepStrictEqual(main.pass(HOUR), ["drained"]);
		await main.run("goal", () => main.todo([["a", "completed"], ["b", "pending"]]));
		deepStrictEqual(main.pass(HOUR), ["drained"]);
		await main.run("report");
		deepStrictEqual(main.pass(HOUR), ["at once"]);
	}) },
	{ name: "a goal turn that left the open tasks as they were proves that main can only wait; a report gives it a new chance", run: (m) => withMain(m, async (main) => {
		main.works(1);
		await main.run("owner", () => main.todo(OPEN));
		deepStrictEqual(main.pass(HOUR), ["drained"]);
		await main.run("goal");
		deepStrictEqual(main.pass(HOUR), []);
		await main.run("report");
		deepStrictEqual(main.pass(HOUR), ["at once"]);
		// A goal turn that a report joined proves nothing about the list without that report.
		for (const by of ["report", "owner"] as const) {
			await main.run("goal", () => main.join(by));
			deepStrictEqual(main.pass(HOUR), ["drained"], by);
		}
	}) },
	{ name: "a turn that closes the last task ends in rest, a failed todo call changes nothing, and a list that cannot be read counts as open", run: (m) => withMain(m, async (main) => {
		main.works(1);
		await main.run("owner", () => main.todo(OPEN));
		main.pass(HOUR);
		await main.run("report", () => main.todo(CLOSED));
		deepStrictEqual(main.pass(HOUR), []);
		await main.run("report", () => main.todo("unreadable", true));
		deepStrictEqual(main.pass(HOUR), []);
		await main.run("report", () => main.todo("unreadable"));
		deepStrictEqual(main.pass(HOUR), ["drained"]);
	}) },
	{ name: "a retry after a provider limit is never held, also when main rested before", run: (m) => withMain(m, async (main) => {
		main.works(1);
		await main.run("owner");
		strictEqual(main.holds.size, 1);
		await main.run("report", undefined, true);
		deepStrictEqual([main.holds.size, main.pass(30 * SECOND)], [0, ["providerRetry"]]);
		await main.run("goal");
		deepStrictEqual(main.pass(HOUR), []);
	}) },
	{ name: "the switch turned off while a timer is armed stops it, with the gateway's message or without it, and on again lets the goal go on", run: (m) => withMain(m, async (main, allow) => {
		await main.run("owner");
		allow(false);
		main.works(0);
		strictEqual(main.holds.size, 1, "at once");
		deepStrictEqual(main.pass(HOUR), []);
		allow(true);
		main.works(0);
		deepStrictEqual(main.pass(0), ["userGrace"]);

		await main.run("owner");
		allow(false);
		deepStrictEqual(main.pass(HOUR), [], "the switch is read again before the timer is due");
		await main.run("report", () => main.todo(OPEN));
		deepStrictEqual(main.pass(HOUR), [], "off rests with open tasks too");

		await main.run("owner");
		strictEqual(main.holds.size, 1);
		allow(true);
		deepStrictEqual(main.pass(HOUR), ["drained"], "the switch is read again while main rests, too");
	}) },
	{ name: "works that fall to 0 let the goal go on, while main is idle and while it runs", run: (m) => withMain(m, async (main) => {
		main.works(1);
		await main.run("owner");
		deepStrictEqual(main.pass(5 * MINUTE), []);
		main.works(0);
		deepStrictEqual([main.pass(0), main.holds.size], [["drained"], 0]);
		main.works(1);
		await main.run("report", () => main.works(0));
		deepStrictEqual(main.pass(SECOND), ["drained"]);
	}) },
	{ name: "a work that starts in the middle of a turn, or after it, counts too", run: (m) => withMain(m, async (main) => {
		await main.run("report", () => main.works(1));
		deepStrictEqual(main.pass(HOUR), []);
		main.works(0);
		main.pass(HOUR);
		await main.run("owner");
		main.works(1);
		deepStrictEqual(main.pass(HOUR), []);
	}) },
	{ name: "a session start in the same process keeps the number of works and sets source and hold again", run: (m) => withMain(m, async (main) => {
		main.works(1);
		await main.run("owner");
		await main.restart();
		deepStrictEqual([main.holds.size, main.pass(HOUR)], [0, []]);
		main.works(2);
		strictEqual(main.sources.get("zigmini-works") ?? 0, 0, "no run goes on, so nothing is live");
		await main.run("report", () => main.restart());
		await main.run("report");
		deepStrictEqual([main.pass(HOUR).filter((wake) => wake !== "at once"), main.holds.size], [[], 1]);
	}) },
	{ name: "each session start asks the gateway once for the number, so a part that a reload started at 0 rests again", run: (m) => withMain(m, async (main) => {
		deepStrictEqual(main.asked, []);
		await main.restart();
		deepStrictEqual(main.asked, ["zgw.main_waits_wanted"]);
		main.works(1);
		await main.run("report");
		deepStrictEqual([main.pass(HOUR), main.asked.length], [[], 1]);
	}) },
	{ name: "a forced new session of main never lists the gateway's own source as something that ends or is waited for", run: async (m) => {
		const rpc = new Map<string, () => unknown>();
		let wake: (data: unknown) => void = () => {};
		let start: (event: unknown, ctx: unknown) => void = () => {};
		m.continuity.default({ sessionKind: "interactive", sessionContext: { zgw_role: "main", zgw_conv: "main" },
			rpc: { handle: (name: string, handler: () => unknown) => { rpc.set(name, handler); } },
			events: { on: (_name: string, handler: typeof wake) => { wake = handler; return () => {}; } },
			on: (_name: string, handler: typeof start) => { start = handler; } } as never);
		start({}, { isIdle: () => true, hasPendingMessages: () => false, isCompacting: () => false,
			sessionManager: { getSessionId: () => "native", getSessionFile: () => "/sessions/main.jsonl", getEntries: () => [], getBranch: () => [] } });
		wake({ source: "senpi-task", activeCount: 0 });
		wake({ source: m.waits.WORKS_SOURCE, activeCount: 1 });
		wake({ source: "another", activeCount: 1 });
		const { waiting, carry } = await rpc.get("zgw.continuity_readiness_takeover")!() as { waiting: string[]; carry: { cut: { other: { id: string }[] } } };
		deepStrictEqual([waiting, carry.cut.other.map(({ id }) => id)], [["native_wake:another"], ["another"]]);
	} },
	{ name: "an end of the run before that comes late does not end the source of the run that goes on", run: (m) => withMain(m, async (main) => {
		main.works(1);
		await main.run("report", () => main.settle());
		deepStrictEqual(main.pass(HOUR), []);
	}) },
	{ name: "a message without a number of works is refused", run: (m) => withMain(m, async (main) => {
		for (const works of [undefined, "1", -1, 0.5]) throws(() => main.works(works), /invalid_main_waits/);
		deepStrictEqual(main.works(3), { works: 3 });
	}) },
	{ name: "a required question holds the work goal even with changing todos, but not a result turn or another instruction", run: (m) => withMain(m, async (_, allow) => {
		const work = engine(m, "worker");
		work.works(1);
		await work.run("owner", () => work.todo(OPEN));
		deepStrictEqual(work.pass(HOUR), []);
		for (const source of ["terminal-background-sessions", "terminal-monitors", "senpi-task"]) {
			work.background(source, 1);
			await work.run("report", () => work.background(source, 0));
			deepStrictEqual([work.sources.get(source), work.pass(HOUR), work.holds.size], [0, [], 1], source);
		}
		await work.run("owner");
		deepStrictEqual(work.pass(HOUR), []);
		allow(false);
		work.works(0);
		deepStrictEqual(work.pass(HOUR), ["drained"], "the main switch never holds a work");
	}) },
	{ name: "a work reload asks again; neither a cleared timer nor a person's Stop is restarted by the answer", run: (m) => withMain(m, async () => {
		const work = engine(m, "worker");
		await work.restart();
		deepStrictEqual(work.asked, ["zgw.main_waits_wanted"]);
		work.works(1);
		await work.run("owner", () => work.todo(OPEN));
		strictEqual(work.holds.size, 1);
		await work.restart();
		work.works(0);
		deepStrictEqual([work.holds.size, work.pass(HOUR)], [0, []]);
	}) },
	{ name: "only gateway main and work sessions have the part", run: (m) => {
		const has = (sessionKind: string, sessionContext: Record<string, string>) => {
			const names: string[] = [];
			m.control.default({ sessionKind, sessionContext, rpc: { handle: (name: string) => { names.push(name); }, emit() {} },
				events: { on: () => () => {}, emit() {} }, on() {}, registerTool() {}, appendEntry() {} } as never);
			return names.includes("zgw.main_waits");
		};
		deepStrictEqual([has("interactive", { zgw_role: "main", zgw_conv: "main" }), has("worker", { zgw_role: "work", zgw_work: "w", zgw_conv: "main" }),
			has("interactive", { zgw_role: "agent", zgw_conv: "a" }), has("worker", {}), has("worker", { zgw_role: "work" })], [true, true, false, false, false]);
	} },
];

// ---- Which works count ----

type Input = import("../../src/main-waits.ts").MainWaitInput;
const NOW = 1_000 * MINUTE;
const LATER = NOW + 5 * MINUTE;
const wait = (m: Modules, verdict: Partial<Input["verdict"]>, more: Partial<Input> = {}) => {
	const { counts, until } = m.waits.mainWait({ verdict: { state: "running", reason: "active", since: NOW, next: Infinity, ...verdict },
		card: false, booked: false, now: NOW, confirmMs: 10 * MINUTE, ...more });
	return [counts, until];
};
const YES = [true, Infinity];
const NO = [false, Infinity];

const TABLE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a running work counts until it is judged again", run: (m) => deepStrictEqual(wait(m, { next: LATER }), [true, LATER]) },
	{ name: "a work that waits for the operator counts while a card is open", run: (m) => {
		deepStrictEqual(wait(m, { state: "waiting_input", reason: "decision_pending" }, { card: true }), YES);
		deepStrictEqual(wait(m, { state: "broken", reason: "model_error" }, { card: true }), YES);
		deepStrictEqual(wait(m, { state: "broken", reason: "model_error" }), NO);
	} },
	{ name: "a card does not make another state count", run: (m) => deepStrictEqual(wait(m, { state: "unknown", reason: "cancel_unconfirmed" }, { card: true }), NO) },
	{ name: "anything that is judged again by time counts, unless main was told", run: (m) => {
		for (const [state, reason] of [["waiting", "heavy_running"], ["unknown", "status_requested"], ["unresponsive", "no_activity"]] as const) {
			deepStrictEqual(wait(m, { state, reason, next: LATER }), [true, LATER], reason);
			deepStrictEqual(wait(m, { state, reason, next: LATER, action: "wake_main" }), NO, `${reason}, told`);
		}
	} },
	{ name: "a check that main booked counts for every work that has not ended", run: (m) => {
		for (const verdict of [{ state: "waiting", waitingFor: "instruction" }, { state: "broken" }, { state: "waiting", next: LATER, action: "wake_main" }] as const) {
			deepStrictEqual(wait(m, verdict, { booked: true }), YES);
		}
		for (const state of ["completed", "failed", "cancelled"] as const) deepStrictEqual(wait(m, { state, reason: "reported" }, { booked: true, card: true }), NO, state);
	} },
	{ name: "a work that waits for the next instruction does not count, also while its runtime is unknown", run: (m) => {
		deepStrictEqual(wait(m, { state: "waiting", waitingFor: "instruction", reason: "reported_completed" }), NO);
		deepStrictEqual(wait(m, { state: "waiting", waitingFor: "instruction", reason: "runtime_unknown" }), NO);
	} },
	{ name: "a state with no time and nobody to answer counts for the time a command has to be confirmed, and no longer", run: (m) => {
		const until = NOW + 10 * MINUTE;
		for (const verdict of [{ state: "running", reason: "runtime_unknown" }, { state: "unknown", reason: "runtime_unknown" },
			{ state: "running", reason: "command_sending" }, { state: "waiting_input", reason: "decision_pending" }] as const) {
			deepStrictEqual(wait(m, verdict, { now: until - 1 }), [true, until], verdict.reason);
			deepStrictEqual(wait(m, verdict, { now: until }), NO, verdict.reason);
		}
		for (const [state, reason] of [["waiting", "reported_waiting"], ["unknown", "children_unknown"]] as const) deepStrictEqual(wait(m, { state, reason }), NO, reason);
	} },
	{ name: "no input counts for ever without a card or a booked check", run: (m) => {
		for (const state of ["running", "waiting", "waiting_input", "unresponsive", "broken", "completed", "failed", "cancelled", "unknown"] as const)
			for (const waitingFor of [undefined, "children", "instruction"] as const) for (const reason of ["active", "runtime_unknown"]) for (const next of [LATER, Infinity])
				for (const action of [undefined, "request_status", "wake_main"] as const) {
					const [counts, until] = wait(m, { state, reason, next, ...(waitingFor ? { waitingFor } : {}), ...(action ? { action } : {}) });
					ok(!counts || until !== Infinity, `${state} ${waitingFor} ${reason} ${next} ${action}`);
				}
	} },
];

// ---- The watcher reports the number ----

const START = Date.parse("2026-12-28T00:00:00.000Z");

/** A real store and watcher on a clock the test moves. `log` holds what the watcher told, in order. */
async function withWatcher(m: Modules, run: (t: ReturnType<typeof watcherRig>) => void): Promise<void> {
	const t = watcherRig(m);
	try { run(t); } finally {
		setSystemTime();
		t.watcher.stop();
		t.store.close();
		rmSync(t.dir, { recursive: true, force: true });
	}
}

function watcherRig(m: Modules) {
	setSystemTime(new Date(START));
	const dir = mkdtempSync(join(tmpdir(), "zgw-main-waits-watch-"));
	const store = new m.store.Store(dir);
	for (const conv of ["main", "other"]) store.createConversation(conv, conv);
	const log: string[] = [];
	const booked = new Set<string>();
	const watcher = new m.watch.WorkWatcher(store, {
		requestStatus() { log.push("asked"); }, alerted() { log.push("alerted"); }, changed() {}, sessionActivityAt: () => null,
		mainWaits(conv, works) { log.push(`${conv} ${works}`); }, booked: (id) => booked.has(id),
	}, m.watch.DEFAULT_WATCH, () => Date.now());
	const start = (ownerConv: string) => {
		const { work, command } = store.createWork({ ownerConv, title: "t", goal: "g", cwd: "/w", sessionPath: `/sessions/${ownerConv}-work.jsonl`,
			requestKey: `start-${ownerConv}`, sourceSessionPath: `/sessions/${ownerConv}.jsonl`, payload: { instructions: "go" } });
		store.setWorkCommandDelivery(command.id, "accepted");
		return { id: work.id, seq: command.seq };
	};
	const event = (id: string, type: string, fields: Record<string, unknown> = {}) => watcher.observe(id, { type, sessionId: "s", ...fields } as OmoEvent);
	/** What one evaluation tells, and the delay of the timer it arms (null: none). */
	const evaluate = (after = 0) => {
		setSystemTime(new Date(Date.now() + after));
		log.length = 0;
		const real = globalThis.setTimeout;
		let delay: number | null = null;
		globalThis.setTimeout = ((run: () => void, ms: number) => { delay = ms; return real(run, HOUR); }) as never;
		try { watcher.evaluate(); } finally { globalThis.setTimeout = real; }
		return { told: [...log], delay };
	};
	return { dir, store, watcher, booked, start, event, evaluate };
}

const WATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "bug 1024: a work that rests after an instruction without a report still counts as waiting for its card, without a time limit", run: (m) => withWatcher(m, (t) => {
		const { id, seq } = t.start("main");
		t.watcher.resume();
		t.event(id, "agent_start");
		const card = t.store.createDecision({ ownerConv: "main", scope: `work:${id}`, workId: id, sourceSessionPath: "/sessions/main-work.jsonl", sourceRequestId: "q",
			sourceCommandSeq: seq, method: "question", payload: {}, bindingState: "live" });
		t.store.setDecisionBinding(card.id, card.revision, { state: "closed", reason: "instruction_released" });
		t.event(id, "agent_settled");
		deepStrictEqual(t.evaluate(24 * HOUR), { told: ["main 1", "other 0"], delay: null });
	}) },
	{ name: "the watcher tells the number of each conversation, and 0 when the last work ended", run: (m) => withWatcher(m, (t) => {
		const work = t.start("main");
		t.watcher.beginObserving();
		t.event(work.id, "agent_start");
		deepStrictEqual(t.evaluate().told, [], "nothing before the works are reconciled");
		t.watcher.resume();
		deepStrictEqual(t.evaluate().told, ["main 1", "other 0"]);
		t.event(t.start("other").id, "agent_start");
		deepStrictEqual(t.evaluate().told, ["main 1", "other 1"]);
		t.store.recordWorkUpdate(work.id, { sourceKey: "done", kind: "completed", commandSeq: work.seq, summary: "done", details: {} });
		strictEqual(t.store.getWork(work.id)!.status, "completed");
		deepStrictEqual(t.evaluate().told, ["main 0", "other 1"]);
		t.watcher.pause();
		deepStrictEqual(t.evaluate().told, [], "nothing while the engine is away");
	}) },
	{ name: "a work whose runtime stays unread counts until main is told of it, and the timer of the watcher covers that time", run: (m) => withWatcher(m, (t) => {
		const told = m.watch.DEFAULT_WATCH.outsideSlotMs;
		t.start("main");
		t.watcher.resume();
		deepStrictEqual(t.evaluate(), { told: ["main 1", "other 0"], delay: told + 25 });
		deepStrictEqual(t.evaluate(told - 1), { told: ["main 1", "other 0"], delay: 26 });
		deepStrictEqual(t.evaluate(1), { told: ["alerted", "main 0", "other 0"], delay: MINUTE + 25 });
	}) },
	{ name: "a broken work counts while the operator has its card, told after the alert; without the card only a booked check counts", run: (m) => withWatcher(m, (t) => {
		const work = t.start("main");
		t.watcher.resume();
		t.event(work.id, "agent_start");
		t.event(work.id, "message_end", { message: { role: "assistant", stopReason: "error", errorMessage: "fixture" } });
		t.event(work.id, "agent_settled");
		deepStrictEqual(t.evaluate().told, ["alerted", "main 1", "other 0"]);
		const card = t.store.workBrokenCards("main", work.id)[0]!;
		t.store.transitionDecision(card.id, card.revision, { status: "closed", reason: "fixture" });
		deepStrictEqual(t.evaluate().told, ["main 0", "other 0"]);
		t.booked.add(work.id);
		deepStrictEqual(t.evaluate().told, ["main 1", "other 0"]);
	}) },
	{ name: "a question of the work counts for as long as its card is open", run: (m) => withWatcher(m, (t) => {
		const work = t.start("main");
		t.watcher.resume();
		t.event(work.id, "agent_start");
		t.store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id, sourceSessionPath: "/sessions/main-work.jsonl", sourceRequestId: "q",
			method: "select", payload: { title: "Which?", options: ["A"] }, bindingState: "live" });
		deepStrictEqual(t.evaluate(24 * HOUR), { told: ["main 1", "other 0"], delay: null });
	}) },
	{ name: "an answer that is on its way counts for the time a command has to be confirmed, and no longer", run: (m) => withWatcher(m, (t) => {
		const work = t.start("main"), sourceSessionPath = "/sessions/main-work.jsonl";
		t.watcher.resume();
		t.event(work.id, "agent_start");
		const card = t.store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id, sourceSessionPath, sourceRequestId: "q",
			method: "select", payload: { title: "Which?", options: ["A"] }, bindingState: "live" });
		t.store.recordWorkUpdate(work.id, { sourceKey: "ask", kind: "question", commandSeq: work.seq, summary: "asks", details: {} });
		t.store.submitDecision(card.id, { expectedRevision: t.store.getDecision(card.id)!.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "A" },
			liveBinding: { sourceSessionPath, sourceRequestId: "q" } });
		deepStrictEqual([t.store.getWork(work.id)!.status, t.store.awaitingWorkDecisions(work.id)], ["waiting_input", 0]);
		deepStrictEqual(t.evaluate().told, ["main 1", "other 0"]);
		deepStrictEqual(t.evaluate(m.watch.DEFAULT_WATCH.reportResponseMs).told, ["main 0", "other 0"]);
	}) },
	{ name: "bug 847: a broken work counts by the card about the breakdown, not by a question it does not wait for any more", run: (m) => withWatcher(m, (t) => {
		const work = t.start("main");
		t.watcher.resume();
		t.event(work.id, "agent_start");
		const { id } = t.store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id, sourceSessionPath: "/sessions/main-work.jsonl", sourceRequestId: "q",
			method: "select", payload: { title: "Which?", options: ["A"] }, bindingState: "live" });
		t.store.setDecisionBinding(id, t.store.getDecision(id)!.revision, { state: "expired", reason: "timeout" });
		t.event(work.id, "message_end", { message: { role: "assistant", stopReason: "error", errorMessage: "fixture" } });
		t.event(work.id, "agent_settled");
		deepStrictEqual(t.evaluate().told, ["alerted", "main 1", "other 0"]);
		const card = t.store.workBrokenCards("main", work.id)[0]!;
		t.store.transitionDecision(card.id, card.revision, { status: "closed", reason: "fixture" });
		deepStrictEqual(t.evaluate().told, ["main 0", "other 0"]);
		strictEqual(t.store.unresolvedWorkDecisions(work.id), 1, "the question is still open");
	}) },
];

// ---- The hub hands the number to the open session ----

/** What main's session got, in order: `report` when a work update was handed over, else the number of works. */
function wire(t: Rig) {
	const got: (number | string)[] = [];
	const state = { refuse: null as string | Error | null, handover: Promise.resolve() as Promise<void>, answer: Promise.resolve() as Promise<void> };
	t.engine.extension = async (name, data) => {
		if (name !== "zgw.main_waits") return {};
		if (state.refuse !== null) throw typeof state.refuse === "string" ? new Error(state.refuse) : state.refuse;
		// Bug 990: a hub that sends a number it has already sent would fill this list without end.
		ok(got.length < 100, "the hub sent numbers without end");
		got.push((data as { works: number }).works);
		await state.answer;
		return {};
	};
	const command = t.engine.command;
	t.engine.command = async (type, params, onQueued) => {
		if (type === "send_custom_message") {
			await state.handover;
			got.push("report");
		}
		return command(type, params, onQueued);
	};
	const open = async () => {
		await t.hub["ensureSession"](t.store.getConversation("main")!);
		await turns();
	};
	const works = async (count: number, conv = "main") => {
		t.hub.setMainWaits(conv, count);
		await turns();
	};
	return { got, state, open, works };
}

/** The timers of the hub's sends, fired by the test. */
async function withTimers(body: (timers: { delays: number[]; limits: (() => void)[]; fire(index?: number): Promise<void> }) => Promise<void>): Promise<void> {
	const real = globalThis.setTimeout;
	const delays: number[] = [];
	const runs: (() => void)[] = [];
	/** The time limits of the answers, apart from the retries. */
	const limits: (() => void)[] = [];
	globalThis.setTimeout = ((run: () => void, ms: number) => {
		if (ms === 30 * SECOND) {
			limits.push(run);
			return real(() => {}, 0);
		}
		delays.push(ms);
		runs.push(run);
		return { unref() {} };
	}) as never;
	try {
		await body({ delays, limits, async fire(index = runs.length - 1) { runs[index]!(); await turns(); } });
	} finally { globalThis.setTimeout = real; }
}

async function withQuestions(m: Modules, body: (q: ReturnType<typeof questions>) => Promise<void>) {
	await withHub(m.line, async t => {
		await t.ready();
		const q = questions(m, t);
		try { await body(q); } finally { q.service.stop(); }
	});
}

function questions(m: Modules, t: Rig) {
	const { store, hub } = t;
	const sessionPath = "/sessions/work.jsonl";
	const { work } = store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath,
		requestKey: "start", sourceSessionPath: MAIN, payload: { instructions: "go" } });
	const owner = { sessionId: "first", scope: `work:${work.id}`, conv: "main", sessionPath };
	const service = new m.decisions.DecisionService(store, {
		liveBinding: d => hub.decisionLiveBinding(d), sendLive: d => hub.sendDecisionLive(d),
		dispatchMain: async () => {}, dispatchWork: async () => {}, reconcile: async () => {},
	}, () => {});
	hub.attachDecisions(service);
	const w = wire(t);
	const ask = (id: string, required = true, waitForAnswer = true) => {
		const card = service.observe(owner, { actionId: `${owner.scope}::${id}`, sourceRequestId: id, method: "question", permission: false,
			required, deadlineAt: null, payload: { ...(waitForAnswer ? {} : { waitForAnswer }), questions: [
				{ id: "q", question: "Which?", options: [{ label: "One" }, { label: "Two" }] }] } });
		if (!card) throw new Error("question_missing");
		return card;
	};
	return { ...w, owner, ask, service, hub, store, ready: t.ready };
}

const HUB_GUARDS: readonly Guard<Modules>[] = [
	{ name: "two required questions count separately; optional, detached and expired cards do not hold a goal", run: m => withQuestions(m, async q => {
		q.hub.bindScopedUiOwner(q.owner);
		q.ask("optional", false);
		q.ask("async", true, false);
		const a = q.ask("a"), b = q.ask("b");
		await turns();
		const answers = { q: { selected: ["One"] } };
		q.store.submitDecision(a.id, { expectedRevision: a.revision, submissionId: crypto.randomUUID(), mode: "answer",
			response: { answers }, liveBinding: { sourceSessionPath: q.owner.sessionPath, sourceRequestId: a.sourceRequestId } });
		q.service.questionResolved(q.owner, { type: "question_resolved", id: a.sourceRequestId, outcome: "answered", answers, unanswered: [] });
		await turns();
		q.service.questionResolved(q.owner, { type: "question_resolved", id: b.sourceRequestId, outcome: "timed_out" });
		await turns();
		deepStrictEqual(q.got, [0, 2, 1, 0]);
	}) },
	{ name: "a replacement keeps the wait until dismissed; a native cancellation releases it", run: m => withQuestions(m, async q => {
		q.hub.bindScopedUiOwner(q.owner);
		await turns();
		const a = q.ask("a");
		await turns();
		q.service.questionResolved(q.owner, { type: "question_resolved", id: a.sourceRequestId, outcome: "cancelled" });
		await turns();
		const old = q.ask("old");
		await turns();
		q.store.transitionDecision(old.id, old.revision, { status: "closed", reason: "replaced" });
		const next = q.ask("replacement");
		await turns();
		q.service.dismiss(next.id, { expectedRevision: next.revision });
		await turns();
		deepStrictEqual(q.got, [0, 1, 0, 1, 0]);
	}) },
	{ name: "a released wait survives gateway reconnect, generation handover and extension reload", run: m => withQuestions(m, async q => {
		const card = q.ask("a");
		q.service.releaseWorkWait(card.id);
		q.hub.bindScopedUiOwner(q.owner);
		await turns();
		void q.hub.onOmoStatus("disconnected");
		await q.ready();
		q.hub.bindScopedUiOwner(q.owner);
		await turns();
		q.hub.releaseScopedUiOwner(q.owner, true);
		const second = { ...q.owner, sessionId: "second" };
		q.hub.bindScopedUiOwner(second);
		await turns();
		const reload = { type: "extension_event", name: "zgw.main_waits_wanted", sessionId: "second" };
		deepStrictEqual([reload, { ...reload, name: "zgw.git_guard_cleared" }, { ...reload, name: "zgw.other" }].map(m.work.workUiEvent), [true, true, false]);
		q.hub.handleScopedUiRequest(second, reload);
		await turns();
		deepStrictEqual(q.got, [1, 1, 1, 1]);
	}) },
	{ name: "bug 1024: a question the engine lost with its session holds the goal only once it is asked again", run: m => withQuestions(m, async q => {
		q.hub.bindScopedUiOwner(q.owner);
		q.ask("a");
		await turns();
		q.hub.releaseScopedUiOwner(q.owner);
		q.hub.bindScopedUiOwner({ ...q.owner, sessionId: "second" });
		await turns();
		q.ask("a");
		await turns();
		deepStrictEqual(q.got, [0, 1, 0, 1]);
	}) },
	{ name: "bug 1024: a permission card of a work and a question of main hold no goal of a work", run: m => withQuestions(m, async q => {
		q.hub.bindScopedUiOwner(q.owner);
		await q.open();
		ok(q.hub["uiOwners"].has("conv:main"), "main's session is attached too");
		q.service.observe(q.owner, { actionId: `${q.owner.scope}::p`, sourceRequestId: "p", method: "confirm", permission: true, required: true, deadlineAt: null, payload: { title: "Allow?" } });
		q.service.observe({ conv: "main", scope: "conv:main", sessionPath: MAIN }, { actionId: "conv:main::m", sourceRequestId: "m", method: "question", permission: false, required: true,
			deadlineAt: null, payload: { questions: [] } });
		await turns();
		deepStrictEqual(q.got, [0]);
	}) },
	{ name: "bug 1024: a last number that failed is sent again by itself, later each time and a minute apart at most, and by one timer", run: (m) => withQuestions(m, (q) => withTimers(async (timers) => {
		const card = q.ask("a");
		q.hub.bindScopedUiOwner(q.owner);
		await turns();
		q.state.refuse = "fixture refusal";
		q.service.questionResolved(q.owner, { type: "question_resolved", id: card.sourceRequestId, outcome: "timed_out" });
		await turns();
		q.hub.resendMainWaits(q.owner.scope);
		await turns();
		strictEqual(timers.delays.length, 1, "a send that failed beside the timer starts no second one");
		for (let i = 0; i < 7; i++) await timers.fire();
		deepStrictEqual(timers.delays.map((ms) => ms / SECOND), [1, 2, 4, 8, 16, 32, 60, 60]);
		q.state.refuse = null;
		await timers.fire();
		deepStrictEqual(q.got, [1, 0]);
		q.state.refuse = "fixture refusal";
		q.ask("b");
		await turns();
		strictEqual(timers.delays.at(-1), SECOND, "a send that worked starts the delays again");
		q.hub.bindScopedUiOwner({ ...q.owner });
		await turns();
		const armed = timers.delays.length;
		q.state.refuse = null;
		await timers.fire(armed - 2);
		deepStrictEqual(q.got, [1, 0], "the timer of an earlier attachment sends nothing");
		await timers.fire();
		deepStrictEqual(q.got, [1, 0, 1]);
	})) },
	{ name: "bug 1024: a number the session never answered counts as failed and is sent again", run: (m) => withQuestions(m, (q) => withTimers(async (timers) => {
		q.state.answer = new Promise<void>(() => {});
		q.hub.bindScopedUiOwner(q.owner);
		await turns();
		q.ask("a");
		await turns();
		deepStrictEqual([q.got, timers.delays], [[0], []], "one send at a time");
		q.state.answer = Promise.resolve();
		timers.limits[0]!();
		await turns();
		deepStrictEqual(timers.delays, [SECOND]);
		await timers.fire();
		deepStrictEqual(q.got, [0, 1]);
	})) },
	{ name: "bug 1024: a bridge without this part and a session that closed are neither tried again nor logged", run: (m) => withQuestions(m, (q) => withTimers(async (timers) => {
		const logged: string[] = [];
		const real = console.error;
		console.error = (...line: unknown[]) => { logged.push(line.join(" ")); };
		try {
			q.state.refuse = new m.client.OmoCommandError("extension_request", "unknown_extension_request");
			q.hub.bindScopedUiOwner(q.owner);
			await turns();
			deepStrictEqual([timers.delays, logged], [[], []]);
			q.state.refuse = null;
			const closing = Promise.withResolvers<void>();
			q.state.answer = closing.promise;
			q.hub.resendMainWaits(q.owner.scope);
			await turns();
			q.hub.releaseScopedUiOwner(q.owner);
			closing.reject(new Error("session_closed"));
			await turns();
			deepStrictEqual([timers.delays, logged, q.got], [[], [], [0]]);
			q.state.refuse = new m.client.OmoCommandError("extension_request", "session_busy");
			q.hub.bindScopedUiOwner(q.owner);
			await turns();
			deepStrictEqual([timers.delays.length, logged.length], [1, 1], "another refusal of the engine is tried again");
		} finally {
			console.error = real;
		}
	})) },
	{ name: "the hub sends the number when the session opened and when it changes, and once", run: (m) => withHub(m.line, async (t) => {
		const w = wire(t);
		await t.ready();
		await w.works(2);
		deepStrictEqual(w.got, []);
		await w.open();
		deepStrictEqual(w.got, [2]);
		await w.works(2);
		await w.works(1);
		deepStrictEqual(w.got, [2, 1]);
		t.hub.resendMainWaits();
		await turns();
		deepStrictEqual(w.got, [2, 1, 1], "the switch changed");
	}) },
	{ name: "a number that changes while the one before is on its way is sent after it", run: (m) => withHub(m.line, async (t) => {
		const w = wire(t);
		await t.ready();
		await w.open();
		const first = Promise.withResolvers<void>();
		w.state.answer = first.promise;
		await w.works(2);
		await w.works(1);
		deepStrictEqual(w.got, [2]);
		first.resolve();
		await turns();
		deepStrictEqual(w.got, [2, 1]);
	}) },
	{ name: "a session whose extensions were reloaded asks for the number and gets it again", run: (m) => withHub(m.line, async (t) => {
		const w = wire(t);
		await t.ready();
		await w.open();
		await w.works(1);
		await t.event("extension_event", { name: "zgw.other", data: {} });
		await turns();
		deepStrictEqual(w.got, [1]);
		await t.event("extension_event", { name: "zgw.main_waits_wanted", data: {} });
		await turns();
		deepStrictEqual(w.got, [1, 1]);
	}) },
	{ name: "after a reconnect the session gets the number that is judged then, also when it is the same", run: (m) => withHub(m.line, async (t) => {
		const w = wire(t);
		await t.ready();
		await w.open();
		await w.works(1);
		void t.hub.onOmoStatus("disconnected");
		await t.ready();
		await w.open();
		deepStrictEqual(w.got, [1], "the number from before the reconnect is not used");
		await w.works(1);
		deepStrictEqual(w.got, [1, 1]);
	}) },
	{ name: "a fall to 0 waits for the report that is on its way", run: (m) => withHub(m.line, async (t) => {
		const w = wire(t);
		await t.ready();
		await w.open();
		await w.works(1);
		const handed = Promise.withResolvers<void>();
		w.state.handover = handed.promise;
		const { work, command } = t.store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath: "/sessions/w.jsonl",
			requestKey: "start", sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "go" } });
		t.store.recordWorkUpdate(work.id, { sourceKey: "done", kind: "completed", commandSeq: command.seq, summary: "done", details: {} });
		void t.hub.notifyWorkUpdates("main");
		await w.works(0);
		deepStrictEqual(w.got, [1]);
		handed.resolve();
		await turns();
		deepStrictEqual(w.got, [1, "report", 0]);
	}) },
	{ name: "a number above 0 does not wait for a report", run: (m) => withHub(m.line, async (t) => {
		const w = wire(t);
		await t.ready();
		await w.open();
		t.hub["rt"]("main").waking = new Promise<void>(() => {});
		await w.works(2);
		deepStrictEqual(w.got, [2]);
	}) },
	{ name: "a failed send is logged once, tried again at the next evaluation, and breaks nothing", run: (m) => withHub(m.line, async (t) => {
		const w = wire(t);
		const logged: string[] = [];
		const real = console.error;
		console.error = (...line: unknown[]) => { logged.push(line.join(" ")); };
		try {
			await t.ready();
			w.state.refuse = "fixture refusal";
			await w.works(1);
			await w.open();
			await w.works(1);
			deepStrictEqual(logged, ["main waits send failed (main): fixture refusal"]);
			strictEqual(t.hub["rt"]("main").sessionId, t.engine.session, "the session opened");
			w.state.refuse = null;
			await w.works(1);
			await w.works(1);
			deepStrictEqual(w.got, [1]);
			w.state.refuse = "fixture refusal";
			await w.works(2);
			strictEqual(logged.length, 2, "a failure after a send that worked is a new one");
		} finally {
			console.error = real;
		}
	}) },
	{ name: "whoever hands a work something can wait until the session heard the number, for a set time at most", run: (m) => withHub(m.line, async (t) => {
		const w = wire(t);
		await t.ready();
		await w.open();
		await t.hub.mainWaitsHeard(60_000);
		const answer = Promise.withResolvers<void>();
		w.state.answer = answer.promise;
		t.hub.setMainWaits("main", 1);
		let heard = false;
		const waiting = t.hub.mainWaitsHeard(60_000).then(() => { heard = true; });
		await turns();
		deepStrictEqual([w.got, heard], [[1], false]);
		answer.resolve();
		await waiting;
		w.state.answer = new Promise(() => {});
		t.hub.setMainWaits("main", 2);
		await t.hub.mainWaitsHeard(1);
		deepStrictEqual(w.got, [1, 2]);
	}) },
	{ name: "a registered agent's session is sent nothing", run: (m) => withHub(m.line, async (t) => {
		const w = wire(t);
		await t.ready();
		t.store.createConversation("a", "A", "agent-a");
		t.hub["rt"]("a").sessionId = "agent-session";
		await w.works(0, "a");
		deepStrictEqual(w.got, []);
	}) },
];

// ---- The answer of a tool that hands a work something ----

const MAIN = "/sessions/main.jsonl";
const ROUTER_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a start, an instruction and a booked check are answered after main's session heard of them, and nothing else waits", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-hands-over-"));
		const store = new m.store.Store(dir);
		store.createConversation("main", "main");
		store.setThread("main", MAIN);
		const omo = { currentStatus: "ready", send() {}, async command(type: string, params: Record<string, unknown> = {}) {
			if (type === "list_sessions") return { sessions: [{ sessionId: "main", sessionPath: MAIN, status: "open" }] };
			if (type === "extension_request" && params.name === "zgw.work_identity") return { role: "main", conv: "main", sessionPath: MAIN };
			if (type === "get_state") return { thinkingLevel: "high" };
			// The work's session never opens here: only the answers to main are looked at.
			if (type === "open_session") return new Promise(() => {});
			return type === "get_entries" ? { entries: [], leafId: null } : {};
		} };
		const errors: string[] = [];
		let heard = 0, refuse = false, key = 0;
		const router = new m.work.WorkRouter(store, omo as never, { sessionDir: "/sessions", permissionPreset: "read-only", onPublished() {}, onError: (error) => { errors.push(String(error)); },
			checks: { apply: () => ({ booked: true }), watch: () => null } as never,
			async onHandedOver() {
				await turns();
				heard++;
				if (refuse) throw new Error("fixture refusal");
			} });
		const call = async (operation: string, payload: Record<string, unknown>) => {
			const response = await router.handleHttp(new Request("http://127.0.0.1/internal/work", { method: "POST", headers: { authorization: "Bearer t", "content-type": "application/json" },
				body: JSON.stringify({ operation, payload, sourceSessionPath: MAIN, requestKey: JSON.stringify([MAIN, `k${++key}`]) }) }), true, "t");
			return { status: response.status, heard, body: await response.json() as { work?: { id: string } } };
		};
		const start = { title: "t", goal: "g", cwd: "/w", instructions: "go" };
		try {
			await router.onStatus("ready");
			const first = await call("start", start);
			deepStrictEqual([first.status, first.heard], [200, 1]);
			const work_id = first.body.work!.id;
			deepStrictEqual((await call("list", {})).heard, 1, "a look hands nothing over");
			deepStrictEqual((await call("start", { ...start, title: "" })).heard, 1, "a refused start hands nothing over");
			deepStrictEqual((await call("send", { work_id, instructions: "more" })).heard, 2);
			deepStrictEqual((await call("check", { work_id, in_minutes: 5, reason: "r" })).heard, 3);
			refuse = true;
			const last = await call("start", start);
			deepStrictEqual([last.status, last.heard, errors.includes("Error: fixture refusal")], [200, 4, true], "the work is stored, so the call succeeds");
		} finally {
			router.stop();
			store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [...TABLE_GUARDS, ...WATCH_GUARDS, ...HUB_GUARDS, ...ROUTER_GUARDS, ...BRIDGE_GUARDS];

/** Imports the modules the guards test from a mutant tree (runMutant runs it in the child process). */
export const load = async (src: string, root: string): Promise<Modules> => ({
	client: await import(join(src, "omo/client.ts")),
	decisions: await import(join(src, "decisions.ts")),
	waits: await import(join(src, "main-waits.ts")),
	watch: await import(join(src, "work-watch.ts")),
	store: await import(join(src, "store.ts")),
	voice: await import(join(src, "voice-setting.ts")),
	work: await import(join(src, "work.ts")),
	bridge: await import(join(root, "host/omo-bridge/main-waits.ts")),
	control: await import(join(root, "host/omo-bridge/task-control.ts")),
	continuity: await import(join(root, "host/omo-bridge/continuity-control.ts")),
	line: await loadLine(src),
});
