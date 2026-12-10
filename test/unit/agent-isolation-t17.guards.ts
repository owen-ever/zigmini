import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ApplyPatch from "../../src/engine/apply-patch.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { buildEngineTree, GUARD_TEMPS, LINKED, load, PATCHED, type Modules } from "./agent-isolation-t13.guards.ts";
import { within } from "../contract/question-notifications.harness.ts";

// Guards for plan agent-isolation-review-20261114 todo 17 (goal, todo and schedule wakes of a registered agent admitted against its own
// state). ENGINE_GUARDS import dispatch.js with every candidate patch applied (the todo 13 loader) and drive the t17 decisions without a
// process; the goal and schedule wiring that calls them is covered by the real-engine contract (agent-goal-wake.contract.test.ts).
export { GUARD_TEMPS, load };

const PATCH = "host/omo-check/patches/omo-5.1.79-agent-isolation-t17.patch";
const GOAL = "@code-yeongyu/senpi/dist/core/extensions/builtin/goal";
const LOOP = "@code-yeongyu/senpi/dist/core/extensions/builtin/loop";
const LIFECYCLE = `${GOAL}/direct-input-lifecycle.js`;
const ORIGIN_LINE = "+                        ...(originalOrigin === undefined ? {} : { originalOrigin }),";
const COMMAND_LINE = "+                    await this._extensionRunner.emit({ type: \"command_input\", command: commandName, source: options?.source ?? \"interactive\",";

export const ENGINE_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+export function agentGoverned(session) {" },
	{ file: PATCH, anchor: "+export function agentWakeStopped(entries) {" },
	{ file: PATCH, anchor: "+export function agentWakeReleaseNeeded(entries) {" },
	{ file: PATCH, anchor: "+export function agentWakeAdmission(session, source, wakeId) {" },
	{ file: PATCH, anchor: "+export function agentBlockerKey(reason) {" },
	{ file: PATCH, anchor: "+export function agentGoalBlockedTurns(entries, goalId, reason, turnId) {" },
	{ file: PATCH, anchor: "+export function agentGoalBlockedRefusal(channels, turns) {" },
	// Attempt 2 (verifier F1): the one release decision, its wiring in the direct-input lifecycle, and the input event field it reads.
	{ file: PATCH, anchor: "+export function agentOwnerInput(event) {" },
	{ file: PATCH, anchor: "+        const owner = agentOwnerInput(event);", lines: 4 },
	{ file: PATCH, anchor: "+        if (event.disposition !== \"rejected\" && candidate.owner)", lines: 1 },
	{ file: PATCH, anchor: ORIGIN_LINE, lines: 1 },
	// Attempt 3 (verifier F6/F7): an owner command reaches the same decision through its command_input event.
	{ file: PATCH, anchor: "+    onCommandInput(event, ctx) {" },
	{ file: PATCH, anchor: COMMAND_LINE, lines: 2 },
	// Todo 18 attempt 2 (verifier F-RESTORE): an authority change re-plans a deferred scheduled wake at once.
	{ file: PATCH, anchor: "+export function onAgentAuthorityChange(listener) {" },
	{ file: PATCH, anchor: "+    for (const listener of [...authorityListeners])", lines: 2 },
	// F1-r4: a loop tick names who set its wake (scheduler.js), which picks its admission source; bug 580: a recovery with no wake is "unknown".
	{ file: PATCH, anchor: "+function wakeupSourceOf(entry, recovery = false) {" },
	// F2 R4-r3: loop/index.js judges each tick by that source, holds a tick until the bind, re-dispatches it at the authority change and
	// settles a refused one (ENGINE_GUARDS drive the real extension).
	{ file: PATCH, anchor: "+            const source = tick.wakeupSource === ", lines: 11 },
	{ file: PATCH, anchor: "+        async function settleRefusedTick(active, tick) {" },
	{ file: PATCH, anchor: "+            unsubscribeAuthority = onAgentAuthorityChange(() => {" },
];

type Entry = { type: string; customType?: string; data?: unknown; message?: { role: string } };
type Decision = { action: string; reason?: string } | undefined;
interface EngineT17 {
	requireExternalPermissionAuthority(session: object, constraint: unknown): void;
	registerExternalPermissionAuthority(session: object, authority: unknown): () => void;
	createPolicyPermissionAuthority(policy: unknown): unknown;
	agentGoverned(session: unknown): boolean;
	agentWakeStopped(entries: Entry[]): boolean;
	agentWakeReleaseNeeded(entries: Entry[]): boolean;
	agentWakeAdmission(session: unknown, source: string, wakeId: string): Decision;
	agentBlockerKey(reason: unknown): string;
	agentGoalBlockedTurns(entries: Entry[], goalId: string, reason: string, turnId: string | undefined): number;
	agentGoalBlockedRefusal(channels: string[], turns: number): string | undefined;
	agentOwnerInput(event: unknown): boolean;
	onAgentAuthorityChange(listener: () => void): () => boolean;
}
type Lifecycle = { onInput(event: Record<string, unknown>, ctx: unknown): Promise<void>; onDisposition(event: Record<string, unknown>, ctx: unknown): Promise<void>;
	onCommandInput(event: Record<string, unknown>, ctx: unknown): void };
