import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as WebModule from "../../web/gc.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for improvement 142 (web/gc.js, the 정리 전체 선택 box). They take the module as a parameter so
// the mutation run can execute them against a mutated copy.

export type Modules = typeof WebModule;

const state = (hidden: boolean, checked: boolean, indeterminate: boolean) => ({ hidden, checked, indeterminate });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "with no rows the 전체 선택 box is hidden and neither checked nor indeterminate", run: (m) => {
		deepStrictEqual(m.selectAllState(0, 0), state(true, false, false));
	} },
	{ name: "the 전체 선택 box is clear with none ticked, indeterminate with some and checked with all", run: (m) => {
		deepStrictEqual(m.selectAllState(0, 1), state(false, false, false));
		deepStrictEqual(m.selectAllState(0, 3), state(false, false, false));
		deepStrictEqual(m.selectAllState(1, 2), state(false, false, true));
		deepStrictEqual(m.selectAllState(2, 3), state(false, false, true));
		deepStrictEqual(m.selectAllState(1, 1), state(false, true, false));
		deepStrictEqual(m.selectAllState(3, 3), state(false, true, false));
	} },
	{ name: "a click ticks every row from none or some ticked, and clears them all when all were ticked", run: (m) => {
		deepStrictEqual([m.selectAllTarget(0, 3), m.selectAllTarget(2, 3), m.selectAllTarget(0, 1)], [true, true, true]);
		strictEqual(m.selectAllTarget(3, 3), false);
		strictEqual(m.selectAllTarget(1, 1), false);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/gc.js", anchor: "export function selectAllState(" },
	{ file: "web/gc.js", anchor: "export function selectAllTarget(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "i18n.js"));
	i18n.setLanguage("ko");
	return await import(join(root, "gc.js")) as Modules;
};
