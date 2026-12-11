import { deepStrictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as MutationModule from "../fixtures/mutation.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 607 guards for enumerateMutants (test/fixtures/mutation.ts): every line of a region is a mutation candidate, also a
// line whose content another line of the same file repeats. The same guards run against the real module (test/unit) and
// against mutated copies (test/mutation/mutation-enumerate.test.ts).

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/mutation.ts", anchor: "export function enumerateMutants" },
];

const FIXTURE = "test/fixtures/mutation-duplicate-lines.txt";
const FIRST: MutationRegion = { file: FIXTURE, anchor: "function first" };
const FIRST_HEAD: MutationRegion = { file: FIXTURE, anchor: "function first", lines: 3 };
const SECOND: MutationRegion = { file: FIXTURE, anchor: "function second" };
const GUARD = "if (a === b) return null;";

type Module = typeof MutationModule;

export const load = async (_src: string, root: string): Promise<Module> =>
	await import(join(root, "test/fixtures/mutation.ts")) as Module;

function idsAndLines(m: Module, regions: readonly MutationRegion[]): [string, number][] {
	return m.enumerateMutants(regions).map((mutant) => [mutant.id.slice(`${mutant.file}#`.length), mutant.line]);
}

const guardMutants = (line: number, copy = "") => [
	[`equality-flip#0#${GUARD}${copy}`, line],
	[`return-change#0#${GUARD}${copy}`, line],
	[`statement-deletion#0#${GUARD}${copy}`, line],
] as [string, number][];

export const GUARDS: readonly Guard<Module>[] = [
	{ name: "a repeated line gets its own mutants; the first keeps the old id, comments and unbalanced lines give none", run: (m) => deepStrictEqual(idsAndLines(m, [FIRST]), [
		...guardMutants(3),
		["equality-flip#0#const same = a === b;", 4],
		...guardMutants(9, "#copy2"),
	]) },
	{ name: "a line seen again through an overlapping region counts once", run: (m) =>
		deepStrictEqual(idsAndLines(m, [FIRST, FIRST_HEAD]), idsAndLines(m, [FIRST])) },
	{ name: "copies are numbered per file across regions in enumeration order", run: (m) => {
		deepStrictEqual(idsAndLines(m, [FIRST, SECOND]), [...idsAndLines(m, [FIRST]), ...guardMutants(13, "#copy3")]);
		deepStrictEqual(idsAndLines(m, [SECOND, FIRST]).map(([id, line]) => `${line}:${/#(copy\d+)$/.exec(id)?.[1] ?? "first"}`),
			["13:first", "13:first", "13:first", "3:copy2", "3:copy2", "3:copy2", "4:first", "9:copy3", "9:copy3", "9:copy3"]);
	} },
	{ name: "a repeated line's mutant changes that line only", run: (m) => {
		const mutant = m.enumerateMutants([FIRST]).find((each) => each.line === 9 && each.operator === "equality-flip");
		deepStrictEqual(mutant && { file: mutant.file, before: mutant.before, after: mutant.after },
			{ file: FIXTURE, before: "\tif (a === b) return null;", after: "\tif (a !== b) return null;" });
	} },
];
