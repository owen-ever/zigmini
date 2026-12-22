import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards for bug 684: contract tests count their processes by command line on the whole Mac with markers that carry a run
// id (test/fixtures/process-markers.ts). The guards start real processes with such markers and check what the count sees, also
// while another run's process with the same kind of marker runs. They take the module as a parameter so the mutation run can
// execute them against a mutated copy. node:assert is used so a killed mutant does not fail the test.

export interface Modules {
	readonly markers: typeof import("../fixtures/process-markers.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/process-markers.ts", anchor: "export const runId = ", lines: 1 },
	{ file: "test/fixtures/process-markers.ts", anchor: "export function processesNaming(" },
];

/** Runs `use` while a process whose command line names each marker runs; it waits on its open stdin and has no child, so one kill ends it. */
async function holding(markers: readonly string[], use: (pid: number) => void | Promise<void>): Promise<void> {
	const proc = Bun.spawn(["/bin/sh", "-c", "read line", ...markers], { stdin: "pipe", stdout: "ignore", stderr: "ignore" });
	try {
		await use(proc.pid);
	} finally {
		proc.kill("SIGKILL");
		await proc.exited;
	}
}

const tick = (run: string) => `guard-tick-${run}`;

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a process of this run is counted once by its marker, and not after it ended",
		run: async ({ markers }) => {
			const own = tick(markers.runId());
			await holding([own], (pid) => deepStrictEqual(markers.processesNaming(own), [pid]));
			deepStrictEqual(markers.processesNaming(own), []);
		},
	},
	{
		name: "another run's process with the same kind of marker is never counted for this run",
		run: async ({ markers }) => {
			const ownRun = markers.runId(), otherRun = markers.runId();
			notStrictEqual(ownRun, otherRun);
			await holding([tick(otherRun)], async (other) => {
				deepStrictEqual(markers.processesNaming(tick(ownRun)), []);
				await holding([tick(ownRun)], (own) => deepStrictEqual([markers.processesNaming(tick(ownRun)), markers.processesNaming(tick(otherRun))], [[own], [other]]));
			});
		},
	},
	{
		name: "the counting process itself is never counted, even when its own command line names the marker",
		run: ({ markers }) => {
			const self = Bun.spawnSync(["ps", "-o", "command=", "-p", String(process.pid)]).stdout.toString().trim();
			ok(self.length > 0);
			ok(!markers.processesNaming(self).includes(process.pid));
		},
	},
	{
		name: "run ids have nine digits over the whole range, so a marker can be a sleep fraction and runs rarely share one",
		run: ({ markers }) => {
			const ids = Array.from({ length: 2000 }, () => markers.runId());
			deepStrictEqual(ids.filter((id) => !/^\d{9}$/.test(id)), []);
			strictEqual(new Set(ids.map((id) => id[0])).size, 9);
		},
	},
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	markers: await import(join(root, "test/fixtures/process-markers.ts")),
}) as Modules;
