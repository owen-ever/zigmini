import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { upstreamSource } from "../fixtures/engine-source.ts";
import type { Guard } from "../fixtures/mutation.ts";
import {
	AT, childRecord, children, type Children, expired, type Loose, ManualClock, type Outcome, type Owner, PARENT, revivals, type Revivals, within,
} from "../fixtures/engine-source-workflow-children.ts";

// How OMO 5.1.188 treats the children of a workflow (DAG) run around an engine restart. The operator accepted this
// behavior (2026-12-23), so these guards run on the unmodified upstream source; they replace the guards of the dropped
// child-no-self-restart patch. A child the lifecycle could not bring back (failure_kind suspended_unresumable) is an
// infrastructure failure (dag/infrastructure-retry.ts:22-47). Its node is reset and started again as a new child, at most
// MAX_INFRASTRUCTURE_RETRIES = 2 times per node (infrastructure-retry.ts:8). The count is the number of dag.node.retried
// events with `automatic` in the run's store (infrastructure-retry.ts:64-74), so a new scheduler and a new recovery go on
// from it. The first run of the node is not counted.
//
// The guards run the real scheduler, recovery, journal and file store. Only the task manager and the lifecycle's revival
// answer are stand-ins (test/fixtures/engine-source-workflow-children.ts). No model and no network. A scheduler a guard
// builds gets a manual retry clock (options.scheduleRetry, options.now). A scheduler recovery builds gets `now` only
// (recovery-install.ts:64-77), so a backoff that starts in a recovered host runs on the engine's own timer (1 s, then 2 s,
// infrastructure-retry.ts:102 and 130-133). The guards that need such a backoff wait for its effect, never for a time.
const DAG = "packages/senpi-task/src/dag";
const WAKE = "packages/omo-senpi/src/components/task/dag-wake.ts";

type Fn = (...args: unknown[]) => unknown;
export interface Modules {
	readonly compileDag: Fn;
	readonly createDagFileStore: Fn;
	readonly createDagManager: Fn;
	readonly createDagScheduler: Fn;
	readonly createDagRecovery: Fn;
	readonly createDagRunReservations: Fn;
	/** What the parent session is told when a run ends (omo-senpi, fed by dag-runtime.ts:424-451). */
	readonly createDagWake: Fn;
}

export async function load(): Promise<Modules> {
	const { tree } = upstreamSource("omo");
	const from = async (path: string, name: string): Promise<Fn> => {
		const value = (await import(join(tree, path)) as Loose)[name];
		if (typeof value !== "function") throw new Error(`engine_source_export_missing:${name}`);
		return value as Fn;
	};
	return {
		compileDag: await from(`${DAG}/graph.ts`, "compileDag"),
		createDagFileStore: await from(`${DAG}/store.ts`, "createDagFileStore"),
		createDagManager: await from(`${DAG}/manager.ts`, "createDagManager"),
		createDagScheduler: await from(`${DAG}/scheduler.ts`, "createDagScheduler"),
		createDagRecovery: await from(`${DAG}/recovery.ts`, "createDagRecovery"),
		createDagRunReservations: await from(`${DAG}/run-reservations.ts`, "createDagRunReservations"),
		createDagWake: await from(WAKE, "createDagWake"),
	};
}

type NodeError = { readonly code: string; readonly message: string; readonly nodeId?: string };
interface RunNode { readonly id: string; readonly state: string; readonly error?: NodeError }
interface Run { readonly runId: string; readonly status: string; readonly parentSessionId: string; readonly nodes: readonly RunNode[] }
interface RunEvent extends Loose {
	readonly type: string;
	readonly seq: number;
	readonly nodeId?: string;
	readonly execAttempt?: number;
	readonly promptChanged?: boolean;
	readonly automatic?: { readonly attempt: number; readonly failureKind: string; readonly delayMs: number };
	readonly error?: NodeError;
	readonly counts?: Loose;
}
interface Store {
	writeCheckpoint(runId: string, record: object): void;
	readCheckpoint(runId: string): Run | null;
	readEvents(runId: string, since: number, options: { readonly limit: number }): { readonly events: readonly RunEvent[] };
}
interface Scheduler {
	run(): Promise<Run>;
	suspend(): Promise<void>;
	retryNode(runId: string, nodeIds?: readonly string[]): { readonly scheduler: Scheduler; readonly run: Promise<Run> };
}
interface Installed { readonly settled: Promise<{ readonly record?: Run }>; release(): void }
interface Recovered { readonly outcomes: readonly { readonly runId: string; readonly kind: string }[]; readonly installed: readonly Installed[] }
interface World { readonly store: Store; readonly children: Children; readonly revivals: Revivals }