type Tick = { loopId: string; deliveryId: string; wakeupSource?: string | null };
interface Scheduler {
	getState(): { entries: Record<string, unknown> };
	createFixed(request: Record<string, unknown>): { ok: boolean; loopId: string };
	createDynamic(request: Record<string, unknown>): { ok: boolean; loopId: string };
	onDue(loopId: string, nowMs: number, busy: boolean): { action: string; tick?: Tick };
	onTickSettled(input: { loopId: string; deliveryId: string; outcome: string }): { action: string };
	onScheduleWakeup(request: Record<string, unknown>): { ok: boolean };
	onTurnEndedWithoutSchedule(loopId: string): { action: string };
	restore(nowMs: number): { recoveryTicks: Tick[] };
}
type SchedulerModule = { createLoopScheduler(deps: Record<string, unknown>): Scheduler };
let schedulerModule: Promise<SchedulerModule> | undefined;
/** loop/scheduler.js with every candidate patch applied (t17 included), next to the E2 types.js it imports. */
const scheduler = (m: Modules) => schedulerModule ??= (async () => {
	const applier = await import(join(m.root, "src/engine/apply-patch.ts")) as typeof ApplyPatch;
	const tree = buildEngineTree(m.root, applier, [`${LOOP}/scheduler.js`], [`${LOOP}/types.js`], "node_modules");
	return await import(join(tree, LOOP, "scheduler.js")) as SchedulerModule;
})();
/** A scheduler on a fake clock and timers; `initialState` restores a stored one. */
function loopScheduler(module: SchedulerModule, clock: { now: number }, initialState?: unknown): Scheduler {
	let next = 0;
	const id = (prefix: string) => () => `${prefix}-${++next}`;
	return module.createLoopScheduler({ sessionId: "t17", clock: { now: () => clock.now }, env: {}, timers: { arm() {}, cancel() {}, cancelAll() {} },
		ids: { loopId: id("loop"), wakeupId: id("wakeup"), deliveryId: id("delivery") }, onFire() {}, ...(initialState === undefined ? {} : { initialState }) });
}
type LoopTree = { dispatch: EngineT17 & { AGENT_WAKE_REFUSED_ENTRY: string }; scheduler: SchedulerModule;
	createLoopExtension(deps: Record<string, unknown>): (pi: unknown) => void };
let loopModule: Promise<LoopTree> | undefined;
/** loop/index.js and scheduler.js with every candidate patch applied, beside the candidate dispatch.js they import; the rest is linked to E2. */
const loopExtension = (m: Modules) => loopModule ??= (async () => {
	const applier = await import(join(m.root, "src/engine/apply-patch.ts")) as typeof ApplyPatch;
	const linked = ["command-registration.js", "cron-planner.js", "loopfile.js", "session-hold.js", "status.js", "store.js", "tick-prompt.js", "tools.js", "types.js"]
		.map((file) => `${LOOP}/${file}`);
	const tree = buildEngineTree(m.root, applier, [...PATCHED, `${LOOP}/index.js`, `${LOOP}/scheduler.js`],
		[...LINKED, ...linked, "@code-yeongyu/senpi/dist/core/extensions/notice/index.js", "@code-yeongyu/senpi/dist/config.js"], "node_modules");
	const dispatch = await import(join(tree, "@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/dispatch.js")) as LoopTree["dispatch"];
	const loop = await import(join(tree, LOOP, "index.js")) as { createLoopExtension: LoopTree["createLoopExtension"] };
	return { dispatch, scheduler: await import(join(tree, LOOP, "scheduler.js")) as SchedulerModule, createLoopExtension: loop.createLoopExtension };
})();
/**
 * The loop extension of a managed session (the Hub's constraint; `grants` applies a policy, none leaves it pending), started on `saved`.
 * Records the loops a tick was delivered for (its loop-tick entry, written right before sendUserMessage), the refusal entries and notices.
 * `governed` false starts an ordinary session (main, work, CLI: no Hub constraint).
 */
