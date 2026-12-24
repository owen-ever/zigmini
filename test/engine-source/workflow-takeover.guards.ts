import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { AT, childRecord, children, type Children, type Loose, ManualClock, type Outcome, PARENT, revivals, type Revivals, type Task, within } from "../fixtures/engine-source-workflow-children.ts";

// Bug 736: an update folds a session on the old engine and opens it on the next one. The old engine's shutdown pause leaves
// its process id on the run as the previous holder (dag/run-lease.ts leaseAfterEvent), and the next engine's recovery skips
// the run with live_lease for as long as that process lives (dag/recovery-claim.ts, components/task/dag-recovery-sweeps.ts),
// which is until every turn the old engine still runs has ended. The run could go on at once: after its pause the old host
// writes nothing to the run file or the journal, and after it let its children go it writes nothing to their records
// (the evidence folder of bug 736 has the writer list and the runs).
//
// The guards run the real store, journal, scheduler, recovery, lease watch and runtime of the engine source. "old" and "next"
// are two hosts on one state folder, each with a store of its own, as two engine processes have. Only the task manager and the
// lifecycle's revival answer are stand-ins (test/fixtures/engine-source-workflow-children.ts).
// The patch adds the old host's last shutdown step, `releaseShutdownPause`: it turns the previous-holder mark into a released
// one on the runs of which the host holds nothing any more. The next host takes such a run once it answers for its children.
// An engine without the patch never lets go, and the PATCH_GUARDS fail on it.
const NAME = "workflow-takeover";
const PATCH = patchFile("omo", NAME);
const DAG = "packages/senpi-task/src/dag";
const TASK = "packages/omo-senpi/src/components/task";
const OLD = 736_001;
const NEXT = 736_002;
const THIRD = 736_003;
/** A runtime of the engine takes its own process id as the host's. */
const SELF = process.pid;
const LIVE = new Set(["pending", "running", "paused"]);

type Fn = (...args: any[]) => any;
export interface Modules {
	readonly createDagFileStore: Fn;
	readonly createDagManager: Fn;
	readonly createDagScheduler: Fn;
	readonly createDagRecovery: Fn;
	readonly createDagRunReservations: Fn;
	readonly reserveWhenFree: Fn;
	readonly acquireDagRun: Fn;
	readonly freshStart: Fn;
	readonly holderProbeOf: Fn;
	readonly releaseDagRunLease: Fn;
	readonly createShutdownPause: Fn;
	readonly createDagRecoverySweeps: Fn;
	readonly createDagLeaseWatch: Fn;
	readonly createDagRuntime: Fn;
	readonly wireDagLifecycle: Fn;
	readonly FakeExtensionAPI: new () => Pi;
	readonly unheldCancel: Fn;
	readonly awaitsLiveParentRecovery: Fn;
	/** The seam of the patch; an engine without it never lets go. */
	readonly releaseShutdownPause: Fn | undefined;
}
interface Pi { readonly handlers: readonly { readonly event: string; readonly handler: Fn }[]; on(event: string, handler: Fn): void }

/**
 * The installed links of the clone's omo-senpi lead to the workspace packages of the unmodified checkout, so its runtime would
 * run on an unpatched senpi-task. Without them it finds the clone's own packages in packages/node_modules.
 */
