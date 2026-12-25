import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { patchFile } from "../fixtures/engine-source.ts";
import { call, connected, fn, loadConnection, type Loose, make, type Modules, within } from "../fixtures/engine-source-connection.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 17: a wake the engine starts by itself for a registered agent (a goal continuation, a scheduled prompt, a /loop
// tick) is admitted against the session's state at that moment: the current grant of the tool that set it up, no user stop since the
// owner last spoke, no pending deadline stop. Before the gateway applied the policy the wake waits. update_goal "blocked" is refused while
// a channel can still wake the goal and before three goal turns of the same blocker. The guards run the patched extensions on real
// session managers, goal stores and schedule folders in temp folders, and one real session behind the RPC connection handler.
export type { Modules };
const NAME = "agent-isolation-t17";
const CORE = "packages/coding-agent/src/core";
const BUILTIN = "core/extensions/builtin";
const DISPATCH = `${BUILTIN}/permission-system/dispatch.ts`;
const GOAL = `${BUILTIN}/goal/index.ts`;
const HELPERS = `${BUILTIN}/goal/lifecycle-helpers.ts`;
const GOAL_STORE = `${BUILTIN}/goal/store.ts`;
const GOAL_REF = `${BUILTIN}/goal/store-ref.ts`;
const LOOP = `${BUILTIN}/loop/index.ts`;
const SCHEDULER = `${BUILTIN}/loop/scheduler.ts`;
const LIVE = `${BUILTIN}/schedule/live-delivery.ts`;
const SCHEDULE_STORE = `${BUILTIN}/schedule/store.ts`;
const SESSIONS = "core/session-manager.ts";
const ENTRIES = [DISPATCH, GOAL, HELPERS, GOAL_STORE, GOAL_REF, LOOP, SCHEDULER, LIVE, SCHEDULE_STORE];

export const load = (src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> =>
	loadConnection(src, root, NAME, ENTRIES, options);

const STOP = "agent-wake-stop", RELEASE = "agent-wake-release", REFUSED = "agent-wake-refused", AUDIT = "agent-goal-blocked-audit";
type Entry = { readonly type: string; readonly customType?: string; readonly data?: unknown; readonly message?: { readonly role: string } };
interface Reducer { initial(): readonly Entry[]; add(state: readonly Entry[], entry: Entry): readonly Entry[] }
interface Manager {
	getSessionId(): string;
	getSessionFile(): string | undefined;
	getEntries(): Promise<Entry[]>;
	appendCustomEntry(type: string, data?: unknown): string;
	appendCustomMessageEntry(type: string, content: string, display: boolean): string;
	reduceHistory(reducer: unknown): Promise<readonly Entry[]>;
	appendMessage(message: object): string;
}
type Handler = (event: Loose, ctx: Loose) => Promise<unknown>;
const custom = (customType: string, data: unknown = {}): Entry => ({ type: "custom", customType, data });
const user: Entry = { type: "message", message: { role: "user" } };
const deadline = custom("deadline-stop", { kind: "inactivity", limitMs: 60_000, elapsedMs: 61_000 });
const audit = (goalId: string, reason: string, turnId?: string) => custom(AUDIT, { goalId, reason, ...(turnId === undefined ? {} : { turnId }), channels: [] });

const govern = (m: Modules, session: object) =>
	void fn(m.at(DISPATCH), "requireExternalPermissionAuthority")(session, { role: "agent", agentId: "a", convId: "c" });
/** Applies a policy with these grants, as the gateway's bind does; the answer retires it. */
const bind = (m: Modules, session: object, ...grants: string[]) => {
	const authority = fn(m.at(DISPATCH), "createPolicyPermissionAuthority")({ revision: 1, grants: grants.map((toolName) => ({ toolName })), missing: "hold" });
	return fn(m.at(DISPATCH), "registerExternalPermissionAuthority")(session, authority) as () => void;
};
const admission = (m: Modules, session: object, source: string, id = "w1") => fn(m.at(DISPATCH), "agentWakeAdmission")(session, source, id) as Promise<unknown>;
/** The wake markers the engine folds from a history. */
const markersOf = (m: Modules, entries: readonly Entry[]): readonly Entry[] => {
	const reducer = m.at(DISPATCH).AGENT_WAKE_MARKERS as Reducer | undefined;
	ok(reducer !== undefined, "the engine has no AGENT_WAKE_MARKERS");
	return entries.reduce((state, entry) => reducer.add(state, entry), reducer.initial());
};
/** A governed session of recorded entries. `branch` is what a compacted session still answers for its branch. */
function recorded(m: Modules, entries: () => readonly Entry[], grants?: readonly string[], branch = entries) {
	const session = { getBranch: async () => branch(), reduceHistory: async (reducer: Reducer) => entries().reduce((state, entry) => reducer.add(state, entry), reducer.initial()) };
	govern(m, session);
	return { session, retire: grants === undefined ? () => {} : bind(m, session, ...grants) };
}
const deny = (reason: string) => ({ action: "deny", reason });
const PENDING = { action: "defer", reason: "agent_authority_pending" };

/** A session file, goal store and schedule folder below one temp folder, and an extension host that records what an extension does. */
async function withHost(m: Modules, run: (host: Host) => Promise<void>): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t17-source-")));
	const manager = call(m.at(SESSIONS).SessionManager, "create", dir, join(dir, "sessions")) as Manager;
	// Without a session file the goal store would be the engine's own agent folder.
	ok(manager.getSessionFile() !== undefined, "the session has no file");
	const handlers = new Map<string, Handler[]>();
	const tools = new Map<string, Loose>();
	const sent: unknown[] = [];
	const listeners = new Set<() => void>();
	const deliver = (message: unknown) => { sent.push(message); for (const listener of listeners) listener(); };
	const nothing = () => undefined;
	const pi: Loose = {
		on: (name: string, handler: Handler) => { handlers.set(name, [...handlers.get(name) ?? [], handler]); return nothing; },
		appendEntry: (type: string, data: unknown) => manager.appendCustomEntry(type, data),
		sendMessage: deliver, sendUserMessage: deliver, registerTool: (tool: Loose) => { tools.set(String(tool.name), tool); },
		registerEntryRenderer: nothing, registerCommand: nothing, getCommands: () => [], getActiveTools: () => [], setActiveTools: nothing,
		getSessionName: () => "t17", setSessionName: nothing, events: { on: () => nothing, emit: nothing },
	};
	const notices: string[] = [];
	const ctx: Loose = {
		sessionManager: manager, cwd: dir, agentDir: join(dir, "agent"), mode: "rpc", hasUI: false, isIdle: () => true, hasPendingMessages: () => false,
		isProjectTrusted: () => true, ui: { notify: (text: string) => { notices.push(text); }, setStatus: nothing },
	};
	const host: Host = {
		dir, manager, pi, ctx, sent, notices,
		tool: (name) => { const tool = tools.get(name); ok(tool !== undefined, name); return tool; },
		emit: async (name, event = {}) => { for (const handler of handlers.get(name) ?? []) await handler({ type: name, ...event }, ctx); },
		sentCount: (count) => within(`${count} sent messages`, new Promise<void>((resolve) => {
			const check = () => { if (sent.length >= count) { listeners.delete(check); resolve(); } };
			listeners.add(check);
			check();
		})),
		entries: async (type) => (await manager.getEntries()).filter((entry) => entry.type === "custom" && entry.customType === type).map((entry) => entry.data as Loose),
		wake: async () => (await manager.getEntries()).flatMap((entry) => entry.type === "custom" && (entry.customType === STOP || entry.customType === RELEASE) ? [entry.customType] : []),
	};
	try { await run(host); } finally {
		await host.emit("session_shutdown");
		rmSync(dir, { recursive: true, force: true });
	}
}
interface Host {
	readonly dir: string; readonly manager: Manager; readonly pi: Loose; readonly ctx: Loose; readonly sent: readonly unknown[]; readonly notices: readonly string[];
	readonly tool: (name: string) => Loose;
	readonly emit: (name: string, event?: Loose) => Promise<void>;
	/** Resolves once `count` messages were sent in all. */
	readonly sentCount: (count: number) => Promise<void>;
	readonly entries: (type: string) => Promise<Loose[]>;
	/** The stop and release markers of the session, in order. */
	readonly wake: () => Promise<(string | undefined)[]>;
}
const hosted = (run: (m: Modules, h: Host) => Promise<void>) => (m: Modules) => withHost(m, (h) => run(m, h));

