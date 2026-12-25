import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 18, the OMO part: a user Stop of the whole session (`interrupt { background: "session" }`) also cancels the
// session's child tasks. The task event bridge registers one "task" source per session in the engine's owned-execution registry
// (senpi run-background-jobs.ts, on globalThis) and drops it at shutdown. The behavior guard runs the patched stopOwnedTasks; the
// registration needs a whole task engine, so GUARDS checks its wiring in the patched text.
const NAME = "agent-isolation-t18";
const BRIDGE = "packages/omo-senpi/src/components/task/event-bridge.ts";

type Record = { task_id: string; status: string };
type Outcome = { kind: string; reason?: string };
interface Manager {
	list(scope: Readonly<globalThis.Record<string, string>>): { record: Record }[];
	cancelTask(id: string, reason?: string): Promise<Outcome>;
}
type StopOwnedTasks = (manager: Manager, sessionId: string) => Promise<{ stopped: { id: string }[]; failed: { id: string; reason: string }[] }>;
export interface Modules {
	readonly bridge: globalThis.Record<string, unknown>;
	readonly text: string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const bridge = (await importPlaced(source, [BRIDGE]))[BRIDGE]!;
	return { bridge, text: source.read(BRIDGE), targets: source.targets };
}

function stopOwnedTasks(m: Modules): StopOwnedTasks {
	ok(typeof m.bridge.stopOwnedTasks === "function", "engine source export missing: stopOwnedTasks");
	return m.bridge.stopOwnedTasks as StopOwnedTasks;
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a session Stop cancels the session's pending, running and paused children; a cancel that did not end one is a failed item",
		async run(m) {
			const stop = stopOwnedTasks(m);
			const records: Record[] = [
				{ task_id: "st_run", status: "running" },
				{ task_id: "st_pend", status: "pending" },
				{ task_id: "st_pause", status: "paused" },
				{ task_id: "st_done", status: "completed" },
				{ task_id: "st_gone", status: "running" },
				{ task_id: "st_throw", status: "running" },
				{ task_id: "st_resident", status: "running" },
			];
			const outcomes: globalThis.Record<string, Outcome> = {
				st_run: { kind: "cancelled" },
				st_pend: { kind: "cancel_pending", reason: "host unreachable" },
				st_pause: { kind: "noop", reason: "already ended" },
				st_gone: { kind: "not_found", reason: "no such task" },
				st_resident: { kind: "released" },
			};
			const scopes: object[] = [];
			const cancels: [string, string | undefined][] = [];
			const manager: Manager = {
				list: (scope) => {
					scopes.push(scope);
					return records.map((record) => ({ record }));
				},
				cancelTask: async (id, reason) => {
					cancels.push([id, reason]);
					if (id === "st_throw") throw new Error("task host gone");
					return outcomes[id] ?? { kind: "stale", reason: "moved on" };
				},
			};
			deepStrictEqual(await stop(manager, "session-1"), {
				stopped: [{ id: "st_run" }, { id: "st_pause" }, { id: "st_resident" }],
				failed: [
					{ id: "st_pend", reason: "task st_pend cancel cancel_pending: host unreachable" },
					{ id: "st_gone", reason: "task st_gone cancel not_found: no such task" },
					{ id: "st_throw", reason: "task host gone" },
				],
			});
			deepStrictEqual(scopes.map((scope) => Object.entries(scope)), [[["scope", "parent-session"], ["session_id", "session-1"]]]);
			deepStrictEqual(cancels.map(([id]) => id), ["st_run", "st_pend", "st_pause", "st_gone", "st_throw", "st_resident"]);
			ok(cancels.every(([, reason]) => reason === "stopped by the user"));
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the session shutdown still suspends the session's children and the start still restores its run pause",
		run({ text }) {
			ok(text.includes("const summary = await engine.lifecycle.suspendOnSessionShutdown("));
			ok(text.includes("if (sessionId !== undefined) await runPause?.restore(sessionId)"));
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes the event bridge only; a session start registers its task source and the shutdown drops it first",
		run({ text, targets }) {
			deepStrictEqual([...targets], [BRIDGE]);
			const start = text.indexOf('pi.on("session_start", async (_payload, eventCtx) => {');
			const register = text.indexOf('ownedExecutionRegistry()?.register(sessionId, "task", () => stopOwnedTasks(engine.manager, sessionId))');
			ok(start >= 0 && register > start, "the session start registers the task source");
			const shutdown = text.indexOf('pi.on("session_shutdown", async (payload, eventCtx) => {');
			strictEqual(text.indexOf("    ownedStop?.()\n    ownedStop = undefined\n    startup?.abort()", shutdown), shutdown + 'pi.on("session_shutdown", async (payload, eventCtx) => {\n'.length);
			ok(text.includes('Reflect.get(globalThis, Symbol.for("senpi.ownedExecution"))'));
		},
	},
];

const PATCH = patchFile("omo", NAME);
// Each region is a run of added lines only, so every mutant still applies; the guards above run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+  for (const { record } of manager.list({ scope, session_id })) {", lines: 13 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [];