async function loopSession(tree: LoopTree, clock: { now: number }, saved: unknown, grants?: unknown[], governed = true) {
	const e = tree.dispatch;
	const delivered: string[] = [], refused: Record<string, unknown>[] = [], notices: string[] = [];
	const listeners: (() => void)[] = [];
	const handlers = new Map<string, (event: unknown, ctx: unknown) => Promise<void>>();
	const pi = {
		on: (name: string, handler: (event: unknown, ctx: unknown) => Promise<void>) => { handlers.set(name, handler); },
		registerEntryRenderer() {}, registerTool() {}, registerCommand() {}, getCommands: () => [], getActiveTools: () => [], setActiveTools() {},
		appendEntry: (type: string, data: Record<string, unknown>) => {
			if (type === "loop-tick") delivered.push(String(data.loopId));
			if (type === e.AGENT_WAKE_REFUSED_ENTRY) refused.push(data);
		},
		sendUserMessage: () => { for (const listener of listeners) listener(); },
	};
	const manager = { getSessionId: () => "t17-loop", getSessionFile: () => undefined, getSessionDir: () => "/nonexistent", buildContextEntries: () => [], getBranch: () => [] };
	if (governed) e.requireExternalPermissionAuthority(manager, { role: "agent", agentId: "a", convId: "c" });
	const bind = (applied: unknown[]) => e.registerExternalPermissionAuthority(manager, e.createPolicyPermissionAuthority({ revision: 1, grants: applied, missing: "hold" }));
	if (governed && grants !== undefined) bind(grants);
	const ctx = { sessionManager: manager, cwd: "/nonexistent", ui: { notify: (message: string) => { notices.push(message); }, setStatus() {} },
		isIdle: () => true, hasPendingMessages: () => false };
	let next = 0;
	const id = (prefix: string) => () => `${prefix}-r-${++next}`;
	tree.createLoopExtension({ clock: { now: () => clock.now }, timers: () => ({ arm() {}, cancel() {}, cancelAll() {} }),
		ids: { loopId: id("loop"), wakeupId: id("wakeup"), deliveryId: id("delivery") }, storeRef: () => ({ baseDir: "/nonexistent", sessionId: "t17-loop" }),
		readState: async () => structuredClone(saved), writeState: async () => {}, resolveLoopFile: async () => ({ found: false }) })(pi);
	await handlers.get("session_start")!({}, ctx);
	/** Resolves once `count` ticks were delivered in all. */
	const deliveredCount = (count: number) => new Promise<void>((resolve) => {
		const check = () => { if (delivered.length >= count) resolve(); };
		listeners.push(check);
		check();
	});
	return { delivered, refused, notices, bind, deliveredCount, shutdown: () => handlers.get("session_shutdown")!({}, ctx) };
}
const dueTick = (s: Scheduler, loopId: string, now: number): Tick => {
	const decision = s.onDue(loopId, now, false);
	strictEqual(decision.action, "dispatch");
	return decision.tick!;
};
let lifecycleModule: Promise<{ GoalDirectInputLifecycle: new (deps: unknown) => Lifecycle }> | undefined;
/** direct-input-lifecycle.js with every candidate patch applied (t17 included), next to the candidate dispatch.js and the E2 files it imports. */
const lifecycle = (m: Modules) => lifecycleModule ??= (async () => {
	const applier = await import(join(m.root, "src/engine/apply-patch.ts")) as typeof ApplyPatch;
	const tree = buildEngineTree(m.root, applier, [...PATCHED, LIFECYCLE], [...LINKED, `${GOAL}/continuation-recovery.js`, `${GOAL}/store.js`], "node_modules");
	return await import(join(tree, LIFECYCLE)) as { GoalDirectInputLifecycle: new (deps: unknown) => Lifecycle };
})();
/** The releases (onUserInput) of a lifecycle for one command_input event (attempt 3). */
async function commandReleases(m: Modules, event: Record<string, unknown>): Promise<number> {
	const { GoalDirectInputLifecycle } = await lifecycle(m);
	let released = 0;
	const life = new GoalDirectInputLifecycle({ monitor: { holdDirectInput() {}, resolveDirectInput() {} }, goalStoreRef: () => ({ baseDir: "/nonexistent", threadId: "t17" }),
		beginAgentGoalAccounting() {}, refreshGoalUi() {}, onUserInput: () => { released += 1; } });
	life.onCommandInput({ type: "command_input", command: "goal", ...event }, {});
	return released;
}
/** The inputs a lifecycle released (onUserInput) for one input event and its disposition; its goal store is an empty temp folder. */
async function releases(m: Modules, input: Record<string, unknown>, disposition: string): Promise<number> {
	const { GoalDirectInputLifecycle } = await lifecycle(m);
	const store = mkdtempSync(join(tmpdir(), "zgw-t17-goal-"));
	GUARD_TEMPS.push(store);
	let released = 0;
	const life = new GoalDirectInputLifecycle({ monitor: { holdDirectInput() {}, resolveDirectInput() {} }, goalStoreRef: () => ({ baseDir: store, threadId: "t17" }),
		beginAgentGoalAccounting() {}, refreshGoalUi() {}, onUserInput: () => { released += 1; } });
	await life.onInput({ inputId: "i1", text: "x", ...input }, {});
	await life.onDisposition({ inputId: "i1", disposition }, {});
	return released;
}

const engine = async (m: Modules) => await m.engine() as unknown as EngineT17;
const stop: Entry = { type: "custom", customType: "agent-wake-stop", data: {} };
const release: Entry = { type: "custom", customType: "agent-wake-release", data: {} };
const user: Entry = { type: "message", message: { role: "user" } };
const deadline: Entry = { type: "custom", customType: "deadline-stop", data: { kind: "inactivity", limitMs: 60_000, elapsedMs: 61_000 } };
const audit = (goalId: string, reason: string, turnId?: string): Entry =>
	({ type: "custom", customType: "agent-goal-blocked-audit", data: { goalId, reason, ...(turnId === undefined ? {} : { turnId }), channels: [] } });