const goalRef = (m: Modules, h: Host) => fn(m.at(GOAL_REF), "goalStoreRef")(h.manager, h.dir);
/** One admission of an active goal's continuation, as every goal path asks for it. */
async function continueGoal(m: Modules, h: Host): Promise<{ readonly goal: Loose; readonly pending: boolean }> {
	const ref = goalRef(m, h);
	const read = () => fn(m.at(GOAL_STORE), "readGoal")(ref) as Promise<Loose | null>;
	if (await read() === null) await fn(m.at(GOAL_STORE), "createGoal")(ref, "finish the report");
	const goal = (await read())!;
	let pending = false;
	await fn(m.at(HELPERS), "admitAndQueueGoalContinuation")(h.pi, h.ctx, goal, {
		input: { isIdle: true, hasPendingMessages: false, path: "sessionStart", lastStopReason: undefined, lastTurnWasMalformedToolUse: false, consecutiveContinuations: 0,
			lastContinuationSignature: undefined, currentSignature: "s1", consecutiveLengthRecoveries: 0, recentNormalizedOutputHashes: [], toollessContinuationStreak: 0,
			idleReplyStreak: 0, continuationPending: false, lastTurnStuckOnContextOverflow: false },
		content: () => "continue", markContinuationPending: () => { pending = true; },
	});
	return { goal, pending };
}

interface Tick { readonly loopId: string; readonly deliveryId: string; readonly wakeupSource?: string | null }
interface Scheduler {
	getState(): { entries: Record<string, Loose> };
	createFixed(request: Loose): { readonly loopId: string };
	createDynamic(request: Loose): { readonly loopId: string };
	onDue(loopId: string, nowMs: number, busy: boolean): { readonly action: string; readonly tick?: Tick };
	onTickSettled(input: Loose): { readonly action: string };
	onScheduleWakeup(request: Loose): { readonly ok: boolean };
	onTurnEndedWithoutSchedule(loopId: string): { readonly action: string };
	restore(nowMs: number): { readonly recoveryTicks: readonly Tick[] };
}
/** A loop scheduler on a fake clock and timers; `initialState` restores a stored one. */
function scheduler(m: Modules, clock: { now: number }, initialState?: unknown): Scheduler {
	let next = 0;
	const id = (prefix: string) => () => `${prefix}-${++next}`;
	return fn(m.at(SCHEDULER), "createLoopScheduler")({ sessionId: "t17", clock: { now: () => clock.now }, env: {}, timers: { arm() {}, cancel() {}, cancelAll() {} },
		ids: { loopId: id("loop"), wakeupId: id("wakeup"), deliveryId: id("delivery") }, onFire() {}, ...(initialState === undefined ? {} : { initialState }) }) as Scheduler;
}
const fixedLoop = (s: Scheduler, prompt: string) => s.createFixed({ originalArgs: `1m ${prompt}`, reentryPrompt: `/loop 1m ${prompt}`, payload: { type: "prompt", prompt },
	requestedInterval: { value: 1, unit: "m", raw: "1m" }, effectiveInterval: { value: 1, unit: "m" }, cronExpression: "*/1 * * * *", intervalMs: 60_000 }).loopId;