const DEFINITION = {
	key: "workflow-restart",
	name: "workflow restart",
	nodes: [{ id: "cut", prompt: "first prompt", category: "quick" }, { id: "after", prompt: "then this", category: "quick", dependsOn: ["cut"] }],
};
const RUN = "run-workflow-restart";
const CUT = "st_cut_child";
const DEAD_HOST = 9001;
const OTHER = "other-session";

async function inWorld(m: Modules, script: Readonly<Record<string, readonly Outcome[]>>, run: (world: World) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-workflow-restart-"));
	try {
		const store = m.createDagFileStore({ project_dir: dir, task: { state_dir: join(dir, "tasks") } }) as Store;
		await run({ store, children: children(script), revivals: revivals() });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

interface Host { readonly runId: string; readonly scheduler: Scheduler; readonly running: Promise<Run> }

/** A run started in a live session, as the workflow tool starts it, on a scheduler with the manual retry clock. */
async function startRun(m: Modules, world: World, clock: ManualClock): Promise<Host> {
	const manager = m.createDagManager({ store: world.store }) as {
		start(input: Loose): Promise<{ readonly snapshot: Run }>;
		record(runId: string, parentSessionId: string): Run;
	};
	const { snapshot } = await manager.start({ definition: DEFINITION, parentSessionId: PARENT, rootSessionId: PARENT });
	const scheduler = m.createDagScheduler({
		store: world.store, taskManager: world.children.manager, initialRecord: manager.record(snapshot.runId, PARENT),
		reservations: m.createDagRunReservations(), scheduleRetry: clock.schedule, now: clock.now, hostPid: process.pid, isProcessAlive: () => false,
	}) as Scheduler;
	return { runId: snapshot.runId, scheduler, running: scheduler.run() };
}

/** The host stops without its shutdown pause: its scheduler retires and the run record stays `running`. */
async function crash(host: Host): Promise<void> {
	await host.scheduler.suspend();
	await within("the stopped host's frontier", host.running);
}

/** The next host's session start: the real recovery over the same store, as dag-runtime.ts:482-488 runs it. */
async function restart(
	m: Modules,
	world: World,
	options: { readonly session?: string; readonly forkSource?: string; readonly now?: () => number; readonly heldHere?: boolean } = {},
): Promise<Recovered> {
	const recovery = m.createDagRecovery({
		store: world.store, taskManager: world.children.manager, hostPid: process.pid, isProcessAlive: () => false,
		isRunHeldInProcess: () => options.heldHere === true, pendingRevivals: world.revivals.port,
		...(options.now === undefined ? {} : { now: options.now }),
	}) as { installPausedRuns(session: string, adopt: (run: Installed) => void, forkSource?: string): Promise<Recovered["outcomes"]> };
	const installed: Installed[] = [];
	const adopt = (run: Installed): void => {
		installed.push(run);
		run.release();
	};
	const outcomes = await within("the recovery", recovery.installPausedRuns(options.session ?? PARENT, adopt, options.forkSource));
	return { outcomes, installed };
}

async function settled(recovered: Recovered): Promise<Run> {
	strictEqual(recovered.installed.length, 1, "the recovery takes the run up");
	const { record } = await within("the end of the run", recovered.installed[0]!.settled);
	ok(record !== undefined, "the recovered run settles with a record");
	return record;
}

/** A run as a stopped host left it: `cut` with its child CUT (fields `cut`), `after` pending behind it. */
function seedRun(m: Modules, world: World, seed: { readonly status: "running" | "paused"; readonly cut: Loose; readonly cutNode?: Loose; readonly execAttempt?: number }): void {
	const compiled = m.compileDag(DEFINITION, { at: AT }) as Loose & { readonly ok: boolean; readonly nodes: readonly { readonly id: string }[] };
	ok(compiled.ok, "the fixture run compiles");
	const attempt = seed.execAttempt === undefined ? {} : { execAttempt: seed.execAttempt };
	const cutNode = { state: "running", taskId: CUT, attempt: 1, ...attempt, ...seed.cutNode };
	world.store.writeCheckpoint(RUN, {
		schemaVersion: 1, checkpointSeq: 0, runId: RUN, runKey: DEFINITION.key, name: DEFINITION.name, parentSessionId: PARENT, rootSessionId: PARENT,
		definitionFingerprint: "fixture", definition: { ...DEFINITION, nodes: DEFINITION.nodes.map((node) => ({ ...node, effectivePrompt: node.prompt })) },
		status: seed.status, generation: 1, createdAt: AT, updatedAt: AT,
		...(seed.status === "running" ? { leaseHolderPid: DEAD_HOST } : { previousLeaseHolderPid: DEAD_HOST }),
		nodes: compiled.nodes.map((node) => ({ ...node, ...(node.id === "cut" ? cutNode : { state: "pending" }) })),
		edges: compiled.edges, waves: compiled.waves, criticalPath: compiled.criticalPath, bottlenecks: compiled.bottlenecks, diagnostics: compiled.diagnostics,
	});
	const owner: Owner = { kind: "dag", runId: RUN, nodeId: "cut", execAttempt: seed.execAttempt ?? 0, fingerprint: "fixture" };
	world.children.seed(childRecord(CUT, owner, seed.cut));
}

const nodeStates = (run: Run): readonly string[] => run.nodes.map((node) => [node.id, node.state, node.error?.code].filter(Boolean).join(":"));
const runEvents = (world: World, runId: string): readonly RunEvent[] => world.store.readEvents(runId, 0, { limit: 1000 }).events;
/** The retries of `cut` in the store: the automatic attempt number, or "manual" for any other retry. */
const retries = (world: World, runId: string): readonly (number | "manual")[] => runEvents(world, runId)
	.filter((event) => event.type === "dag.node.retried" && event.nodeId === "cut").map((event) => event.automatic?.attempt ?? "manual");
/** The execution attempt of each child started for a node, in start order. */
const attempts = (world: World, nodeId: string): readonly (number | undefined)[] => world.children.startsOf(nodeId).map((start) => start.execAttempt);
const checkpoint = (world: World, runId: string): Run => {
	const record = world.store.readCheckpoint(runId);
	ok(record !== null, `run ${runId} is in the store`);
	return record;
};

/** Runs the manual clock's timers one by one, each once the scheduler armed it, then waits for the run's end. */
async function fireRetries(host: Host, clock: ManualClock, count: number): Promise<Run> {
	for (let armed = 1; armed <= count; armed++) {
		await within(`backoff ${armed}`, clock.whenScheduled(armed));
		clock.fire();
	}
	return await within("the end of the run", host.running);
}

const COMPLETED = ["cut:completed", "after:completed"];
const EXHAUSTED = ["cut:failed:task_error", "after:skipped"];

export const RETRY_GUARDS: readonly Guard<Modules>[] = [
	{
		// Fails if the kind leaves isInfrastructureFailure (infrastructure-retry.ts:29) or the fold stops calling retry
		// (scheduler-task-attachment.ts:186).
		name: "a: a child that could not be revived is started again as a new child; when it succeeds the node completes and its dependent runs",
		run: (m) => inWorld(m, { cut: ["expired", "completed"] }, async (world) => {
			const clock = new ManualClock();
			const host = await startRun(m, world, clock);
			await within("the first backoff", clock.whenScheduled(1));
			deepStrictEqual(attempts(world, "cut"), [0], "no new child before the backoff ends");
			const end = await fireRetries(host, clock, 1);
			deepStrictEqual([end.status, nodeStates(end)], ["completed", COMPLETED]);
			deepStrictEqual(attempts(world, "cut"), [0, 1]);
			strictEqual(world.children.startsOf("after").length, 1);
			deepStrictEqual([clock.delays, retries(world, host.runId), clock.armed()], [[1000], [1], 0]);
		}),
	},
	{
		// Fails if recovery folds an expired child itself (recovery.ts:421-426) or the revival waiter does not hand it to the
		// attachment path (scheduler-pending-revival.ts:107-120). The backoff here is the recovered host's own 1 s timer.
		name: "a, after an engine restart: a run whose child expired while the engine was down starts the node again as a new child",
		run: (m) => inWorld(m, {}, async (world) => {
			seedRun(m, world, { status: "running", cut: expired(CUT) });
			const end = await settled(await restart(m, world));
			deepStrictEqual([end.status, nodeStates(end)], ["completed", COMPLETED]);
			deepStrictEqual(attempts(world, "cut"), [1]);
			const [retry] = runEvents(world, RUN).filter((event) => event.type === "dag.node.retried");
			deepStrictEqual(retry?.automatic, { attempt: 1, failureKind: "suspended_unresumable", delayMs: 1000 });
		}),
	},
	{
		// Fails if the second backoff is not doubled (infrastructure-retry.ts:102), if the count stops at one, or if a new
		// child's prompt is changed for its attempt (scheduler-start.ts:22, infrastructure-retry.ts:103 promptChanged false).
		name: "b: the first new child fails the same way and the second succeeds; each new child gets the node's own prompt",
		run: (m) => inWorld(m, { cut: ["expired", "expired", "completed"] }, async (world) => {
			const clock = new ManualClock();
			const host = await startRun(m, world, clock);
			const end = await fireRetries(host, clock, 2);
			deepStrictEqual([end.status, nodeStates(end)], ["completed", COMPLETED]);
			deepStrictEqual([attempts(world, "cut"), clock.delays, retries(world, host.runId)], [[0, 1, 2], [1000, 2000], [1, 2]]);
			deepStrictEqual(world.children.startsOf("cut").map((start) => start.prompt), Array(3).fill("first prompt"));
			const retried = runEvents(world, host.runId).filter((event) => event.type === "dag.node.retried");
			deepStrictEqual(retried.map((event) => event.promptChanged), [false, false]);
		}),
	},
	{
		// Fails if MAX_INFRASTRUCTURE_RETRIES grows or the `count >=` check goes (infrastructure-retry.ts:8, 98), or if the
		// run's failure stops naming the node, its code or the child's reason (scheduler-frontier.ts:72-77, dag-wake.ts).
		name: "c: both new children fail: the node fails, no third new child is started, and the parent is told the node, the code and the reason",
		run: (m) => inWorld(m, { cut: ["expired", "expired", "expired", "completed"] }, async (world) => {
			const clock = new ManualClock();
			const host = await startRun(m, world, clock);
			const end = await fireRetries(host, clock, 2);
			deepStrictEqual([end.status, nodeStates(end)], ["failed", EXHAUSTED]);
			deepStrictEqual([attempts(world, "cut"), clock.delays, clock.armed()], [[0, 1, 2], [1000, 2000], 0]);
			strictEqual(world.children.startsOf("after").length, 0);
			const last = world.children.get(world.children.startsOf("cut").at(-1)!.taskId);
			const failed = runEvents(world, host.runId).find((event) => event.type === "dag.run.failed");
			deepStrictEqual([failed?.error?.nodeId, failed?.error?.code, failed?.error?.message], ["cut", "task_error", last?.error_message]);
			const told: { readonly content: string; readonly details: { readonly status: string; readonly firstFailure?: unknown } }[] = [];
			const wake = m.createDagWake({
				coordinator: { enqueue: (injection: never) => told.push(injection), scheduleFlush: () => undefined, flushSoon: () => undefined },
				parentState: () => ({ kind: "idle" }),
			}) as { onRunEvent(run: Loose, event: Loose): void };
			wake.onRunEvent({ runId: host.runId, name: DEFINITION.name, parentSessionId: PARENT },
				{ runId: host.runId, seq: failed?.seq, type: failed?.type, counts: failed?.counts, error: failed?.error });
			strictEqual(told.length, 1, "the parent is told once");
			strictEqual(told[0]!.details.status, "failed");
			for (const part of ["cut", "task_error", last?.error_message ?? "(no reason)"]) ok(told[0]!.content.includes(part), `the notice names ${part}`);
		}),
	},
];

export const RESTART_GUARDS: readonly Guard<Modules>[] = [
	{
		// Fails if a new scheduler counts from zero instead of reading the store (infrastructure-retry.ts:64-74). The second
		// backoff runs on the recovered host's own 2 s timer.
		name: "d: an engine restart after the first new child started: the next host counts that retry, so the second new child is the last",
		run: (m) => inWorld(m, { cut: ["expired", "hang", "expired", "completed"] }, async (world) => {
			const clock = new ManualClock();
			const host = await startRun(m, world, clock);
			await within("the first backoff", clock.whenScheduled(1));
			clock.fire();
			await within("the first new child", world.children.whenStarted(2));
			const first = world.children.startsOf("cut")[1]!.taskId;
			await crash(host);
			world.revivals.owed.add(first);
			const recovered = await restart(m, world);
			await within("the waiting node's first decision", world.revivals.whenAsked(1));
			world.children.end(first, expired(first));
			world.revivals.pass();
			const end = await settled(recovered);
			deepStrictEqual([end.status, nodeStates(end)], ["failed", EXHAUSTED]);
			deepStrictEqual([attempts(world, "cut"), retries(world, host.runId), clock.delays], [[0, 1, 2], [1, 2], [1000]]);
		}),
	},
	{
		name: "d: an engine restart after the second new child started: when it fails too, the next host starts no third one",
		run: (m) => inWorld(m, { cut: ["expired", "expired", "hang", "completed"] }, async (world) => {
			const clock = new ManualClock();
			const host = await startRun(m, world, clock);
			for (let armed = 1; armed <= 2; armed++) {
				await within(`backoff ${armed}`, clock.whenScheduled(armed));
				clock.fire();
			}
			await within("the second new child", world.children.whenStarted(3));
			const second = world.children.startsOf("cut")[2]!.taskId;
			await crash(host);
			world.revivals.owed.add(second);
			const recovered = await restart(m, world);
			await within("the waiting node's first decision", world.revivals.whenAsked(1));
			world.children.end(second, expired(second));
			world.revivals.pass();
			const end = await settled(recovered);
			deepStrictEqual([end.status, nodeStates(end)], ["failed", EXHAUSTED]);
			deepStrictEqual([attempts(world, "cut"), retries(world, host.runId)], [[0, 1, 2], [1, 2]]);
		}),
	},
	{
		// Fails if the next host does not arm a pending retry again from its event (infrastructure-retry.ts:89-93; its delay is max(0, at + delay - now)), or if a
		// stopped host's timer can still start a child (scheduler.ts suspend -> cancelPendingTimers).
		name: "d: an engine restart while the backoff timer is armed: the next host arms it again from the store and the retry happens exactly once",
		run: (m) => inWorld(m, { cut: ["expired", "completed"] }, async (world) => {
			const clock = new ManualClock();
			const host = await startRun(m, world, clock);
			await within("the first backoff", clock.whenScheduled(1));
			await crash(host);
			deepStrictEqual([clock.armed(), attempts(world, "cut")], [0, [0]], "the stopped host's timer is cancelled and started nothing");
			clock.pass(1000);
			const end = await settled(await restart(m, world, { now: clock.now }));
			deepStrictEqual([end.status, nodeStates(end)], ["completed", COMPLETED]);
			deepStrictEqual([attempts(world, "cut"), retries(world, host.runId), clock.delays], [[0, 1], [1], [1000]]);
		}),
	},
];

const isControlError = (code: string) => (error: unknown): boolean => (error as { readonly code?: unknown }).code === code;

export const CALLER_RETRY_GUARDS: readonly Guard<Modules>[] = [
	{
		// Fails if retryTargets stops refusing a running run (node-retry.ts:105-110).
		name: "e: a retry by the caller while an automatic retry waits is refused as run_still_active and writes nothing",
		run: (m) => inWorld(m, { cut: ["expired", "completed"] }, async (world) => {
			const clock = new ManualClock();
			const host = await startRun(m, world, clock);
			await within("the first backoff", clock.whenScheduled(1));
			const before = runEvents(world, host.runId).length;
			throws(() => host.scheduler.retryNode(host.runId, ["cut"]), isControlError("run_still_active"));
			strictEqual(runEvents(world, host.runId).length, before);
			clock.fire();
			const end = await within("the end of the run", host.running);
			deepStrictEqual([end.status, attempts(world, "cut"), retries(world, host.runId)], ["completed", [0, 1], [1]]);
		}),
	},
	{
		// Fails if a manual retry is counted as automatic (infrastructure-retry.ts:72) or gives the automatic budget back.
		name: "e: after both new children failed, each retry by the caller starts exactly one child; it is not counted and brings no automatic retry back",
		run: (m) => inWorld(m, { cut: ["expired", "expired", "expired", "expired", "completed"] }, async (world) => {
			const clock = new ManualClock();
			const host = await startRun(m, world, clock);
			await fireRetries(host, clock, 2);
			const first = host.scheduler.retryNode(host.runId, ["cut"]);
			const failedAgain = await within("the first caller retry", first.run);
			deepStrictEqual([failedAgain.status, nodeStates(failedAgain)], ["failed", EXHAUSTED]);
			deepStrictEqual([attempts(world, "cut"), clock.delays, clock.armed()], [[0, 1, 2, 3], [1000, 2000], 0]);
			const second = first.scheduler.retryNode(host.runId, ["cut"]);
			const end = await within("the second caller retry", second.run);
			deepStrictEqual([end.status, nodeStates(end)], ["completed", COMPLETED]);
			deepStrictEqual([attempts(world, "cut"), retries(world, host.runId)], [[0, 1, 2, 3, 4], [1, 2, "manual", "manual"]]);
		}),
	},
];

export const RECOVERY_GUARDS: readonly Guard<Modules>[] = [
	{
		// Fails if the never-launched branch goes (recovery.ts:359-380, the condition at 361-367): the node would fail as orphaned.
		name: "f: a child that never launched is retired and its node starts a new child after a restart",
		run: (m) => inWorld(m, {}, async (world) => {
			seedRun(m, world, { status: "running", cut: { status: "pending", started_at: undefined }, cutNode: { state: "scheduled" } });
			const end = await settled(await restart(m, world));
			deepStrictEqual([end.status, nodeStates(end)], ["completed", COMPLETED]);
			deepStrictEqual([world.children.cancelled.map((entry) => entry.taskId), world.children.get(CUT)?.status], [[CUT], "cancelled"]);
			deepStrictEqual([attempts(world, "cut"), retries(world, RUN)], [[1], ["manual"]]);
		}),
	},
	{
		// Fails if the unstamped-lost branch goes (recovery.ts:397-420, the condition at 404-409) or a stamped lost child is started again.
		name: "f: a lost child without a launch stamp is started again after a restart; one with a stamp may have run and fails the node as task_lost",
		async run(m) {
			const cases = [
				{ started_at: undefined, states: COMPLETED, attempts: [1] },
				{ started_at: AT, states: ["cut:failed:task_lost", "after:skipped"], attempts: [] },
			];
			for (const entry of cases) {
				await inWorld(m, {}, async (world) => {
					seedRun(m, world, { status: "running", cut: { status: "lost", started_at: entry.started_at }, cutNode: { state: "scheduled" } });
					const end = await settled(await restart(m, world));
					deepStrictEqual([nodeStates(end), attempts(world, "cut")], [entry.states, entry.attempts], `started_at ${entry.started_at}`);
				});
			}
		},
	},
	{
		// Fails if MAX_RECOVERY_READMISSIONS (recovery.ts:38) grows or its checks (recovery.ts:367, 408) go.
		name: "f: at execAttempt 3 (MAX_RECOVERY_READMISSIONS) a never-launched or unstamped lost child is not started again",
		async run(m) {
			const cases = [
				{ cut: { status: "pending", started_at: undefined }, state: "cut:failed:resume_task_orphaned" },
				{ cut: { status: "lost", started_at: undefined }, state: "cut:failed:task_lost" },
			];
			for (const entry of cases) {
				await inWorld(m, {}, async (world) => {
					seedRun(m, world, { status: "running", cut: entry.cut, cutNode: { state: "scheduled" }, execAttempt: 3 });
					const end = await settled(await restart(m, world));
					deepStrictEqual([nodeStates(end), attempts(world, "cut"), world.children.cancelled], [[entry.state, "after:skipped"], [], []], entry.state);
				});
			}
		},
	},
	{
		// Fails if the waiter decides without awaiting a lifecycle pass, or ends on anything but the lifecycle's own end
		// (scheduler-pending-revival.ts:52-77).
		name: "g: a node whose child is still owed a revival stays running and starts nothing until the revived child ends",
		run: (m) => inWorld(m, {}, async (world) => {
			seedRun(m, world, { status: "running", cut: {} });
			world.revivals.owed.add(CUT);
			const recovered = await restart(m, world);
			for (let decision = 1; decision <= 2; decision++) {
				await within(`waiting decision ${decision}`, world.revivals.whenAsked(decision));
				const record = checkpoint(world, RUN);
				deepStrictEqual([record.status, nodeStates(record)[0], world.children.starts], ["running", "cut:running", []], `after decision ${decision}`);
				if (decision === 1) world.revivals.pass();
			}
			world.children.end(CUT, { status: "completed", final_response: "revived and done" });
			world.revivals.pass();
			const end = await settled(recovered);
			deepStrictEqual([end.status, nodeStates(end), attempts(world, "cut")], ["completed", COMPLETED, []]);
		}),
	},
	{
		// Fails if an ended obligation is treated as an expiry and retried (scheduler-pending-revival.ts:79-91 -> orphaned).
		name: "g: when the lifecycle drops the obligation without ending the child, the node fails as resume_task_orphaned and no new child starts",
		run: (m) => inWorld(m, {}, async (world) => {
			seedRun(m, world, { status: "running", cut: {} });
			world.revivals.owed.add(CUT);
			const recovered = await restart(m, world);
			await within("the waiting node's first decision", world.revivals.whenAsked(1));
			world.revivals.owed.delete(CUT);
			world.revivals.pass();
			const end = await settled(recovered);
			deepStrictEqual([end.status, nodeStates(end), world.children.starts], ["failed", ["cut:failed:resume_task_orphaned", "after:skipped"], []]);
		}),
	},
	{
		// Fails if automaticRecovery stops taking a `running` run no scheduler here holds (run-acquisition.ts:55-59).
		name: "h: a run a crash left running is taken over when its own session starts: its finished child counts and the next node starts",
		run: (m) => inWorld(m, {}, async (world) => {
			seedRun(m, world, { status: "running", cut: { status: "completed", final_response: "done before the crash" } });
			const recovered = await restart(m, world);
			deepStrictEqual(recovered.outcomes, [{ runId: RUN, kind: "resumed" }]);
			const end = await settled(recovered);
			deepStrictEqual([end.status, nodeStates(end), attempts(world, "cut"), world.children.startsOf("after").length], ["completed", COMPLETED, [], 1]);
		}),
	},
	{
		name: "h: a run a scheduler of this process still holds is not taken over",
		run: (m) => inWorld(m, {}, async (world) => {
			seedRun(m, world, { status: "running", cut: { status: "completed", final_response: "done" } });
			const recovered = await restart(m, world, { heldHere: true });
			deepStrictEqual([recovered.outcomes, recovered.installed.length, world.children.starts], [[], 0, []]);
		}),
	},
	{
		// Fails if visitPausedRuns stops skipping another session's runs (recovery.ts:216-217) or fork adoption takes a run
		// that is not paused (run-acquisition.ts:62-68).
		name: "i: with an orphaned run in the store and only a different session started, nothing of the run is claimed, started or asked about",
		async run(m) {
			for (const status of ["running", "paused"] as const) {
				for (const forkSource of status === "running" ? [undefined, PARENT] : [undefined]) {
					await inWorld(m, {}, async (world) => {
						seedRun(m, world, { status, cut: {} });
						world.revivals.owed.add(CUT);
						const before = JSON.stringify(checkpoint(world, RUN));
						const recovered = await restart(m, world, { session: OTHER, ...(forkSource === undefined ? {} : { forkSource }) });
						const what = `${status} run, fork source ${forkSource ?? "none"}`;
						deepStrictEqual([recovered.outcomes, recovered.installed.length], [[], 0], what);
						deepStrictEqual([world.children.starts, world.children.cancelled, world.revivals.obligations()], [[], [], 0], what);
						deepStrictEqual([JSON.stringify(checkpoint(world, RUN)), runEvents(world, RUN).length], [before, 0], what);
					});
				}
			}
		},
	},
	{
		// The one recovery that takes another session's run: a session forked from it adopts a paused run (recovery.ts:216-224).
		name: "i: a session forked from the run's session adopts a paused run, takes it over and starts the next node under the fork",
		run: (m) => inWorld(m, {}, async (world) => {
			seedRun(m, world, { status: "paused", cut: { status: "completed", final_response: "done" } });
			const recovered = await restart(m, world, { session: OTHER, forkSource: PARENT });
			deepStrictEqual(recovered.outcomes, [{ runId: RUN, kind: "adopted" }]);
			const end = await settled(recovered);
			deepStrictEqual([end.status, end.parentSessionId], ["completed", OTHER]);
			deepStrictEqual(world.children.startsOf("after").map((start) => start.parentSessionId), [OTHER]);
		}),
	},
];

export const GUARDS: readonly Guard<Modules>[] = [...RETRY_GUARDS, ...RESTART_GUARDS, ...CALLER_RETRY_GUARDS, ...RECOVERY_GUARDS];