function useOwnPackages(tree: string): void {
	const links = join(tree, "packages/omo-senpi/node_modules");
	const installed = realpathSync(links);
	rmSync(links);
	mkdirSync(links);
	for (const name of readdirSync(installed)) if (name !== "@oh-my-opencode") symlinkSync(join(installed, name), join(links, name));
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const { tree } = await patchedSource(src, root, "omo", NAME, options);
	useOwnPackages(tree);
	const from = async (path: string, name: string): Promise<Fn> => {
		const value = (await import(join(tree, path)) as Loose)[name];
		if (typeof value !== "function") throw new Error(`engine_source_export_missing:${name}`);
		return value as Fn;
	};
	const { dagRunEligibility } = await import(join(tree, `${DAG}/run-acquisition.ts`)) as { dagRunEligibility: { freshStart: Fn; unheldCancel: Fn } };
	const { releaseShutdownPause } = await import(join(tree, `${DAG}/recovery-shutdown.ts`)) as { releaseShutdownPause?: Fn };
	return {
		createDagFileStore: await from(`${DAG}/store.ts`, "createDagFileStore"),
		createDagManager: await from(`${DAG}/manager.ts`, "createDagManager"),
		createDagScheduler: await from(`${DAG}/scheduler.ts`, "createDagScheduler"),
		createDagRecovery: await from(`${DAG}/recovery.ts`, "createDagRecovery"),
		createDagRunReservations: await from(`${DAG}/run-reservations.ts`, "createDagRunReservations"),
		reserveWhenFree: await from(`${DAG}/run-reservations.ts`, "reserveWhenFree"),
		acquireDagRun: await from(`${DAG}/run-acquisition.ts`, "acquireDagRun"),
		freshStart: dagRunEligibility.freshStart,
		holderProbeOf: await from(`${DAG}/run-lease.ts`, "holderProbeOf"),
		releaseDagRunLease: await from(`${DAG}/run-lease.ts`, "releaseDagRunLease"),
		createShutdownPause: await from(`${TASK}/dag-runtime-shutdown.ts`, "createShutdownPause"),
		createDagRecoverySweeps: await from(`${TASK}/dag-recovery-sweeps.ts`, "createDagRecoverySweeps"),
		createDagLeaseWatch: await from(`${DAG}/recovery-lease-watch.ts`, "createDagLeaseWatch"),
		createDagRuntime: await from(`${TASK}/dag-runtime.ts`, "createDagRuntime"),
		wireDagLifecycle: await from(`${TASK}/index.ts`, "wireDagLifecycle"),
		FakeExtensionAPI: await from("packages/omo-senpi/test-support/fake-extension-api.ts", "FakeExtensionAPI") as unknown as new () => Pi,
		unheldCancel: dagRunEligibility.unheldCancel,
		awaitsLiveParentRecovery: await from("packages/senpi-task/src/lifecycle/revival-pending.ts", "awaitsLiveParentRecovery"),
		releaseShutdownPause,
	};
}

const DEFINITION = {
	key: "workflow-takeover",
	name: "workflow takeover",
	nodes: [{ id: "cut", prompt: "first prompt", category: "quick" }, { id: "after", prompt: "then this", category: "quick", dependsOn: ["cut"] }],
};

interface World {
	readonly dir: string;
	readonly kids: Children;
	/** The processes that live; a host's liveness probe reads it. */
	readonly alive: Set<number>;
}