const dynamicLoop = (s: Scheduler, prompt: string) => s.createDynamic({ originalArgs: prompt, reentryPrompt: `/loop ${prompt}`, payload: { type: "prompt", prompt } }).loopId;
const due = (s: Scheduler, loopId: string, now: number): Tick => {
	const decision = s.onDue(loopId, now, false);
	strictEqual(decision.action, "dispatch");
	return decision.tick!;
};
const settle = (s: Scheduler, tick: Tick) => s.onTickSettled({ loopId: tick.loopId, deliveryId: tick.deliveryId, outcome: "completed" });
const wakeup = (s: Scheduler, loopId: string) =>
	strictEqual(s.onScheduleWakeup({ loopId, delaySeconds: 60, requestedDelaySeconds: 60, reason: "r", prompt: "p", noop: false }).ok, true);
/** A dynamic loop whose next wake the agent set with schedule_wakeup, due 60 s after `clock`. */
function agentWake(m: Modules, clock: { now: number }) {
	const s = scheduler(m, clock);
	const loopId = dynamicLoop(s, "w");
	settle(s, due(s, loopId, clock.now));
	wakeup(s, loopId);
	return { s, loopId };
}
/** Starts the loop extension of the host's session on a stored state; its overdue wake or crash remnant is one tick at the start. */
async function startLoop(m: Modules, h: Host, clock: { now: number }, saved: unknown): Promise<void> {
	let next = 0;
	const id = (prefix: string) => () => `${prefix}-r-${++next}`;
	(fn(m.at(LOOP), "createLoopExtension")({ clock: { now: () => clock.now }, timers: () => ({ arm() {}, cancel() {}, cancelAll() {} }),
		ids: { loopId: id("loop"), wakeupId: id("wakeup"), deliveryId: id("delivery") }, storeRef: () => ({ baseDir: h.dir, sessionId: "t17" }),
		readState: async () => structuredClone(saved), writeState: async () => {}, resolveLoopFile: async () => ({ found: false }) }) as (pi: unknown) => void)(h.pi);
	await h.emit("session_start");
}
const refusals = async (h: Host) => (await h.entries(REFUSED)).map(({ source, wakeupSource, id, action, reason }) => [source, wakeupSource, id, action, reason]);

/** The live delivery of the host's session with one scheduled prompt that is due now. */
async function scheduled(m: Modules, h: Host) {
	const now = 1_000_000_000_000;
	const folder = join(h.dir, "agent", "schedule");
	const job = await fn(m.at(SCHEDULE_STORE), "createScheduledJob")(folder,
		{ sessionId: h.manager.getSessionId(), sessionFile: null, cwd: h.dir, prompt: "check the build", dueAt: now - 1, everyMs: null }, now - 10) as { readonly id: string };
	const armed: { readonly delay: number; readonly fire: () => Promise<void> }[] = [];
	let change = () => {};
	const live = fn(m.at(LIVE), "registerLiveDelivery")(h.pi, { now: () => now, timer: () => ({ arm: (delay: number, fire: () => Promise<void>) => { armed.push({ delay, fire }); }, cancel() {} }),
		watch: (_dir: string, onChange: () => void) => { change = onChange; return { close() {} }; } }) as { replan(): Promise<void> };
	await h.emit("session_start");
	return {
		id: job.id, armed, live, change: () => change(),
		states: async () => (await fn(m.at(SCHEDULE_STORE), "listScheduledJobs")(folder) as { jobs: { state: string }[] }).jobs.map(({ state }) => state),
	};
}