/** A managed session (the Hub's constraint) whose branch is `entries`; `grants` applies a policy, none leaves it pending. */
function session(e: EngineT17, entries: () => Entry[], grants?: unknown[]) {
	const value = { getBranch: entries };
	e.requireExternalPermissionAuthority(value, { role: "agent", agentId: "a", convId: "c" });
	const retire = grants === undefined ? () => {} : e.registerExternalPermissionAuthority(value, e.createPolicyPermissionAuthority({ revision: 1, grants, missing: "hold" }));
	return { value, retire };
}

export const ENGINE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "T17 engine: an ordinary session is not governed and its wakes are not judged", run: async (m) => {
		const e = await engine(m);
		const plain = { getBranch: () => [stop, deadline] };
		strictEqual(e.agentGoverned(plain), false);
		strictEqual(e.agentWakeAdmission(plain, "goal", "g1"), undefined);
		strictEqual(e.agentWakeAdmission(undefined, "schedule", "s1"), undefined);
	} },
	{ name: "T17 engine: a governed wake defers while the policy is pending, needs the grant of the tool that set it up, and refuses a retired authority", run: async (m) => {
		const e = await engine(m);
		const pending = session(e, () => []);
		strictEqual(e.agentGoverned(pending.value), true);
		deepStrictEqual(e.agentWakeAdmission(pending.value, "goal", "g1"), { action: "defer", reason: "agent_authority_pending" });
		const granted = session(e, () => [], [{ toolName: "create_goal" }]);
		deepStrictEqual(e.agentWakeAdmission(granted.value, "goal", "g1"), { action: "allow" });
		deepStrictEqual(e.agentWakeAdmission(granted.value, "schedule", "s1"), { action: "deny", reason: "agent_wake_not_granted:no_grant" });
		deepStrictEqual(e.agentWakeAdmission(granted.value, "wakeup", "l1"), { action: "deny", reason: "agent_wake_source_unknown" });
		deepStrictEqual(e.agentWakeAdmission(granted.value, "toString", "l1"), { action: "deny", reason: "agent_wake_source_unknown" });
		const scheduled = session(e, () => [], [{ toolName: "schedule_prompt" }]);
		deepStrictEqual(e.agentWakeAdmission(scheduled.value, "schedule", "s1"), { action: "allow" });
		scheduled.retire();
		deepStrictEqual(e.agentWakeAdmission(scheduled.value, "schedule", "s1"), { action: "deny", reason: "agent_wake_not_granted:agent_authority_retired" });
	} },
	{ name: "T17 engine (F1-r4): a loop tick the agent's schedule_wakeup set needs that grant; a tick of the owner's own loop needs only the bind", run: async (m) => {
		const e = await engine(m);
		const pending = session(e, () => []);
		deepStrictEqual(e.agentWakeAdmission(pending.value, "loop", "l1:d1"), { action: "defer", reason: "agent_authority_pending" });
		deepStrictEqual(e.agentWakeAdmission(pending.value, "loop_wakeup", "l1:d1"), { action: "defer", reason: "agent_authority_pending" });
		const granted = session(e, () => [], [{ toolName: "schedule_wakeup" }]);
		deepStrictEqual(e.agentWakeAdmission(granted.value, "loop_wakeup", "l1:d1"), { action: "allow" });
		deepStrictEqual(e.agentWakeAdmission(granted.value, "loop", "l1:d1"), { action: "allow" });
		const other = session(e, () => [], [{ toolName: "create_goal" }]);
		deepStrictEqual(e.agentWakeAdmission(other.value, "loop_wakeup", "l1:d1"), { action: "deny", reason: "agent_wake_not_granted:no_grant" });
		deepStrictEqual(e.agentWakeAdmission(other.value, "loop", "l1:d1"), { action: "allow" });
		const none = session(e, () => [], []);
		deepStrictEqual(e.agentWakeAdmission(none.value, "loop", "l1:d1"), { action: "allow" });
		let branch: Entry[] = [stop];
		const stopped = session(e, () => branch, [{ toolName: "schedule_wakeup" }]);
		deepStrictEqual(e.agentWakeAdmission(stopped.value, "loop", "l1:d1"), { action: "deny", reason: "agent_wake_stopped_by_user" });
		deepStrictEqual(e.agentWakeAdmission(stopped.value, "loop_wakeup", "l1:d1"), { action: "deny", reason: "agent_wake_stopped_by_user" });
		branch = [user, deadline];
		deepStrictEqual(e.agentWakeAdmission(stopped.value, "loop", "l1:d1"), { action: "deny", reason: "agent_wake_deadline_stop" });
		branch = [stop, release];
		deepStrictEqual(e.agentWakeAdmission(stopped.value, "loop", "l1:d1"), { action: "allow" });
		none.retire();
		deepStrictEqual(e.agentWakeAdmission(none.value, "loop", "l1:d1"), { action: "deny", reason: "agent_wake_not_granted:agent_authority_retired" });
		const plain = { getBranch: () => [stop] };
		strictEqual(e.agentWakeAdmission(plain, "loop", "l1:d1"), undefined);
		strictEqual(e.agentWakeAdmission(plain, "loop_wakeup", "l1:d1"), undefined);
	} },
	{ name: "T17 engine (F1-r4, bug 580): a loop tick names who set its wake: the agent's schedule_wakeup, the keepalive, nobody (fixed, first) or unknown (a dynamic crash remnant)", run: async (m) => {
		const module = await scheduler(m);
		const clock = { now: 1_000_000 };
		const s = loopScheduler(module, clock);
		const fixed = s.createFixed({ originalArgs: "1m x", reentryPrompt: "/loop 1m x", payload: { type: "prompt", prompt: "x" }, requestedInterval: { value: 1, unit: "m", raw: "1m" },
			effectiveInterval: { value: 1, unit: "m" }, cronExpression: "*/1 * * * *", intervalMs: 60_000 });
		strictEqual(dueTick(s, fixed.loopId, clock.now).wakeupSource, null);
		const dynamic = s.createDynamic({ originalArgs: "y", reentryPrompt: "/loop y", payload: { type: "prompt", prompt: "y" } });
		const first = dueTick(s, dynamic.loopId, clock.now);
		strictEqual(first.wakeupSource, null);
		strictEqual(s.onTickSettled({ loopId: dynamic.loopId, deliveryId: first.deliveryId, outcome: "completed" }).action, "idle");
		strictEqual(s.onScheduleWakeup({ loopId: dynamic.loopId, delaySeconds: 60, requestedDelaySeconds: 60, reason: "r", prompt: "p", noop: false }).ok, true);
		clock.now += 60_000;
		const woken = dueTick(s, dynamic.loopId, clock.now);
		strictEqual(woken.wakeupSource, "model");
		s.onTickSettled({ loopId: dynamic.loopId, deliveryId: woken.deliveryId, outcome: "completed" });
		strictEqual(s.onTurnEndedWithoutSchedule(dynamic.loopId).action, "keepalive_armed");
		clock.now += 1_200_000;
		strictEqual(dueTick(s, dynamic.loopId, clock.now).wakeupSource, "keepalive");
		const stored = loopScheduler(module, clock);
		const later = stored.createDynamic({ originalArgs: "z", reentryPrompt: "/loop z", payload: { type: "prompt", prompt: "z" } });
		const start = dueTick(stored, later.loopId, clock.now);
		stored.onTickSettled({ loopId: later.loopId, deliveryId: start.deliveryId, outcome: "completed" });
		stored.onScheduleWakeup({ loopId: later.loopId, delaySeconds: 60, requestedDelaySeconds: 60, reason: "r", prompt: "p", noop: false });
		const saved = structuredClone(stored.getState());
		clock.now += 120_000;
		deepStrictEqual(loopScheduler(module, clock, saved).restore(clock.now).recoveryTicks.map((tick) => tick.wakeupSource), ["model"]);
		const remnant = structuredClone(stored.getState()) as { entries: Record<string, Record<string, unknown>> };
		remnant.entries[later.loopId] = { ...remnant.entries[later.loopId], phase: "running", pendingWakeup: null };
		deepStrictEqual(loopScheduler(module, clock, remnant).restore(clock.now).recoveryTicks.map((tick) => tick.wakeupSource), ["unknown"]);
		const queued = structuredClone(remnant);
		queued.entries[later.loopId] = { ...queued.entries[later.loopId], phase: "queued" };
		deepStrictEqual(loopScheduler(module, clock, queued).restore(clock.now).recoveryTicks.map((tick) => tick.wakeupSource), ["unknown"]);
		// A fixed loop's remnant is the owner's own schedule: its source is known.
		const owner = loopScheduler(module, clock);
		const fixedLoop = owner.createFixed({ originalArgs: "1m f", reentryPrompt: "/loop 1m f", payload: { type: "prompt", prompt: "f" }, requestedInterval: { value: 1, unit: "m", raw: "1m" },
			effectiveInterval: { value: 1, unit: "m" }, cronExpression: "*/1 * * * *", intervalMs: 60_000 });
		dueTick(owner, fixedLoop.loopId, clock.now);
		deepStrictEqual(loopScheduler(module, clock, structuredClone(owner.getState())).restore(clock.now).recoveryTicks.map((tick) => tick.wakeupSource), [null]);
	} },
	{ name: "T17 engine: a user stop refuses every wake until the user's release; a deadline stop refuses until the user's next message; an unreadable branch refuses", run: async (m) => {
		const e = await engine(m);
		let branch: Entry[] = [stop];
		const agent = session(e, () => branch, [{ toolName: "create_goal" }, { toolName: "schedule_prompt" }]);
		deepStrictEqual(e.agentWakeAdmission(agent.value, "schedule", "s1"), { action: "deny", reason: "agent_wake_stopped_by_user" });
		deepStrictEqual(e.agentWakeAdmission(agent.value, "goal", "g1"), { action: "deny", reason: "agent_wake_stopped_by_user" });
		branch = [stop, release];
		deepStrictEqual(e.agentWakeAdmission(agent.value, "goal", "g1"), { action: "allow" });
		branch = [user, deadline];
		deepStrictEqual(e.agentWakeAdmission(agent.value, "goal", "g1"), { action: "deny", reason: "agent_wake_deadline_stop" });
		branch = [deadline, user];
		deepStrictEqual(e.agentWakeAdmission(agent.value, "goal", "g1"), { action: "allow" });
		const broken = session(e, () => { throw new Error("gone"); }, [{ toolName: "create_goal" }]);
		deepStrictEqual(e.agentWakeAdmission(broken.value, "goal", "g1"), { action: "deny", reason: "agent_wake_state_unreadable" });
	} },
	{ name: "T17 engine: the latest stop or release marker decides the stop, and a release is written only when a stop or an audit stands", run: async (m) => {
		const e = await engine(m);
		strictEqual(e.agentWakeStopped([]), false);
		strictEqual(e.agentWakeStopped([stop, user]), true);
		strictEqual(e.agentWakeStopped([release, stop]), true);
		strictEqual(e.agentWakeStopped([stop, release, user]), false);
		strictEqual(e.agentWakeReleaseNeeded([]), false);
		strictEqual(e.agentWakeReleaseNeeded([stop]), true);
		strictEqual(e.agentWakeReleaseNeeded([audit("g", "r", "t1"), user]), true);
		strictEqual(e.agentWakeReleaseNeeded([stop, release]), false);
		strictEqual(e.agentWakeReleaseNeeded([release, user, deadline]), false);
	} },
	{ name: "T17 engine: the same blocker is compared without case or spacing differences", run: async (m) => {
		const e = await engine(m);
		strictEqual(e.agentBlockerKey("  Waits on  the\tKEY "), "waits on the key");
		strictEqual(e.agentBlockerKey(undefined), "");
	} },
	{ name: "T17 engine: goal turns count distinct turns of the same goal and blocker back to the user's release, the current turn included", run: async (m) => {
		const e = await engine(m);
		strictEqual(e.agentGoalBlockedTurns([], "g", "R", undefined), 0);
		strictEqual(e.agentGoalBlockedTurns([], "g", "R", "t9"), 1);
		const two = [audit("g", "r", "t1"), user, audit("g", "r", "t2"), audit("g", "r", "t2")];
		strictEqual(e.agentGoalBlockedTurns(two, "g", " R ", undefined), 2);
		strictEqual(e.agentGoalBlockedTurns(two, "g", "r", "t3"), 3);
		strictEqual(e.agentGoalBlockedTurns(two, "g", "r", "t2"), 2);
		strictEqual(e.agentGoalBlockedTurns([audit("g", "r", "t1"), release, audit("g", "r", "t2")], "g", "r", "t3"), 2);
		strictEqual(e.agentGoalBlockedTurns([audit("g", "r", "t1"), audit("g", "other", "t2")], "g", "r", "t3"), 1);
		strictEqual(e.agentGoalBlockedTurns([audit("old", "r", "t1"), audit("g", "r", "t2")], "g", "r", "t3"), 2);
		strictEqual(e.agentGoalBlockedTurns([audit("g", "r"), audit("g", "r", "t1")], "g", "r", undefined), 1);
	} },
	{ name: "T17 engine (F1): only the gateway's original-input receipt of a person is the owner speaking; any other or no origin is not", run: async (m) => {
		const e = await engine(m);
		strictEqual(e.agentOwnerInput({ originalOrigin: "human" }), true);
		strictEqual(e.agentOwnerInput({ source: "rpc", originalOrigin: "human" }), true);
		strictEqual(e.agentOwnerInput({ source: "extension", originalOrigin: "human" }), false);
		strictEqual(e.agentOwnerInput({ originalOrigin: "work" }), false);
		strictEqual(e.agentOwnerInput({ source: "rpc" }), false);
		strictEqual(e.agentOwnerInput(undefined), false);
	} },
	{ name: "T17 wiring (F1): the direct-input lifecycle releases for the owner's own admitted message only, not a peer's request, a rejected or an extension input", run: async (m) => {
		strictEqual(await releases(m, { source: "rpc", originalOrigin: "human" }, "started"), 1);
		strictEqual(await releases(m, { source: "rpc", originalOrigin: "human" }, "queued"), 1);
		strictEqual(await releases(m, { source: "rpc" }, "started"), 0);
		strictEqual(await releases(m, { source: "rpc", originalOrigin: "work" }, "queued"), 0);
		strictEqual(await releases(m, { source: "rpc", originalOrigin: "human" }, "rejected"), 0);
		strictEqual(await releases(m, { source: "extension", originalOrigin: "human" }, "started"), 0);
	} },
	{ name: "T17 wiring (F6/F7): an owner command releases through the same decision; a peer's, an extension's or an unknown-origin command does not", run: async (m) => {
		strictEqual(await commandReleases(m, { source: "rpc", originalOrigin: "human" }), 1);
		strictEqual(await commandReleases(m, { source: "rpc" }), 0);
		strictEqual(await commandReleases(m, { source: "rpc", originalOrigin: "delegated" }), 0);
		strictEqual(await commandReleases(m, { source: "extension", originalOrigin: "human" }), 0);
	} },
	{ name: "T17 wiring (F6/F7): the command_input event carries the command's source and the receipt's origin only when the input has one", run: async (m) => {
		const lines = readFileSync(join(m.root, PATCH), "utf8").split("\n");
		const at = lines.indexOf(COMMAND_LINE);
		ok(at >= 0, "command_input lines missing from the t17 patch");
		const body = `${lines[at]!.slice(1)}\n${lines[at + 1]!.slice(1)}`.replace("await this._extensionRunner.emit(", "return (");
		const event = new Function("commandName", "options", body) as (name: string, options: unknown) => Record<string, unknown>;
		deepStrictEqual(event("goal", { source: "rpc", originalInput: { origin: "human" } }), { type: "command_input", command: "goal", source: "rpc", originalOrigin: "human" });
		deepStrictEqual(event("goal", { source: "rpc" }), { type: "command_input", command: "goal", source: "rpc" });
		deepStrictEqual(event("goal", undefined), { type: "command_input", command: "goal", source: "interactive" });
	} },
	{ name: "T17 wiring (F1): the input event carries the receipt's origin only when the input has one", run: async (m) => {
		const line = readFileSync(join(m.root, PATCH), "utf8").split("\n").find((text) => text === ORIGIN_LINE);
		ok(line !== undefined, "origin line missing from the t17 patch");
		const event = new Function("originalOrigin", `return { ${line.slice(1).trim()} };`) as (origin: unknown) => Record<string, unknown>;
		deepStrictEqual(event("human"), { originalOrigin: "human" });
		deepStrictEqual(event(undefined), {});
		strictEqual(Object.hasOwn(event(undefined), "originalOrigin"), false);
	} },
	{ name: "T17 engine: blocked is refused while a channel is live, then before three goal turns, and allowed at three", run: async (m) => {
		const e = await engine(m);
		const live = e.agentGoalBlockedRefusal(["terminal-monitors", "scheduled prompt sch_1"], 5);
		ok(live?.startsWith("agent_goal_blocked_live_channel: terminal-monitors, scheduled prompt sch_1 "), String(live));
		const early = e.agentGoalBlockedRefusal([], 2);
		ok(early?.startsWith("agent_goal_blocked_too_early: the same blocker has lasted 2 of 3 goal turns"), String(early));
		strictEqual(e.agentGoalBlockedRefusal([], 3), undefined);
		strictEqual(e.agentGoalBlockedRefusal([], 4), undefined);
	} },
	{ name: "T17 engine (F2 R4-r3): the loop extension admits a tick by who set its wake: the agent's schedule_wakeup needs that grant, the owner's loop only the bind, and a held tick runs once the bind applies", run: async (m) => {
		const tree = await loopExtension(m);
		// Given: two stored states, each re-delivered as one tick at restore: an agent-set wake (schedule_wakeup, overdue) and a running
		// tick of the owner's fixed loop (a crash remnant of the owner's own schedule).
		const clock = { now: 1_000_000 };
		const a = loopScheduler(tree.scheduler, clock);
		const wake = a.createDynamic({ originalArgs: "w", reentryPrompt: "/loop w", payload: { type: "prompt", prompt: "w" } });
		const first = dueTick(a, wake.loopId, clock.now);
		a.onTickSettled({ loopId: wake.loopId, deliveryId: first.deliveryId, outcome: "completed" });
		strictEqual(a.onScheduleWakeup({ loopId: wake.loopId, delaySeconds: 60, requestedDelaySeconds: 60, reason: "r", prompt: "p", noop: false }).ok, true);
		const b = loopScheduler(tree.scheduler, clock);
		const owner = b.createFixed({ originalArgs: "1m o", reentryPrompt: "/loop 1m o", payload: { type: "prompt", prompt: "o" }, requestedInterval: { value: 1, unit: "m", raw: "1m" },
			effectiveInterval: { value: 1, unit: "m" }, cronExpression: "*/1 * * * *", intervalMs: 60_000 });
		dueTick(b, owner.loopId, clock.now);
		const states = [structuredClone(a.getState()), structuredClone(b.getState())];
		clock.now += 120_000;
		deepStrictEqual(states.map((saved) => loopScheduler(tree.scheduler, clock, structuredClone(saved)).restore(clock.now).recoveryTicks.map((tick) => tick.wakeupSource)),
			[["model"], [null]]);
		const sessions = async (grants?: unknown[]) => Promise.all(states.map((saved) => loopSession(tree, clock, saved, grants)));
		const shut = async (both: Awaited<ReturnType<typeof sessions>>) => { for (const one of both) await one.shutdown(); };
		// When the policy grants no schedule_wakeup: the agent's wake is refused with its source, and the owner's tick is delivered.
		const none = await sessions([]);
		try {
			deepStrictEqual(none.map((one) => one.delivered), [[], [owner.loopId]]);
			deepStrictEqual(none.map((one) => one.refused.map((data) => [data.source, data.id, data.action, data.reason])),
				[[["loop_wakeup", wake.loopId, "deny", "agent_wake_not_granted:no_grant"]], []]);
			deepStrictEqual(none.map((one) => one.notices), [[], []]);
		} finally { await shut(none); }
		// When it grants schedule_wakeup: both are delivered, nothing is refused.
		const granted = await sessions([{ toolName: "schedule_wakeup" }]);
		try {
			deepStrictEqual(granted.map((one) => [one.delivered, one.refused, one.notices]), [[[wake.loopId], [], []], [[owner.loopId], [], []]]);
		} finally { await shut(granted); }
		// When the policy is still pending: both wait, and the bind's authority change delivers each once.
		const pending = await sessions();
		try {
			deepStrictEqual(pending.map((one) => [one.delivered, one.refused]), [[[], []], [[], []]]);
			for (const one of pending) one.bind([{ toolName: "schedule_wakeup" }]);
			await within(Promise.all(pending.map((one) => one.deliveredCount(1))), "held loop ticks delivered after the bind", 5_000);
			deepStrictEqual(pending.map((one) => [one.delivered, one.refused, one.notices]), [[[wake.loopId], [], []], [[owner.loopId], [], []]]);
		} finally { await shut(pending); }
	} },
	{ name: "T17 engine (bug 580): a dynamic loop's crash remnant (its source unknown) is sent only under the schedule_wakeup grant; refused, it is recorded; an ungoverned session's remnant runs", run: async (m) => {
		const tree = await loopExtension(m);
		// Given: the agent's schedule_wakeup wake was in flight when the host stopped. Its delivery used the wake, so the stored loop no
		// longer says who set it.
		const clock = { now: 1_000_000 };
		const s = loopScheduler(tree.scheduler, clock);
		const loop = s.createDynamic({ originalArgs: "u", reentryPrompt: "/loop u", payload: { type: "prompt", prompt: "u" } });
		const first = dueTick(s, loop.loopId, clock.now);
		s.onTickSettled({ loopId: loop.loopId, deliveryId: first.deliveryId, outcome: "completed" });
		strictEqual(s.onScheduleWakeup({ loopId: loop.loopId, delaySeconds: 60, requestedDelaySeconds: 60, reason: "r", prompt: "p", noop: false }).ok, true);
		clock.now += 60_000;
		strictEqual(dueTick(s, loop.loopId, clock.now).wakeupSource, "model");
		const saved = structuredClone(s.getState());
		clock.now += 120_000;
		// When the policy grants no schedule_wakeup: nothing is sent, and the refusal is recorded with the unknown source.
		const none = await loopSession(tree, clock, saved, []);
		try {
			deepStrictEqual([none.delivered, none.refused.map((data) => [data.source, data.wakeupSource, data.id, data.action, data.reason]), none.notices],
				[[], [["loop_wakeup", "unknown", loop.loopId, "deny", "agent_wake_not_granted:no_grant"]], []]);
		} finally { await none.shutdown(); }
		// When it grants schedule_wakeup: the remnant is sent once.
		const granted = await loopSession(tree, clock, saved, [{ toolName: "schedule_wakeup" }]);
		try {
			deepStrictEqual([granted.delivered, granted.refused, granted.notices], [[loop.loopId], [], []]);
		} finally { await granted.shutdown(); }
		// An ordinary session (main, work, CLI) is not judged: its remnant is sent as before.
		const plain = await loopSession(tree, clock, saved, undefined, false);
		try {
			deepStrictEqual([plain.delivered, plain.refused, plain.notices], [[loop.loopId], [], []]);
		} finally { await plain.shutdown(); }
	} },
	{ name: "T17 engine (todo 18 F-RESTORE): every authority registration and retirement calls each listener once; an unsubscribed one hears nothing", run: async (m) => {
		const e = await engine(m);
		let heard = 0;
		const off = e.onAgentAuthorityChange(() => { heard += 1; });
		const session = {};
		const retire = e.registerExternalPermissionAuthority(session, { describe: () => ({}), request: () => undefined, checkStart: () => ({ action: "allow" }), settle: () => undefined });
		strictEqual(heard, 1);
		retire();
		strictEqual(heard, 2);
		strictEqual(off(), true);
		e.registerExternalPermissionAuthority({}, { describe: () => ({}), request: () => undefined, checkStart: () => ({ action: "allow" }), settle: () => undefined });
		strictEqual(heard, 2);
	} },
];
