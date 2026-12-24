import { deepStrictEqual, ok } from "node:assert/strict";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// A full stop of a session (the model's `stop_session` tool, `/stop all`) asks every extension to end the work it owns for good. Upstream's tasks
// do not answer, although the tool says that child tasks end (engine 5.1.188). The operator wants them stopped, workflows included (2026-12-24).
// The order counts: a workflow or a workpool starts its next child when a running one ends, so it goes before the children.
// test/contract/stop-session.contract.test.ts asks a real engine.
const NAME = "stop-session-work";
const BRIDGE = "packages/omo-senpi/src/components/task/event-bridge.ts";
const INDEX = "packages/omo-senpi/src/components/task/index.ts";
const CONTROLS = "packages/senpi-task/src/steering/controls.ts";
const PATCH = patchFile("omo", NAME);

type Report = { stopped: { kind: string; id: string }[]; failed: { kind: string; id: string; reason: string }[] };
type Stop = (manager: object, dag: object, sessionId: string) => Promise<Report>;
export interface Modules { readonly bridge: Record<string, unknown>; readonly controls: Record<string, unknown>; readonly index: string }

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const placed = await importPlaced(source, [BRIDGE, CONTROLS]);
	return { bridge: placed[BRIDGE]!, controls: placed[CONTROLS]!, index: source.read(INDEX) };
}

/** One session "s" with its work, next to a session "other"; `calls` lists what was cancelled, in order. */
async function stop(m: Modules, { broken = false }: { readonly broken?: boolean } = {}): Promise<{ readonly report: Report; readonly calls: string[] }> {
	ok(typeof m.bridge.stopSessionWork === "function", "the engine's tasks do not answer a full stop");
	const calls: string[] = [];
	const cancel = async (id: string) => { calls.push(id); if (broken && !id.startsWith("st_")) throw new Error(`${id} is busy`); };
	const runs: Record<string, object[]> = { s: [{ runId: "dag_run", status: "running" }, { runId: "dag_wait", status: "pending" }, { runId: "dag_held", status: "paused" },
		{ runId: "dag_done", status: "completed" }, { runId: "dag_bad", status: "failed" }, { runId: "dag_gone", status: "cancelled" }], other: [{ runId: "dag_other", status: "running" }] };
	const tasks: Record<string, object[]> = { s: [{ record: { task_id: "st_run", status: "running" } }, { record: { task_id: "st_done", status: "completed" } }],
		other: [{ record: { task_id: "st_other", status: "running" } }] };
	const pools: Record<string, string[]> = { s: ["pool_open"], other: ["pool_other"] };
	const manager = {
		list: (scope: Readonly<Record<string, string>>) => tasks[scope.session_id!] ?? [],
		cancelTask: async (id: string) => { await cancel(id); return { kind: "cancelled" }; },
		workpools: { openPools: (id: string) => pools[id] ?? [], cancel: ({ sessionId }: { sessionId: string }, id: string) => cancel(`${sessionId}/${id}`) },
	};
	const report = await (m.bridge.stopSessionWork as Stop)(manager, { cancel, manager: { list: (id: string) => runs[id] ?? [] } }, "s");
	return { report, calls };
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "workflows and pools end before the children, and only what is open in this session ends", run: async (m) => {
		const { report, calls } = await stop(m);
		deepStrictEqual(calls, ["dag_run", "dag_wait", "dag_held", "s/pool_open", "st_run"]);
		deepStrictEqual(report, { failed: [], stopped: [{ kind: "workflow", id: "dag_run" }, { kind: "workflow", id: "dag_wait" }, { kind: "workflow", id: "dag_held" },
			{ kind: "workpool", id: "pool_open" }, { kind: "task", id: "st_run" }] });
	} },
	{ name: "what cannot be ended is named with its reason, and the children end all the same", run: async (m) => {
		const { report } = await stop(m, { broken: true });
		deepStrictEqual(report.stopped, [{ kind: "task", id: "st_run" }]);
		deepStrictEqual(report.failed.map(({ kind, id, reason }) => [kind, id, reason]), [["workflow", "dag_run", "dag_run is busy"], ["workflow", "dag_wait", "dag_wait is busy"],
			["workflow", "dag_held", "dag_held is busy"], ["workpool", "pool_open", "s/pool_open is busy"]]);
	} },
	{ name: "a cancel that meets another one of the same child gets that one's outcome, and a later one asks the child again", run: async ({ controls }) => {
		const held = Promise.withResolvers<void>();
		let asked = 0;
		const record = { task_id: "st_pool", status: "running", runner_kind: "host-session", host_session: { socket: "s", session_id: "c" }, parent_session_id: "s", notification: { run_epoch: 1 } };
		const port = {
			now: () => 0, runStatsSnapshot: () => undefined, destruction: { destroyResidentTask: async () => {} },
			liveHandle: () => ({ stopWhenReachable: () => { asked++; return held.promise; }, hostEndAnswered: () => true }),
			store: { load: () => record, mutate: (_id: string, change: (value: object) => object) => Object.assign(record, change(record)), transition: () => ({ applied: true, record }), appendEvent: () => {} },
		};
		const { cancelTask } = (controls.createSteeringControls as (port: object, resolve: () => object, clear: () => void) => { cancelTask(id: string, reason: string): Promise<{ kind: string }> })(port, () => record, () => {});
		const both = [cancelTask("st_pool", "the pool ends"), cancelTask("st_pool", "the session stops")];
		held.resolve();
		deepStrictEqual([(await Promise.all(both)).map((outcome) => outcome?.kind), asked], [["cancelled", "cancelled"], 1]);
		await cancelTask("st_pool", "again");
		deepStrictEqual(asked, 2);
	} },
	{ name: "the task extension answers the session's full stop with it", run: ({ index }) =>
		ok(/pi\.on\("session_stop", async \(\) => \{[^}]*stopSessionWork\(engine\.manager, dagRuntime, sessionId\)/s.test(index), "no answer to session_stop") },
];
export const GUARDS = PATCH_GUARDS;
export const KEPT_GUARDS: readonly Guard<Modules>[] = [];
export const BEHAVIOR_GUARDS = GUARDS;

export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: PATCH, anchor: "+  const report: SessionStopReport = { stopped: [], failed: [] }", lines: 18 },
	{ file: PATCH, anchor: "+    const joined = stopping.get(record.task_id)", lines: 5 }];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "not-joined", pattern: /if \(joined !== undefined\) return joined/g, replace: () => "" },
	{ name: "joined-for-good", pattern: /\.finally\(\(\) => stopping\.delete\(record\.task_id\)\)/g, replace: () => "" },
	{ name: "ended-runs-too", pattern: /if \(!isTerminalDagRunStatus\(run\.status\)\) /g, replace: () => "" },
	{ name: "only-ended-runs", pattern: /!isTerminalDagRunStatus/g, replace: () => "isTerminalDagRunStatus" },
	{ name: "not-stopped", pattern: /await stop\(\)/g, replace: () => "" },
	{ name: "failure-hidden", pattern: /report\.failed\.push\(\{ kind, id, reason[^\n]*/g, replace: () => "" },
	{ name: "tasks-not-told", pattern: /report\.stopped\.push\(\.\.\.tasks[^\n]*/g, replace: () => "" },
];