async function inWorld(script: Readonly<Record<string, readonly Outcome[]>>, run: (world: World) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-workflow-takeover-"));
	try {
		await run({ dir, kids: children(script), alive: new Set([OLD, NEXT, SELF]) });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const storeOf = (m: Modules, world: World) => m.createDagFileStore({ project_dir: world.dir, task: { state_dir: join(world.dir, "tasks") } });

/** The run file and the journal as they are on disk. */
function files(m: Modules, world: World, runId: string): string {
	const { paths } = storeOf(m, world);
	return `${readFileSync(paths.run(runId), "utf8")}\n${readFileSync(paths.event(runId), "utf8")}`;
}

function holders(m: Modules, world: World, runId: string): { status: unknown; lease: unknown; previous: unknown; released: unknown } {
	const record = JSON.parse(readFileSync(storeOf(m, world).paths.run(runId), "utf8")) as Loose;
	return {
		status: record.status, lease: record.leaseHolderPid ?? null, previous: record.previousLeaseHolderPid ?? null, released: record.releasedLeaseHolderPid ?? null,
	};
}
const paused = (previous: number | null, released: number | null) => ({ status: "paused", lease: null, previous, released });

const starts = (kids: Children) => ({ cut: kids.startsOf("cut").length, after: kids.startsOf("after").length });

/** The old host with its run, started as dag-scheduler-registry.ts starts one: the lease is taken before the first admission. */
async function startOld(m: Modules, world: World, clock = new ManualClock()) {
	const isProcessAlive = (pid: number) => world.alive.has(pid);
	const store = storeOf(m, world);
	const reservations = m.createDagRunReservations();
	const manager = m.createDagManager({ store });
	const { snapshot } = await manager.start({ definition: DEFINITION, parentSessionId: PARENT, rootSessionId: PARENT });
	const runId = String(snapshot.runId);
	const timers: (() => void)[] = [];
	const scheduleRetry = (callback: () => void, ms: number) => { timers.push(callback); return clock.schedule(callback, ms); };
	const acquired = m.acquireDagRun(store, runId, {
		operation: "start", probe: m.holderProbeOf({ taskManager: world.kids.manager, hostPid: OLD, isProcessAlive }), reservations, eligible: m.freshStart(PARENT),
	});
	strictEqual(acquired.kind, "acquired", "the old host starts its run");
	const scheduler = m.createDagScheduler({ store, taskManager: world.kids.manager, reservations, now: clock.now, hostPid: OLD, isProcessAlive, scheduleRetry, initialRecord: acquired.record });
	const running = scheduler.run() as Promise<unknown>;
	acquired.reservation?.release();
	void running.catch(() => {});
	const schedulers = new Map([[runId, { scheduler, running }]]);
	const recovery = m.createDagRecovery({
		store, taskManager: world.kids.manager, hostPid: OLD, isProcessAlive, isRunHeldInProcess: (id: string) => schedulers.get(id)?.running !== undefined,
		pendingRevivals: revivals().port, reservations,
	});
	const pause = m.createShutdownPause({
		sweeps: { close: async () => {} }, reservations, schedulers, recovery, sessionId: () => PARENT,
		sessionRuns: (sessionId: string) => (manager.list(sessionId) as Loose[]).map((run) => run.runId),
	}) as () => Promise<void>;
	/** Resolves once nothing of the old host works on the run or waits for it any more. */
	const quiet = async (): Promise<void> => {
		await scheduler.whenIdle();
		(await m.reserveWhenFree(reservations, runId, "guard")).release();
	};
	return { store, runId, clock, timers, recovery, pause, quiet };
}
type OldHost = Awaited<ReturnType<typeof startOld>>;

/** A child's session in the task host; both names are made up. */
const hostSession = (session_id: string) => ({ socket: "/fixture/task-host", session_id, session_path: `/fixture/${session_id}` });
/** What lifecycle/shutdown.ts leaves on a running child that lives as a session of the task host. */
const DETACHED = {
	execution_mode: "process", runner_kind: "host-session", host_session: hostSession("child"),
	residency_state: "rpc_detached", host_pid: undefined,
};
/** Detaches every live child, with `fields` over what the engine writes. */
function letChildrenGo(world: World, fields: Loose = {}): void {
	for (const { taskId } of world.kids.starts) {
		const task = world.kids.get(taskId);
		if (task !== undefined && LIVE.has(task.status)) world.kids.seed({ ...task, ...DETACHED, ...fields } as Task);
	}
}
const letGo = (m: Modules, world: World, runId: string, hostPid = OLD, taskManager: Loose = world.kids.manager): void => {
	m.releaseShutdownPause?.({ store: storeOf(m, world), taskManager, hostPid }, runId);
};

/**
 * The old host's committed shutdown of the session, in the engine's order: the pause (dag-runtime-shutdown.ts), then the
 * session's children are let go (`released`), then the host lets go of the runs.
 */
async function fold(m: Modules, world: World, old: OldHost, released: boolean): Promise<void> {
	await within("the shutdown pause", old.pause());
	if (released) letChildrenGo(world);
	letGo(m, world, old.runId);
}

/** The next host's recovery of the session (dag-runtime.ts sweeps.recover), with the lifecycle's answer for its children. */
function nextHost(m: Modules, world: World, lifecycle: Revivals = revivals()) {
	const recovery = m.createDagRecovery({
		store: storeOf(m, world), taskManager: world.kids.manager, hostPid: NEXT, isProcessAlive: (pid: number) => world.alive.has(pid), isRunHeldInProcess: () => false,
		pendingRevivals: lifecycle.port, reservations: m.createDagRunReservations(), now: () => Date.parse(AT) + 3_600_000,
	});
	const installed: { readonly settled: Promise<unknown> }[] = [];
	const adopt = (run: { readonly settled: Promise<unknown>; release(): void }) => { installed.push(run); run.release(); };
	const sweep = async (session = PARENT, forkSource?: string): Promise<string[]> => {
		const outcomes = await within("the next host's recovery", recovery.installPausedRuns(session, adopt, forkSource) as Promise<Loose[]>);
		return outcomes.map((outcome) => [outcome.kind, outcome.reason, outcome.holderPid].filter((part) => part !== undefined).join(":"));
	};
	const end = async (): Promise<void> => {
		strictEqual(installed.length, 1, "the next host runs the run");
		await within("the end of the run", installed[0]!.settled);
	};
	return { recovery, adopt, sweep, end };
}

/** The timers of a lease watch: a poll runs only when a guard asks for it. */
function polls() {
	const waiting: (() => void)[] = [];
	return {
		timers: { set: (callback: () => void) => waiting.push(callback), clear: (handle: number) => { delete waiting[handle - 1]; } },
		/** Runs the poll that waits. True when the watch goes on waiting after it. */
		poll: (): boolean => {
			const due = waiting.splice(0);
			for (const callback of due) callback?.();
			return waiting.length > 0;
		},
	};
}
const quiet = { info: () => {}, warn: () => {}, error: () => {} };

/** The next host with the runtime's lease watch over its recovery (dag-recovery-sweeps.ts). */
function watchingHost(m: Modules, world: World, lifecycle: Revivals, heldBy?: Fn | null) {
	const next = nextHost(m, world, lifecycle);
	const { timers, poll } = polls();
	const again = Promise.withResolvers<void>();
	const sweeps = m.createDagRecoverySweeps({
		leaseWatch: { isProcessAlive: (pid: number) => world.alive.has(pid), timers }, logger: quiet,
		install: (scope: { sessionId: string }) => next.recovery.installPausedRuns(scope.sessionId, next.adopt),
		afterSweep: () => {}, activeSessionId: () => PARENT, heldBy: heldBy === undefined ? next.recovery.heldBy : heldBy ?? undefined, onRecovered: () => again.resolve(),
	});
	return { ...next, sweeps, poll, again: () => within("the recovery the watch runs again", again.promise) };
}

/** A runtime of the engine as the task extension wires it into a session, on stand-ins for the task engine's own parts. */
function runtimeHost(m: Modules, world: World, lifecycle: Revivals, manager: Loose = world.kids.manager) {
	const { timers, poll } = polls();
	const pi = new m.FakeExtensionAPI();
	const engine = {
		settings: { state_dir: join(world.dir, "tasks") }, agents: {}, omoConfig: {}, loadSkills: () => [], manager,
		host: { executionModeGate: { current: () => undefined } }, lifecycle: { pendingRevivals: lifecycle.port }, registerOwnerResumeFence: () => () => {},
		runtime: { cwd: () => world.dir, sessionId: () => PARENT, sessionFile: () => undefined, parentState: () => undefined, parentModel: () => undefined, ui: () => undefined },
	};
	const runtime = m.createDagRuntime({
		pi, engine, logger: quiet, leaseWatch: { isProcessAlive: (pid: number) => world.alive.has(pid), timers },
		retentionSweep: { schedule: () => {}, repeat: () => () => {} },
	});
	/** The session's shutdown handlers in their order; `detach` stands for the task bridge's, which lets the children go. */
	const shutdown = (detach: () => void): readonly (() => Promise<void>)[] => {
		m.wireDagLifecycle(pi, runtime, () => {
			pi.on("session_shutdown", detach);
			return { afterSessionStartReconcile: async () => true };
		});
		return pi.handlers.filter(({ event }) => event === "session_shutdown").map(({ handler }) => async () => { await handler({ reason: "quit" }); });
	};
	const start = async (definition: object = DEFINITION): Promise<string> =>
		String((await runtime.manager.start({ definition, parentSessionId: PARENT, rootSessionId: PARENT })).snapshot.runId);
	return { runtime, poll, shutdown, start };
}

/** An old host whose run has its first child running. */
async function withChild(m: Modules, run: (world: World, old: OldHost, taskId: string) => Promise<void>): Promise<void> {
	await inWorld({ cut: ["hang"] }, async (world) => {
		const old = await startOld(m, world);
		await within("the child's start", world.kids.whenStarted(1));
		await run(world, old, world.kids.starts[0]!.taskId);
	});
}

const ended = { status: "completed", final_response: "late" };

/** What the fix changes: each of these fails on an engine whose old host never lets go of a run. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the next host takes a run over while the old host lives, once the old host let go of the run and of its child; no child starts twice",
		run: (m) => inWorld({ cut: ["hang"] }, async (world) => {
			const old = await startOld(m, world);
			await within("the child's start", world.kids.whenStarted(1));
			const taskId = world.kids.starts[0]!.taskId;
			await fold(m, world, old, true);
			const lifecycle = revivals();
			lifecycle.owed.add(taskId);
			const next = nextHost(m, world, lifecycle);
			deepStrictEqual(await next.sweep(), ["resumed"], "the next host waits for the old host's end although that host holds nothing of the run");
			deepStrictEqual(holders(m, world, old.runId), { status: "running", lease: NEXT, previous: null, released: null });
			world.kids.end(taskId, ended);
			lifecycle.owed.delete(taskId);
			lifecycle.pass();
			await next.end();
			deepStrictEqual([holders(m, world, old.runId).status, starts(world.kids)], ["completed", { cut: 1, after: 1 }]);
		}),
	},
	{
		name: "a run that waits for a retry is taken over the same way, and the retry starts once",
		run: (m) => inWorld({ cut: ["expired", "completed"] }, async (world) => {
			const old = await startOld(m, world);
			await within("the retry's backoff", old.clock.whenScheduled(1));
			await fold(m, world, old, true);
			const next = nextHost(m, world);
			deepStrictEqual(await next.sweep(), ["resumed"], "the next host waits for the old host's end although that host holds nothing of the run");
			await next.end();
			deepStrictEqual([holders(m, world, old.runId).status, starts(world.kids)], ["completed", { cut: 2, after: 1 }]);
		}),
	},
	{
		name: "a child that ended before the shutdown does not keep the run, whatever its record still says of the old host",
		run: (m) => withChild(m, async (world, old, taskId) => {
			await within("the shutdown pause", old.pause());
			world.kids.end(taskId, { ...ended, residency_state: "resident", host_pid: OLD });
			letGo(m, world, old.runId);
			deepStrictEqual(holders(m, world, old.runId), paused(null, OLD));
		}),
	},
	{
		name: "the engine lets go of a run as the last step of the session's shutdown, after the pause and after the children were detached",
		run: async (m) => {
			// A child that is detached already changes nothing in the order.
			for (const detached of [false, true]) await inWorld({ cut: ["hang"] }, async (world) => {
				const host = runtimeHost(m, world, revivals());
				const runId = await host.start();
				await within("the child's start", world.kids.whenStarted(1));
				if (detached) letChildrenGo(world);
				const seen: unknown[] = [];
				for (const step of host.shutdown(() => letChildrenGo(world))) {
					await within("a shutdown handler", step());
					seen.push(holders(m, world, runId));
				}
				deepStrictEqual(seen, [paused(SELF, null), paused(SELF, null), paused(null, SELF)]);
			});
		},
	},
	{
		name: "a pause that is written after the session closed is followed by the release, and the next host takes the run only then",
		run: (m) => inWorld({ cut: ["hang"] }, async (world) => {
			// The second node's start is still being decided when the shutdown begins, so the pause waits for it.
			const deciding = Promise.withResolvers<void>();
			const gate = Promise.withResolvers<void>();
			const startOwned = world.kids.manager.startOwned as Fn;
			const manager = { ...world.kids.manager, startOwned: async (spec: Loose, owner: { nodeId: string }) => {
				if (owner.nodeId === "slow") {
					deciding.resolve();
					await gate.promise;
				}
				return startOwned(spec, owner);
			} };
			const host = runtimeHost(m, world, revivals(), manager);
			const runId = await host.start({ ...DEFINITION, nodes: [...DEFINITION.nodes, { id: "slow", prompt: "slow", category: "quick" }] });
			await within("both starts", Promise.all([world.kids.whenStarted(1), deciding.promise]));
			const taskId = world.kids.starts.find((start) => start.nodeId === "cut")!.taskId;
			const [pause, detach, close] = host.shutdown(() => letChildrenGo(world));
			const late = pause!();
			await detach!();
			await close!();
			const lifecycle = revivals();
			lifecycle.owed.add(taskId);
			const next = nextHost(m, world, lifecycle);
			deepStrictEqual([holders(m, world, runId).lease, await next.sweep()], [SELF, [`skipped:live_lease:${SELF}`]], "the run is still the old host's");
			gate.resolve();
			await within("the late pause", late);
			deepStrictEqual(holders(m, world, runId), paused(null, SELF));
			deepStrictEqual(await next.sweep(), ["resumed"]);
			world.kids.end(taskId, ended);
			lifecycle.owed.delete(taskId);
			lifecycle.pass();
			await next.end();
			deepStrictEqual([holders(m, world, runId).status, starts(world.kids)], ["completed", { cut: 1, after: 1 }]);
		}),
	},
	{
		name: "a watch that began on the running run waits through the pause and the detached child, and ends with the release",
		run: (m) => withChild(m, async (world, old, taskId) => {
			const lifecycle = revivals();
			lifecycle.owed.add(taskId);
			const next = watchingHost(m, world, lifecycle);
			await next.sweeps.recover({ sessionId: PARENT });
			const waits = [next.poll()];
			await within("the shutdown pause", old.pause());
			waits.push(next.poll());
			letChildrenGo(world);
			waits.push(next.poll());
			letGo(m, world, old.runId);
			waits.push(next.poll());
			deepStrictEqual(waits, [true, true, true, false]);
			await next.again();
			deepStrictEqual(holders(m, world, old.runId), { status: "running", lease: NEXT, previous: null, released: null });
			await next.sweeps.close();
		}),
	},
	{
		name: "a released run whose child the next engine has not judged yet is left alone, and is taken over once it has",
		run: (m) => withChild(m, async (world, old, taskId) => {
			await fold(m, world, old, true);
			// The next engine has claimed the child and is still opening its session: no handle, no revival owed.
			const task = world.kids.get(taskId)!;
			world.kids.seed({ ...task, residency_state: "resident", host_pid: SELF } as Task);
			const lifecycle = revivals();
			const next = runtimeHost(m, world, lifecycle);
			const before = files(m, world, old.runId);
			await within("the next engine's session start", next.runtime.attach({ type: "session_start", reason: "resume" }));
			deepStrictEqual([next.poll(), files(m, world, old.runId) === before, starts(world.kids)], [true, true, { cut: 1, after: 0 }]);
			lifecycle.owed.add(taskId);
			strictEqual(next.poll(), false, "the watch waits on although the child is judged");
			world.kids.end(taskId, ended);
			lifecycle.owed.delete(taskId);
			lifecycle.pass();
			await within("the next node's start", world.kids.whenStarted(2));
			await within("the end of the run", next.runtime.wait(old.runId, PARENT));
			deepStrictEqual([holders(m, world, old.runId).status, starts(world.kids)], ["completed", { cut: 1, after: 1 }]);
			next.runtime.dispose();
		}),
	},
	{
		name: "a released run names the live owner of its child as the holder, and a cancel does not wait for a child to be judged",
		run: (m) => withChild(m, async (world, old, taskId) => {
			await fold(m, world, old, true);
			const cancel = () => m.acquireDagRun(storeOf(m, world), old.runId, {
				operation: "cancel", eligible: m.unheldCancel(PARENT),
				probe: m.holderProbeOf({ taskManager: world.kids.manager, hostPid: NEXT, isProcessAlive: (pid: number) => world.alive.has(pid) }),
			}) as Loose;
			world.alive.add(THIRD);
			world.kids.seed({ ...world.kids.get(taskId)!, residency_state: "resident", host_pid: THIRD } as Task);
			deepStrictEqual(await nextHost(m, world).sweep(), [`skipped:live_lease:${THIRD}`]);
			strictEqual(cancel().holderPid, THIRD);
			world.alive.delete(THIRD);
			strictEqual(cancel().kind, "acquired");
		}),
	},
];

/** What a child may look like when the old host lets go, and the run stays the old host's. */
const KEEPS_THE_MARK: Readonly<Record<string, Loose>> = {
	"of another process kind": { runner_kind: "child-process" },
	"without a host session": { host_session: undefined },
	"parked in the old process": { residency_state: "persisted_only" },
	"whose detach failed": { residency_state: "resident" },
	"that still names the old process": { host_pid: OLD },
	"that was just starting": { status: "pending" },
	"that is held": { status: "paused" },
	"of a team": { team_run_id: "team" },
	"the run does not own": { owner: undefined },
};

/** What must not get weaker: these hold with and without the fix. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	...Object.entries(KEEPS_THE_MARK).map(([what, fields]): Guard<Modules> => ({
		name: `a running child ${what} keeps the run with the old host`,
		run: (m) => withChild(m, async (world, old) => {
			await within("the shutdown pause", old.pause());
			letChildrenGo(world, fields);
			letGo(m, world, old.runId);
			deepStrictEqual(holders(m, world, old.runId), paused(OLD, null));
		}),
	})),
	{
		name: "a node whose child cannot be read, or whose new attempt has no child yet, keeps the run with the old host",
		run: (m) => withChild(m, async (world, old, taskId) => {
			await within("the shutdown pause", old.pause());
			letChildrenGo(world);
			letGo(m, world, old.runId, OLD, { ...world.kids.manager, get: () => undefined, findOwnedTask: () => undefined, findOwnedTasks: () => [] });
			deepStrictEqual(holders(m, world, old.runId), paused(OLD, null));
			world.kids.end(taskId, ended);
			const store = storeOf(m, world);
			const record = store.readCheckpoint(old.runId);
			for (const state of ["scheduled", "running"]) {
				store.writeCheckpoint(old.runId, { ...record, nodes: record.nodes.map((node: Loose) => node.id === "cut" ? { ...node, state, execAttempt: 1 } : node) });
				letGo(m, world, old.runId);
				deepStrictEqual(holders(m, world, old.runId), paused(OLD, null));
			}
		}),
	},
	{
		name: "a live child of a node that is not running keeps the run with the old host",
		run: (m) => withChild(m, async (world, old) => {
			await within("the shutdown pause", old.pause());
			letChildrenGo(world);
			world.kids.seed(childRecord("st_other", { ...world.kids.get(world.kids.starts[0]!.taskId)!.owner!, nodeId: "after" }, { residency_state: "resident", host_pid: OLD }));
			letGo(m, world, old.runId);
			deepStrictEqual(holders(m, world, old.runId), paused(OLD, null));
		}),
	},
	{
		name: "only the host that the mark names lets go of the run",
		run: (m) => withChild(m, async (world, old) => {
			await within("the shutdown pause", old.pause());
			letChildrenGo(world);
			letGo(m, world, old.runId, THIRD);
			deepStrictEqual(holders(m, world, old.runId), paused(OLD, null));
		}),
	},
	{
		name: "a process that ends before the last step of its shutdown leaves its mark on the run",
		run: (m) => inWorld({ cut: ["hang"] }, async (world) => {
			const host = runtimeHost(m, world, revivals());
			const runId = await host.start();
			await within("the child's start", world.kids.whenStarted(1));
			await within("the shutdown pause", host.runtime.pauseForShutdown());
			letChildrenGo(world);
			deepStrictEqual(holders(m, world, runId), paused(SELF, null));
			host.runtime.dispose();
		}),
	},
	{
		name: "the watch of a run that an engine without the release paused waits for that engine's end",
		run: (m) => withChild(m, async (world, old, taskId) => {
			await within("the shutdown pause", old.pause());
			letChildrenGo(world);
			const lifecycle = revivals();
			lifecycle.owed.add(taskId);
			const next = watchingHost(m, world, lifecycle);
			await next.sweeps.recover({ sessionId: PARENT });
			deepStrictEqual([next.poll(), next.poll(), holders(m, world, old.runId)], [true, true, paused(OLD, null)]);
			world.alive.delete(OLD);
			strictEqual(next.poll(), false);
			await next.again();
			strictEqual(holders(m, world, old.runId).lease, NEXT);
			await next.sweeps.close();
		}),
	},
	{
		name: "a watch that learns nothing of the run, as from a file of a newer engine, stays with the process",
		run: (m) => withChild(m, async (world, old) => {
			await within("the shutdown pause", old.pause());
			for (const heldBy of [() => { throw new Error("a newer schema"); }, null]) {
				const next = watchingHost(m, world, revivals(), heldBy);
				await next.sweeps.recover({ sessionId: PARENT });
				strictEqual(next.poll(), true);
				await next.sweeps.close();
			}
			const { timers, poll } = polls();
			m.createDagLeaseWatch({ isProcessAlive: () => true, timers }).watch(OLD, () => {});
			strictEqual(poll(), true);
		}),
	},
	{
		name: "a child that nobody answers for is judged as before once the old process is gone",
		run: (m) => withChild(m, async (world, old) => {
			await fold(m, world, old, true);
			const next = nextHost(m, world);
			deepStrictEqual([await next.sweep(), starts(world.kids)], [[`skipped:live_lease:${OLD}`], { cut: 1, after: 0 }]);
			world.alive.delete(OLD);
			deepStrictEqual(await next.sweep(), ["resumed"]);
			await next.end();
			deepStrictEqual([holders(m, world, old.runId).status, starts(world.kids)], ["failed", { cut: 1, after: 0 }]);
		}),
	},
	{
		name: "the engine's lifecycle owes a revival to a child as the old host leaves it",
		run: (m) => withChild(m, async (world, _old, taskId) => {
			letChildrenGo(world);
			ok(m.awaitsLiveParentRecovery({ registry: { get: () => undefined } }, world.kids.get(taskId)));
		}),
	},
	{
		name: "a fork takes its source's run only after the old process is gone, let go or not",
		run: (m) => inWorld({ cut: ["expired", "completed"] }, async (world) => {
			const old = await startOld(m, world);
			await within("the retry's backoff", old.clock.whenScheduled(1));
			await fold(m, world, old, true);
			const next = nextHost(m, world);
			const before = files(m, world, old.runId);
			deepStrictEqual([await next.sweep("fork-session", PARENT), files(m, world, old.runId) === before], [[], true]);
			world.alive.delete(OLD);
			deepStrictEqual(await next.sweep("fork-session", PARENT), ["adopted"]);
			await next.end();
			strictEqual(holders(m, world, old.runId).status, "completed");
		}),
	},
	{
		name: "while the old host still holds a child of the run, the next host leaves the run alone",
		run: (m) => inWorld({ cut: ["hang"] }, async (world) => {
			const old = await startOld(m, world);
			await within("the child's start", world.kids.whenStarted(1));
			const task = world.kids.get(world.kids.starts[0]!.taskId)!;
			world.kids.seed({ ...task, ...DETACHED, residency_state: "resident", host_pid: OLD });
			await fold(m, world, old, false);
			const before = files(m, world, old.runId);
			deepStrictEqual(await nextHost(m, world).sweep(), [`skipped:live_lease:${OLD}`]);
			strictEqual(files(m, world, old.runId), before);
		}),
	},
	{
		name: "after its shutdown pause the old host writes nothing to the run when a retry timer fires late or its lease is released",
		run: (m) => inWorld({ cut: ["expired", "completed"] }, async (world) => {
			const old = await startOld(m, world);
			await within("the retry's backoff", old.clock.whenScheduled(1));
			await within("the shutdown pause", old.pause());
			const before = files(m, world, old.runId);
			strictEqual(old.clock.armed(), 0, "the pause leaves no retry timer");
			for (const fire of old.timers) fire();
			m.releaseDagRunLease(old.store, old.runId, OLD);
			await old.quiet();
			deepStrictEqual([files(m, world, old.runId) === before, starts(world.kids)], [true, { cut: 1, after: 0 }]);
			deepStrictEqual(holders(m, world, old.runId), paused(OLD, null));
		}),
	},
	{
		name: "after its shutdown pause the old host writes nothing to the run when a child ends late in that host",
		run: (m) => inWorld({ cut: ["hang"] }, async (world) => {
			const old = await startOld(m, world);
			await within("the child's start", world.kids.whenStarted(1));
			const taskId = world.kids.starts[0]!.taskId;
			await within("the shutdown pause", old.pause());
			const before = files(m, world, old.runId);
			world.kids.end(taskId, ended);
			await within("the old host's own waiter", (world.kids.manager as { waitFor(id: string): Promise<unknown> }).waitFor(taskId));
			await old.quiet();
			deepStrictEqual([files(m, world, old.runId) === before, starts(world.kids)], [true, { cut: 1, after: 0 }]);
		}),
	},
	{
		name: "an old host that is gone before it let go is taken over, and its ended child is not started again",
		run: (m) => inWorld({ cut: ["hang"] }, async (world) => {
			const old = await startOld(m, world);
			await within("the child's start", world.kids.whenStarted(1));
			await within("the shutdown pause", old.pause());
			world.kids.end(world.kids.starts[0]!.taskId, ended);
			const next = nextHost(m, world);
			deepStrictEqual(await next.sweep(), [`skipped:live_lease:${OLD}`]);
			world.alive.delete(OLD);
			deepStrictEqual(await next.sweep(), ["resumed"]);
			await next.end();
			deepStrictEqual([holders(m, world, old.runId).status, starts(world.kids)], ["completed", { cut: 1, after: 1 }]);
		}),
	},
];

export const GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const BEHAVIOR_GUARDS = GUARDS;

const added = (anchor: string, lines = 1): MutationRegion => ({ file: PATCH, anchor: `+${anchor}`, lines });
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	added("  const stillHeld = (", 7), added("        () => stillHeld("),
	added("      return await retireAndPause("), added("    return sessionId === undefined ? []"), added("  let paused: readonly DagRunId[]", 14),
	added("    heldBy: recovery.heldBy"), added("      shutdown.close()"),
	added("    fresh.leaseHolderPid ?? fresh.previousLeaseHolderPid"),
	added("    watch(holderPid, onExit, claim, held", 7),
	added("  context.store.withRunLock(", 30),
	added("    answersFor: (task)"), added("    heldBy: (runId, holderPid) =>", 4),
	added("      (fresh.leaseHolderPid ??"), added("  const record = { ...claimed"),
	added("  if (leased !== undefined)", 4),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "every-to-some", pattern: /\.every\(/g, replace: () => ".some(" },
	{ name: "released-not-read", pattern: / \?\? fresh\.releasedLeaseHolderPid/g, replace: () => "" },
	{ name: "released-kept-by-the-claim", pattern: /, releasedLeaseHolderPid: undefined/g, replace: () => "" },
	{ name: "released-without-a-name", pattern: /, releasedLeaseHolderPid: previousLeaseHolderPid/g, replace: () => "" },
	{ name: "never-let-go", pattern: /(?<=^\+ +)letGo\(\)|shutdown\.close\(\)/g, replace: () => "" },
	{ name: "let-go-before-the-close", pattern: /if \(closed\) /g, replace: () => "" },
	{ name: "paused-runs-not-told", pattern: /return await(?= retireAndPause)/g, replace: () => "await" },
	{ name: "watch-not-told", pattern: /heldBy: recovery\.heldBy,|\(\) => stillHeld\(runId, holderPid\),/g, replace: () => "" },
];