const receipt = (id: string, origin: "human" | "delegated", text: string) => ({ version: 1, inputId: id, origin, receiptId: `receipt-${id}`, textBlocks: [text] });

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a governed wake waits while the policy is pending, needs the grant of the tool that set it up, and refuses a retired authority",
		async run(m) {
			for (const source of ["goal", "schedule", "loop", "loop_wakeup"]) strictEqual(await admission(m, { getBranch: async () => [custom(STOP), deadline] }, source), undefined, source);
			strictEqual(await fn(m.at(DISPATCH), "agentWakeAdmission")(undefined, "schedule", "s1"), undefined);
			const pending = recorded(m, () => []);
			for (const source of ["goal", "schedule", "loop", "loop_wakeup"]) deepStrictEqual(await admission(m, pending.session, source), PENDING, source);
			for (const [source, tool] of [["goal", "create_goal"], ["schedule", "schedule_prompt"], ["loop_wakeup", "schedule_wakeup"]] as const) {
				const granted = recorded(m, () => [], [tool]);
				deepStrictEqual(await admission(m, granted.session, source), { action: "allow" }, source);
				for (const other of ["goal", "schedule", "loop_wakeup"].filter((name) => name !== source))
					deepStrictEqual(await admission(m, granted.session, other), deny("agent_wake_not_granted:no_grant"), other);
				granted.retire();
				deepStrictEqual(await admission(m, granted.session, source), deny("agent_wake_not_granted:agent_authority_retired"), source);
			}
			for (const source of ["wakeup", "toString"])
				deepStrictEqual(await admission(m, recorded(m, () => [], ["create_goal"]).session, source), deny("agent_wake_source_unknown"), source);
		},
	},
	{
		name: "a tick of the owner's own loop needs no grant, only an applied policy that is still in place",
		async run(m) {
			const none = recorded(m, () => [], []);
			deepStrictEqual(await admission(m, none.session, "loop"), { action: "allow" });
			for (const tool of ["schedule_wakeup", "create_goal"]) deepStrictEqual(await admission(m, recorded(m, () => [], [tool]).session, "loop"), { action: "allow" }, tool);
			none.retire();
			deepStrictEqual(await admission(m, none.session, "loop"), deny("agent_wake_not_granted:agent_authority_retired"));
			const failing = recorded(m, () => []).session;
			fn(m.at(DISPATCH), "registerExternalPermissionAuthority")(failing, { describe: () => ({}), request() {}, checkStart: () => { throw new Error("gone"); }, settle() {} });
			deepStrictEqual(await admission(m, failing, "loop"), deny("agent_wake_not_granted:agent_authority_failed"));
		},
	},
	{
		name: "a user stop refuses every wake until the owner's release, also after a compaction; a deadline stop until the next user message; an unreadable session refuses",
		async run(m) {
			let entries: readonly Entry[] = [custom(STOP), user];
			const all = ["create_goal", "schedule_prompt", "schedule_wakeup"];
			const agent = recorded(m, () => entries, all).session;
			const sources = ["goal", "schedule", "loop", "loop_wakeup"];
			for (const source of sources) deepStrictEqual(await admission(m, agent, source), deny("agent_wake_stopped_by_user"), source);
			deepStrictEqual(await admission(m, recorded(m, () => entries, all, () => []).session, "goal"), deny("agent_wake_stopped_by_user"));
			entries = [custom(STOP), custom(RELEASE)];
			for (const source of sources) deepStrictEqual(await admission(m, agent, source), { action: "allow" }, source);
			entries = [user, deadline];
			for (const source of sources) deepStrictEqual(await admission(m, agent, source), deny("agent_wake_deadline_stop"), source);
			entries = [deadline, user, audit("g", "r", "t1")];
			deepStrictEqual(await admission(m, agent, "goal"), { action: "allow" });
			const broken = recorded(m, () => { throw new Error("gone"); }, all).session;
			deepStrictEqual(await admission(m, broken, "loop"), deny("agent_wake_state_unreadable"));
		},
	},
	{
		name: "the markers are the stops and audits since the last release",
		run(m) {
			deepStrictEqual(markersOf(m, [user, custom("other"), deadline]), []);
			deepStrictEqual(markersOf(m, [custom(STOP), user, audit("g", "r")]).map((entry) => entry.customType), [STOP, AUDIT]);
			deepStrictEqual(markersOf(m, [custom(STOP), audit("g", "r"), custom(RELEASE)]), []);
			deepStrictEqual(markersOf(m, [custom(STOP), custom(RELEASE), user, deadline]), []);
			deepStrictEqual(markersOf(m, [custom(RELEASE), custom(STOP)]).map((entry) => entry.customType), [STOP]);
			deepStrictEqual(markersOf(m, [custom(RELEASE), audit("g", "r", "t1")]).map((entry) => entry.data), [{ goalId: "g", reason: "r", turnId: "t1", channels: [] }]);
		},
	},
	{
		name: "goal turns count the distinct turns of the same goal and blocker since the release, the running turn included",
		run(m) {
			const key = fn(m.at(DISPATCH), "agentBlockerKey");
			strictEqual(key("  Waits on  the\tKEY "), "waits on the key");
			strictEqual(key(undefined), "");
			const turns = (entries: readonly Entry[], reason: string, turnId?: string) => fn(m.at(DISPATCH), "agentGoalBlockedTurns")(markersOf(m, entries), "g", reason, turnId);
			strictEqual(turns([], "R"), 0);
			strictEqual(turns([], "R", "t9"), 1);
			const two = [audit("g", "r", "t1"), user, audit("g", "r", "t2"), custom(STOP), audit("g", "r", "t2")];
			deepStrictEqual([turns(two, " R "), turns(two, "r", "t3"), turns(two, "r", "t2")], [2, 3, 2]);
			strictEqual(turns([audit("g", "r", "t1"), custom(RELEASE), audit("g", "r", "t2")], "r", "t3"), 2);
			strictEqual(turns([audit("g", "r", "t1"), audit("g", "other", "t2")], "r", "t3"), 1);
			strictEqual(turns([audit("g", "r", "t0"), audit("old", "r", "t1"), audit("g", "r", "t2")], "r", "t3"), 2);
			strictEqual(turns([audit("g", "r"), audit("g", "r", "t1")], "r"), 1);
		},
	},
	{
		name: "blocked is refused while a channel is live, then before three goal turns, and allowed from three on",
		run(m) {
			const refusal = (channels: readonly string[], turns: number) => fn(m.at(DISPATCH), "agentGoalBlockedRefusal")(channels, turns) as string | undefined;
			ok(refusal(["terminal-monitors", "scheduled prompt sch_1"], 5)?.startsWith("agent_goal_blocked_live_channel: terminal-monitors, scheduled prompt sch_1 "));
			ok(refusal([], 2)?.startsWith("agent_goal_blocked_too_early: the same blocker has lasted 2 of 3 goal turns"));
			deepStrictEqual([refusal([], 3), refusal([], 4)], [undefined, undefined]);
		},
	},
	{
		name: "only an input with the gateway's receipt of a person is the owner speaking, never an extension's",
		run(m) {
			const owner = fn(m.at(DISPATCH), "agentOwnerInput");
			for (const event of [{ source: "rpc", originalOrigin: "human" }, { originalOrigin: "human" }]) strictEqual(owner(event), true, JSON.stringify(event));
			for (const event of [{ source: "rpc", originalOrigin: "work" }, { source: "extension", originalOrigin: "human" }, { source: "rpc", originalOrigin: "delegated" }, { source: "rpc" }])
				strictEqual(owner(event), false, JSON.stringify(event));
		},
	},
	{
		name: "every authority registration and retirement calls each listener once, and an ended subscription hears nothing",
		run(m) {
			let heard = 0;
			const off = fn(m.at(DISPATCH), "onAgentAuthorityChange")(() => { heard += 1; }) as () => boolean;
			const retire = bind(m, {});
			strictEqual(heard, 1);
			retire();
			strictEqual(heard, 2);
			strictEqual(off(), true);
			bind(m, {});
			strictEqual(heard, 2);
		},
	},
	{
		name: "a governed goal continuation is sent only under the create_goal grant; refused, it is recorded and the goal is left as it is",
		run: hosted(async (m, h) => {
			govern(m, h.manager);
			const refused = await continueGoal(m, h);
			bind(m, h.manager, "schedule_prompt");
			await continueGoal(m, h);
			deepStrictEqual([h.sent, refused.pending], [[], false]);
			const id = refused.goal.id;
			deepStrictEqual((await h.entries(REFUSED)).map((data) => ({ ...data })), [
				{ source: "goal", id, path: "sessionStart", ...PENDING }, { source: "goal", id, path: "sessionStart", ...deny("agent_wake_not_granted:no_grant") }]);
			deepStrictEqual(await fn(m.at(GOAL_STORE), "readGoal")(goalRef(m, h)), refused.goal);
			bind(m, h.manager, "create_goal");
			strictEqual((await continueGoal(m, h)).pending, true);
			strictEqual(h.sent.length, 1);
			h.manager.appendCustomEntry(STOP, {});
			await continueGoal(m, h);
			strictEqual(h.sent.length, 1);
		}),
	},
	{
		name: "a message an extension writes under a marker's name is no marker: it neither stops nor releases a wake, nor counts as an audit",
		run: hosted(async (m, h) => {
			govern(m, h.manager);
			bind(m, h.manager, "create_goal");
			const message = (type: string) => h.manager.appendCustomMessageEntry(type, "x", false);
			message(STOP);
			await continueGoal(m, h);
			strictEqual(h.sent.length, 1);
			h.manager.appendCustomEntry(STOP, {});
			message(RELEASE);
			message(AUDIT);
			await continueGoal(m, h);
			strictEqual(h.sent.length, 1);
			deepStrictEqual((await h.manager.reduceHistory(m.at(DISPATCH).AGENT_WAKE_MARKERS)).map((entry) => entry.customType), [STOP]);
		}),
	},
	{
		name: "a user abort or a person's full stop holds a governed session's wakes; a system abort and the agent's own stop do not",
		run: hosted(async (m, h) => {
			(fn(m.at(GOAL), "default"))(h.pi);
			await h.emit("session_abort");
			deepStrictEqual(await h.wake(), []);
			govern(m, h.manager);
			await h.emit("session_abort", { abortSource: "system" });
			await h.emit("session_stop", { requestedBy: "agent" });
			deepStrictEqual(await h.wake(), []);
			await h.emit("session_abort");
			deepStrictEqual(await h.wake(), [STOP]);
			await h.emit("session_stop", { requestedBy: "user" });
			deepStrictEqual(await h.wake(), [STOP, STOP]);
		}),
	},
	{
		name: "the owner's message or command releases the stop once; a peer's, a rejected, an extension's or an unknown input does not",
		run: hosted(async (m, h) => {
			(fn(m.at(GOAL), "default"))(h.pi);
			govern(m, h.manager);
			let inputs = 0;
			const say = async (input: Loose, disposition: string) => {
				const inputId = `i${++inputs}`;
				await h.emit("input", { inputId, text: "x", source: "rpc", ...input });
				await h.emit("input_disposition", { inputId, disposition });
			};
			const human = { originalOrigin: "human" };
			await say(human, "started");
			deepStrictEqual(await h.wake(), []);
			h.manager.appendCustomEntry(STOP, {});
			await say({}, "started");
			await say({ originalOrigin: "delegated" }, "queued");
			await say(human, "rejected");
			await say({ ...human, source: "extension" }, "started");
			for (const event of [{ source: "rpc" }, { source: "rpc", originalOrigin: "delegated" }, { source: "extension", ...human }]) await h.emit("command_input", { command: "goal", ...event });
			deepStrictEqual(await h.wake(), [STOP]);
			for (const speak of [() => say(human, "started"), () => say(human, "queued"), () => say(human, "handled"), () => h.emit("command_input", { command: "goal", source: "rpc", ...human })]) {
				const before = await h.wake();
				await speak();
				deepStrictEqual(await h.wake(), [...before, RELEASE]);
				await speak();
				deepStrictEqual(await h.wake(), [...before, RELEASE]);
				h.manager.appendCustomEntry(STOP, {});
			}
		}),
	},
	{
		name: "update_goal blocked of a registered agent is refused beside a pending scheduled prompt and before the third goal turn of the blocker",
		run: hosted(async (m, h) => {
			(fn(m.at(GOAL), "default"))(h.pi);
			govern(m, h.manager);
			await fn(m.at(GOAL_STORE), "createGoal")(goalRef(m, h), "finish the report");
			const block = async (reason: string) => {
				try { await call(h.tool("update_goal"), "execute", "c1", { status: "blocked", reason }, undefined, undefined, h.ctx); return "blocked"; } catch (error) { return (error as Error).message.split(":")[0]; }
			};
			const folder = join(h.dir, "agent", "schedule");
			const job = (sessionId: string) => fn(m.at(SCHEDULE_STORE), "createScheduledJob")(folder, { sessionId, sessionFile: null, cwd: h.dir, prompt: "p", dueAt: 2_000_000_000_000, everyMs: null }, 1) as Promise<{ id: string }>;
			await h.emit("agent_start");
			const pending = await job(h.manager.getSessionId());
			strictEqual(await block("no key"), "agent_goal_blocked_live_channel");
			rmSync(join(folder, "pending", `${pending.id}.json`));
			// Another session's scheduled prompt is no channel of this one.
			await job("another-session");
			const answers: (string | undefined)[] = [await block("no key"), await block("No  KEY")];
			for (let turn = 2; turn <= 3; turn++) {
				await h.emit("agent_start");
				answers.push(await block("no key ") ?? "");
			}
			deepStrictEqual(answers, ["agent_goal_blocked_too_early", "agent_goal_blocked_too_early", "agent_goal_blocked_too_early", "blocked"]);
			strictEqual((await fn(m.at(GOAL_STORE), "readGoal")(goalRef(m, h)) as Loose).status, "blocked");
			const audits = await h.entries(AUDIT);
			deepStrictEqual([audits.length, new Set(audits.map((data) => data.turnId)).size, new Set(audits.map((data) => data.reason))], [5, 3, new Set(["no key"])]);
			deepStrictEqual(audits.map((data) => data.channels), [[`scheduled prompt ${pending.id}`], [], [], [], []]);
		}),
	},
	{
		name: "a scheduled prompt waits for the policy without spinning on its own folder writes, and fires once at the bind",
		run: hosted(async (m, h) => {
			govern(m, h.manager);
			const job = await scheduled(m, h);
			deepStrictEqual([h.sent.length, await job.states(), job.armed.map(({ delay }) => delay)], [0, ["pending"], [15_000]]);
			// The job put back changes the folder; only an explicit pass, the armed retry or the bind may try again.
			job.change();
			await job.live.replan();
			job.change();
			await job.armed[0]!.fire();
			deepStrictEqual([h.sent.length, job.armed.length], [0, 3]);
			const sent = h.sentCount(1);
			bind(m, h.manager, "schedule_prompt");
			await sent;
			await job.live.replan();
			deepStrictEqual([h.sent.length, await job.states(), await h.entries(REFUSED)], [1, [], []]);
		}),
	},
	{
		name: "a change of the schedule folder after the bind gets a pass of its own, also when an earlier change came while the policy was pending",
		run: hosted(async (m, h) => {
			govern(m, h.manager);
			// A later prompt stays pending, so every pass arms the timer again.
			await fn(m.at(SCHEDULE_STORE), "createScheduledJob")(join(h.dir, "agent", "schedule"),
				{ sessionId: h.manager.getSessionId(), sessionFile: null, cwd: h.dir, prompt: "later", dueAt: 1_000_000_060_000, everyMs: null }, 1);
			const job = await scheduled(m, h);
			job.change();
			// Reading the folder ends after the change was handled.
			deepStrictEqual(await job.states(), ["pending", "pending"]);
			deepStrictEqual(job.armed.map(({ delay }) => delay), [15_000]);
			bind(m, h.manager, "schedule_prompt");
			job.change();
			await job.live.replan();
			deepStrictEqual([h.sent.length, job.armed.map(({ delay }) => delay)], [1, [15_000, 60_000, 60_000, 60_000]]);
		}),
	},
	{
		name: "a scheduled prompt without its grant or after a user stop runs nothing and is recorded as refused",
		run: async (m) => {
			for (const [grants, stopped, reason] of [[["create_goal"], false, "agent_wake_not_granted:no_grant"], [["schedule_prompt"], true, "agent_wake_stopped_by_user"]] as const)
				await withHost(m, async (h) => {
					govern(m, h.manager);
					bind(m, h.manager, ...grants);
					if (stopped) h.manager.appendCustomEntry(STOP, {});
					const job = await scheduled(m, h);
					deepStrictEqual([h.sent, await job.states()], [[], ["failed"]]);
					deepStrictEqual((await h.entries(REFUSED)).map((data) => ({ ...data })), [{ source: "schedule", id: job.id, occurrence: 1, ...deny(reason) }]);
				});
		},
	},
	{
		name: "a loop tick names who set its wake: the agent's schedule_wakeup, the keepalive, nobody (fixed, first) or unknown (a dynamic crash remnant)",
		run(m) {
			const clock = { now: 1_000_000 };
			const s = scheduler(m, clock);
			strictEqual(due(s, fixedLoop(s, "x"), clock.now).wakeupSource, null);
			const loopId = dynamicLoop(s, "y");
			const first = due(s, loopId, clock.now);
			strictEqual(first.wakeupSource, null);
			settle(s, first);
			wakeup(s, loopId);
			clock.now += 60_000;
			const woken = due(s, loopId, clock.now);
			strictEqual(woken.wakeupSource, "model");
			settle(s, woken);
			strictEqual(s.onTurnEndedWithoutSchedule(loopId).action, "keepalive_armed");
			clock.now += 1_200_000;
			strictEqual(due(s, loopId, clock.now).wakeupSource, "keepalive");
			const stored = agentWake(m, clock);
			const saved = structuredClone(stored.s.getState());
			clock.now += 120_000;
			const recovered = (state: unknown) => scheduler(m, clock, structuredClone(state)).restore(clock.now).recoveryTicks.map((tick) => tick.wakeupSource);
			deepStrictEqual(recovered(saved), ["model"]);
			for (const phase of ["running", "queued"])
				deepStrictEqual(recovered({ ...saved, entries: { [stored.loopId]: { ...saved.entries[stored.loopId], phase, pendingWakeup: null } } }), ["unknown"], phase);
			const owner = scheduler(m, clock);
			due(owner, fixedLoop(owner, "f"), clock.now);
			deepStrictEqual(recovered(owner.getState()), [null]);
		},
	},
	{
		name: "the loop extension runs the agent's wake only under the schedule_wakeup grant and the owner's tick under any applied policy, and holds both until the bind",
		async run(m) {
			const clock = { now: 1_000_000 };
			const wake = agentWake(m, clock);
			const owner = scheduler(m, clock);
			const ownerLoop = fixedLoop(owner, "o");
			due(owner, ownerLoop, clock.now);
			const states = [wake.s.getState(), owner.getState()] as const;
			clock.now += 120_000;
			const refused = [["loop_wakeup", "model", wake.loopId, "deny", "agent_wake_not_granted:no_grant"]];
			for (const [grants, sent, refusal] of [[[], [0, 1], [refused, []]], [["schedule_wakeup"], [1, 1], [[], []]]] as const)
				for (const [index, state] of states.entries())
					await withHost(m, async (h) => {
						govern(m, h.manager);
						bind(m, h.manager, ...grants);
						await startLoop(m, h, clock, state);
						deepStrictEqual([h.sent.length, await refusals(h), h.notices], [sent[index], refusal[index], []]);
					});
			for (const state of states)
				await withHost(m, async (h) => {
					govern(m, h.manager);
					await startLoop(m, h, clock, state);
					deepStrictEqual([h.sent, await refusals(h)], [[], []]);
					const sent = h.sentCount(1);
					bind(m, h.manager, "schedule_wakeup");
					await sent;
					deepStrictEqual([h.sent.length, await refusals(h), h.notices], [1, [], []]);
				});
		},
	},
	{
		name: "a dynamic loop's crash remnant, whose setter is unknown, runs only under the schedule_wakeup grant",
		async run(m) {
			const clock = { now: 1_000_000 };
			const { s, loopId } = agentWake(m, clock);
			clock.now += 60_000;
			strictEqual(due(s, loopId, clock.now).wakeupSource, "model");
			clock.now += 120_000;
			for (const [grants, sent, refused] of [[[], 0, [["loop_wakeup", "unknown", loopId, "deny", "agent_wake_not_granted:no_grant"]]], [["schedule_wakeup"], 1, []]] as const)
				await withHost(m, async (h) => {
					govern(m, h.manager);
					bind(m, h.manager, ...grants);
					await startLoop(m, h, clock, s.getState());
					deepStrictEqual([h.sent.length, await refusals(h)], [sent, refused]);
				});
		},
	},
	{
		name: "in a real session an abort holds the wakes, and only a command with the owner's receipt releases them",
		run: connected({ extensions: [GOAL] }, async (c, m) => {
			const manager = c.session.sessionManager as unknown as Manager;
			const wake = async () => (await manager.getEntries()).flatMap((entry) => entry.customType === STOP || entry.customType === RELEASE ? [entry.customType] : []);
			const started = Promise.withResolvers<void>(), answer = Promise.withResolvers<void>();
			c.faux.setResponses([async () => { started.resolve(); await answer.promise; return c.say("late"); }]);
			const prompted = c.data({ type: "prompt", message: "work", clientInputId: "p1" });
			await within("the model request", started.promise);
			govern(m, manager);
			const aborted = c.data({ type: "abort" });
			answer.resolve();
			await Promise.all([prompted, aborted]);
			await within("the end of the aborted turn", c.session.waitForIdle());
			deepStrictEqual(await wake(), [STOP]);
			const command = (id: string, more: Loose = {}) => c.data({ type: "prompt", message: "/goal-wake", clientInputId: id, ...more });
			await command("c1");
			await command("c2", { originalInput: receipt("c2", "delegated", "/goal-wake") });
			deepStrictEqual(await wake(), [STOP]);
			await command("c3", { originalInput: receipt("c3", "human", "/goal-wake") });
			deepStrictEqual(await wake(), [STOP, RELEASE]);
		}),
	},
];

