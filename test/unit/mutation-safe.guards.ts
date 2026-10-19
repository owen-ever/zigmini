import { deepStrictEqual, ok, throws } from "node:assert/strict";
import { join } from "node:path";
import type * as SafeModule from "../fixtures/mutation-safe.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 136 guards for the signal targets in test/fixtures/mutation-safe.ts. They call only the pure target functions and
// killTree with a fake process table and a fake signal function, so a mutant can never signal a real process.

export const REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/mutation-safe.ts", anchor: "function protectedPids" },
	{ file: "test/fixtures/mutation-safe.ts", anchor: "export function treeTargets" },
	{ file: "test/fixtures/mutation-safe.ts", anchor: "export function groupTarget" },
];
export const COPY = ["test/fixtures/mutation-safe.ts"] as const;

// 1 launchd; 10 login shell; 20 self; 500 gateway (outside); 900 child of self; 901, 903 its tree; 902 orphan in group 900.
const SELF = 20;
const TABLE = ["1 0 1", "10 1 10", "20 10 10", "500 1 500", "501 500 500", "900 20 900", "901 900 900", "902 1 900", "903 901 903"].join("\n");
const sorted = (set: Set<number>) => [...set].sort((a, b) => a - b);

export const load = async (_src: string, root: string): Promise<typeof SafeModule> =>
	await import(join(root, "test/fixtures/mutation-safe.ts")) as typeof SafeModule;

export const GUARDS: readonly Guard<typeof SafeModule>[] = [
	{ name: "tree of a direct child", run: (m) => deepStrictEqual(sorted(m.treeTargets(TABLE, 900, SELF)), [900, 901, 903]) },
	{ name: "a gone root gives an empty tree", run: (m) => deepStrictEqual(sorted(m.treeTargets(TABLE, 4242, SELF)), []) },
	{
		name: "protected and foreign roots are refused",
		run: (m) => { for (const root of [0, 1, 10, SELF, 500, 501, 901]) throws(() => m.treeTargets(TABLE, root, SELF), /mutation_kill_refused/, `root ${root}`); },
	},
	{
		name: "a protected pid listed under the tree is left out",
		run: (m) => deepStrictEqual(sorted(m.treeTargets(["1 901 1", "10 1 10", "20 10 10", "900 20 900", "901 900 900"].join("\n"), 900, SELF)), [900, 901]),
	},
	{
		name: "a parent cycle above self ends the ancestor walk",
		run: (m) => deepStrictEqual(sorted(m.treeTargets(["10 20 10", "20 10 10", "900 20 900"].join("\n"), 900, SELF)), [900]),
	},
	{ name: "group of a child", run: (m) => { deepStrictEqual(m.groupTarget(TABLE, 900, SELF), 900); deepStrictEqual(m.groupTarget(TABLE, 4242, SELF), null); } },
	{
		name: "protected groups are refused",
		run: (m) => {
			for (const pid of [0, 1, 10, SELF]) throws(() => m.groupTarget(TABLE, pid, SELF), /mutation_kill_refused/, `group ${pid}`);
			throws(() => m.groupTarget(["1 0 1", "10 1 900", "20 10 20", "900 20 900"].join("\n"), 900, SELF), /mutation_kill_refused/, "group holding an ancestor");
		},
	},
	{
		name: "killTree signals only the tree",
		run: async (m) => {
			const sent: number[] = [];
			await m.killTree(900, { ps: async () => TABLE, self: SELF, kill: (pid) => { sent.push(Math.abs(pid)); } });
			deepStrictEqual([...new Set(sent)].sort((a, b) => a - b), [900, 901, 903]);
			ok(sent.length > 0);
		},
	},
];
