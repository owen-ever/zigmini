import { deepStrictEqual, ok, throws } from "node:assert/strict";
import { join } from "node:path";
import type * as SafeModule from "../../src/runtime/process-tree.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 136 guards for the signal targets, which improvement 514 todo 8 moved from test/fixtures/mutation-safe.ts to
// src/runtime/process-tree.ts so the heavy-slot runner stops its command tree with them. They call only the pure target
// functions and killTree with a fake process table and a fake signal function, so a mutant can never signal a real process.

const FILE = "src/runtime/process-tree.ts";
export const REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "function protectedPids" },
	{ file: FILE, anchor: "export function treeTargets" },
	{ file: FILE, anchor: "export function groupTarget" },
	{ file: FILE, anchor: "export function childTree" },
];
export const COPY = [FILE] as const;

// 1 launchd; 10 login shell; 20 self; 500 gateway (outside); 900 child of self; 901, 903 its tree; 902 orphan in group 900.
const SELF = 20;
const TABLE = ["1 0 1", "10 1 10", "20 10 10", "500 1 500", "501 500 500", "900 20 900", "901 900 900", "902 1 900", "903 901 903"].join("\n");
const sorted = (set: Set<number>) => [...set].sort((a, b) => a - b);

export const load = async (_src: string, root: string): Promise<typeof SafeModule> =>
	await import(join(root, FILE)) as typeof SafeModule;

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
		name: "514: childTree is the tree of a direct child, empty for a gone pid or one that is not a child, and refuses a protected root",
		run: (m) => {
			deepStrictEqual(sorted(m.childTree(TABLE, 900, SELF)), [900, 901, 903]);
			for (const pid of [4242, 501, 902]) deepStrictEqual(sorted(m.childTree(TABLE, pid, SELF)), [], `pid ${pid}`);
			for (const pid of [1, 10, SELF]) throws(() => m.childTree(TABLE, pid, SELF), /mutation_kill_refused/, `pid ${pid}`);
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