/** What the patch must leave alone: a session the gateway does not govern works as before, with and without the patch. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an ungoverned session's goal continuation is sent, and its user abort leaves no marker",
		run: hosted(async (m, h) => {
			(fn(m.at(GOAL), "default"))(h.pi);
			await h.emit("session_abort");
			await h.emit("session_stop", { requestedBy: "user" });
			strictEqual((await continueGoal(m, h)).pending, true);
			deepStrictEqual([h.sent.length, await h.wake(), await h.entries(REFUSED)], [1, [], []]);
		}),
	},
	{
		name: "an ungoverned session may block its goal in the first turn",
		run: hosted(async (m, h) => {
			(fn(m.at(GOAL), "default"))(h.pi);
			await fn(m.at(GOAL_STORE), "createGoal")(goalRef(m, h), "finish the report");
			await h.emit("agent_start");
			await call(h.tool("update_goal"), "execute", "c1", { status: "blocked", reason: "no key" }, undefined, undefined, h.ctx);
			strictEqual((await fn(m.at(GOAL_STORE), "readGoal")(goalRef(m, h)) as Loose).status, "blocked");
			deepStrictEqual(await h.entries(AUDIT), []);
		}),
	},
	{
		name: "an ungoverned session's scheduled prompt fires at the start",
		run: hosted(async (m, h) => {
			const job = await scheduled(m, h);
			deepStrictEqual([h.sent.length, await job.states()], [1, []]);
		}),
	},
	{
		name: "an ungoverned session's crash remnant of a dynamic loop runs",
		run: hosted(async (m, h) => {
			const clock = { now: 1_000_000 };
			const { s, loopId } = agentWake(m, clock);
			clock.now += 60_000;
			due(s, loopId, clock.now);
			clock.now += 120_000;
			await startLoop(m, h, clock, s.getState());
			strictEqual(h.sent.length, 1);
		}),
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "a prompt, a steer and a follow-up pass the receipt's origin on, and only a governed session hears of a command",
		run({ read, targets }) {
			const session = read("core/agent-session.ts");
			strictEqual(session.split("options?.originalInput?.origin,").length - 1, 2);
			ok(session.includes('if (hasExternalPermissionAuthority(this.sessionManager))\n\t\t\t\t\t\tawait this._extensionRunner.emit({\n\t\t\t\t\t\t\ttype: "command_input",'));
			ok(session.includes('source: options?.source ?? "interactive",\n\t\t\t\t\t\t\t...(options?.originalInput === undefined ? {} : { originalOrigin: options.originalInput.origin }),'));
			ok(read("core/extensions/runner.ts").includes("...(originalOrigin === undefined ? {} : { originalOrigin }),"));
			const builtin = ["goal/direct-input-lifecycle.ts", "goal/index.ts", "goal/lifecycle-helpers.ts", "goal/tool-registration.ts", "loop/index.ts", "loop/scheduler.ts",
				"permission-system/dispatch.ts", "schedule/live-delivery.ts"].map((name) => `${CORE}/extensions/builtin/${name}`);
			deepStrictEqual([...targets].sort(), [`${CORE}/agent-session.ts`, ...builtin, ...["event-placement.ts", "runner.ts", "types.ts"].map((name) => `${CORE}/extensions/${name}`),
				"packages/coding-agent/test/runtime/event-placement.test.ts"].sort());
		},
	},
];

// Each region is a run of added lines only, so every mutant still applies; the guards above run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ anchor: "+export function agentOwnerInput(", lines: 3 },
	{ anchor: "+\tadd: (markers, entry) => {", lines: 6 },
	{ anchor: "+\tif (!externalAuthorities.has(session)) return undefined;", lines: 41 },
	{ anchor: "+export function agentGoalBlockedTurns(", lines: 15 },
	{ anchor: "+export function agentGoalBlockedRefusal(", lines: 7 },
	{ anchor: "+\t\tif (event.requestedBy === \"user\") stopAgentWake(ctx);", lines: 1 },
	{ anchor: "+\t\tif (markers.length > 0) pi.appendEntry(AGENT_WAKE_RELEASE_ENTRY", lines: 1 },
	{ anchor: "+\t\tif (candidate.owner && event.disposition !== \"rejected\")", lines: 1 },
	{ anchor: "+\t\tif (admission !== undefined && admission.action !== \"allow\") {", lines: 1 },
	{ anchor: "+\t\t\t\tsession.awaitingPolicy = true;", lines: 2 },
	{ anchor: "+\t\t\tif (admission?.action === \"deny\") {", lines: 1 },
	{ anchor: "+\t\t\tif (session.awaitingPolicy) session.replanQueued = false;", lines: 2 },
	{ anchor: "+\tif (entry.kind !== \"dynamic\") return null;", lines: 2 },
	{ anchor: "+\t\t\tconst source = tick.wakeupSource === \"model\"", lines: 8 },
].map((region) => ({ file: patchFile("senpi", NAME), ...region }));
// apply-patch checks hunk line counts, so a dropped statement leaves its "+" line.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "statement-dropped", pattern: /(?<=^\+\t+)(?:if \(.*\) return .*|if \(.*\) stopAgentWake\(ctx\)|if \(.*\) pi\.appendEntry\(.*|policyHeld\.push\(tick\)|session\.awaitingPolicy = true|if \(.*\) turns\.add\(.*\));$/g, replace: () => "" },
	{ name: "refusal-to-allow", pattern: /action: "(?:deny|defer)"/g, replace: () => 'action: "allow"' },
	{ name: "limit-shift", pattern: /turns < AGENT_GOAL_BLOCKED_TURNS/g, replace: () => "turns <= AGENT_GOAL_BLOCKED_TURNS" },
	{ name: "null-tool-widened", pattern: /toolName === null && /g, replace: () => "" },
];
