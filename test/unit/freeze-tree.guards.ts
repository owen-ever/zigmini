import { deepStrictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import type * as FreezeTree from "../fixtures/freeze-tree.ts";

type Modules = typeof FreezeTree;
type State = "running" | "stopped" | "zombie";

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/freeze-tree.ts", anchor: "export function freezeTree" },
];

/**
 * A process table that behaves like the kernel for the cases of bug 344. Each table read lets time pass: every helper
 * exits after the read; a running parent reaps it at once (its pid leaves the table), a stopped parent cannot (it stays as
 * a zombie, and SIGSTOP on a zombie succeeds, as on macOS). A process listed in `spawns` starts under its parent after a
 * read while that parent still runs. SIGSTOP on a pid that is not in the table fails with ESRCH, as process.kill does.
 */
class World {
	readonly procs = new Map<number, { ppid: number; state: State }>();
	readonly signals: number[] = [];
	constructor(rows: readonly [pid: number, ppid: number][], readonly helpers: readonly number[] = [], readonly spawns: readonly [pid: number, ppid: number][] = []) {
		for (const [pid, ppid] of rows) this.procs.set(pid, { ppid, state: "running" });
	}
	table = () => {
		const rows = [...this.procs].map(([pid, { ppid }]) => ({ pid, ppid }));
		for (const pid of this.helpers) {
			const proc = this.procs.get(pid);
			if (proc === undefined) continue;
			if (this.procs.get(proc.ppid)?.state === "running") this.procs.delete(pid);
			else proc.state = "zombie";
		}
		for (const [pid, ppid] of this.spawns) if (!this.procs.has(pid) && this.procs.get(ppid)?.state === "running") this.procs.set(pid, { ppid, state: "running" });
		return rows;
	};
	signal = (pid: number) => {
		const proc = this.procs.get(pid);
		if (proc === undefined) throw Object.assign(new Error("kill() failed: ESRCH: No such process"), { code: "ESRCH" });
		if (proc.state === "running") proc.state = "stopped";
		this.signals.push(pid);
	};
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a helper of the root that exits right after the table read is still stopped, as a zombie", run(m) {
		// Given the OMO host 10 with its daemon 11 and the daemon's host 12, and a short-lived helper 19 (ps, git) of 10.
		const world = new World([[10, 1], [11, 10], [12, 11], [19, 10]], [19]);
		// When the tree under 10 is frozen.
		const stopped = m.freezeTree(10, world);
		// Then every process is stopped, parent before child, and the helper's pid is still valid when it is signalled.
		deepStrictEqual(stopped, [10, 11, 19, 12]);
		deepStrictEqual(world.signals, [10, 11, 19, 12]);
		deepStrictEqual(world.procs.get(19)?.state, "zombie");
	} },
	{ name: "a helper that its still running parent reaped is not signalled", run(m) {
		// Given a helper 29 under the daemon host 12, which exits after the first read while 12 still runs.
		const world = new World([[10, 1], [11, 10], [12, 11], [29, 12]], [29]);
		// When the tree under 10 is frozen, then 29 (listed by that first read, then reaped) gets no SIGSTOP and no ESRCH.
		deepStrictEqual(m.freezeTree(10, world), [10, 11, 12]);
		deepStrictEqual(world.signals, [10, 11, 12]);
	} },
	{ name: "a process started under a running child after the first read is stopped too", run(m) {
		// Given the host 10 whose daemon 11 starts its host 12 after the first table read (11 still runs then).
		const world = new World([[10, 1], [11, 10]], [], [[12, 11]]);
		// When the tree under 10 is frozen, then 12 is found in a later read, after 11 stopped.
		deepStrictEqual(m.freezeTree(10, world), [10, 11, 12]);
		deepStrictEqual([...world.procs.values()].map((proc) => proc.state), ["stopped", "stopped", "stopped"]);
	} },
	{ name: "a process outside the tree is never signalled", run(m) {
		// Given the bridge 1 (the root's parent), a sibling 2 of the root, and another tree 30 -> 31.
		const world = new World([[1, 0], [2, 1], [10, 1], [11, 10], [30, 0], [31, 30]]);
		// When the tree under 10 is frozen, then only 10 and 11 get SIGSTOP.
		deepStrictEqual(m.freezeTree(10, world), [10, 11]);
		deepStrictEqual(world.signals, [10, 11]);
	} },
	{ name: "a root that is gone fails loudly", run(m) {
		// Given no process 10, when its tree is frozen, then the ESRCH of its SIGSTOP reaches the caller.
		throws(() => m.freezeTree(10, new World([[1, 0]])), { code: "ESRCH" });
	} },
];

export async function load(_src: string, root: string): Promise<Modules> {
	return import(join(root, "test/fixtures/freeze-tree.ts"));
}
