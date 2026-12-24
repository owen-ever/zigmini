import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import type * as MutationModule from "../fixtures/mutation.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 607 guards for enumerateMutants (test/fixtures/mutation.ts): every line of a region is a mutation candidate, also a
// line whose content another line of the same file repeats. The same guards run against the real module (test/unit) and
// against mutated copies (test/mutation/mutation-enumerate.test.ts).
// Work 63902443: the ZGW_MUTATION_ID filter of sampleMutants, which ran all new "#copy<n>" mutants of every suite.

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/mutation.ts", anchor: "export function enumerateMutants" },
	{ file: "test/fixtures/mutation.ts", anchor: "function matchingId" },
	{ file: "test/fixtures/mutation.ts", anchor: "export function sampleMutants" },
	{ file: "test/fixtures/mutation.ts", anchor: "export function requireOperators" },
];

const FIXTURE = "test/fixtures/mutation-duplicate-lines.txt";
const FIRST: MutationRegion = { file: FIXTURE, anchor: "function first" };
const FIRST_HEAD: MutationRegion = { file: FIXTURE, anchor: "function first", lines: 3 };
const SECOND: MutationRegion = { file: FIXTURE, anchor: "function second" };
const TYPES = "test/fixtures/mutation-type-lines.ts";
const GUARD = "if (a === b) return null;";

type Module = typeof MutationModule;

export const load = async (_src: string, root: string): Promise<Module> =>
	await import(join(root, "test/fixtures/mutation.ts")) as Module;

function idsAndLines(m: Module, regions: readonly MutationRegion[]): [string, number][] {
	return m.enumerateMutants(regions).map((mutant) => [mutant.id.slice(`${mutant.file}#`.length), mutant.line]);
}

/** Runs `run` with the sampling variables set as given (undefined removes one) and restores them after. */
function withSamplingEnv<T>(values: Readonly<Record<"ZGW_MUTATION_ID" | "ZGW_MUTATION_SLICE", string | undefined>>, run: () => T): T {
	const saved = { ZGW_MUTATION_ID: process.env.ZGW_MUTATION_ID, ZGW_MUTATION_SLICE: process.env.ZGW_MUTATION_SLICE };
	const apply = (next: typeof values) => {
		for (const [key, value] of Object.entries(next)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	};
	apply(values);
	try {
		return run();
	} finally {
		apply(saved);
	}
}

const SAMPLING_CANDIDATES = [{ id: "a#x" }, { id: "a#x#copy2" }, { name: "no id" }, { id: "b#y#copy3" }, { id: 7 }];
const sampledIds = (m: Module, count: number) =>
	m.sampleMutants<Record<string, unknown>>(SAMPLING_CANDIDATES, 11, count).map((each) => String(each.id ?? each.name)).sort();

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
	{ name: "ZGW_MUTATION_ID returns every candidate with a matching string id, whatever the count", run: (m) => {
		for (const count of [1, 10]) {
			deepStrictEqual(withSamplingEnv({ ZGW_MUTATION_ID: "#copy\\d+$", ZGW_MUTATION_SLICE: undefined }, () => sampledIds(m, count)),
				["a#x#copy2", "b#y#copy3"]);
		}
		deepStrictEqual(withSamplingEnv({ ZGW_MUTATION_ID: "^a#x$", ZGW_MUTATION_SLICE: undefined }, () => sampledIds(m, 3)), ["a#x"]);
	} },
	{ name: "without ZGW_MUTATION_ID the sample keeps count candidates and slices cover all once", run: (m) => {
		const all = ["7", "a#x", "a#x#copy2", "b#y#copy3", "no id"];
		deepStrictEqual(withSamplingEnv({ ZGW_MUTATION_ID: undefined, ZGW_MUTATION_SLICE: undefined }, () => sampledIds(m, 10)), all);
		deepStrictEqual(withSamplingEnv({ ZGW_MUTATION_ID: undefined, ZGW_MUTATION_SLICE: undefined }, () => sampledIds(m, 2)).length, 2);
		deepStrictEqual(withSamplingEnv({ ZGW_MUTATION_ID: undefined, ZGW_MUTATION_SLICE: "1/1" }, () => sampledIds(m, 1)), all);
		const halves = ["1/2", "2/2"].map((slice) => withSamplingEnv({ ZGW_MUTATION_ID: undefined, ZGW_MUTATION_SLICE: slice }, () => sampledIds(m, 1)));
		deepStrictEqual([halves[0]!.length, halves[1]!.length].sort(), [2, 3]);
		deepStrictEqual([...halves[0]!, ...halves[1]!].sort(), all);
	} },
	// Bug 752: scripts/mutation-select.ts asks a file in this mode; an operator of its own that changes nothing has lost its code.
	{ name: "in the anchors-only mode an own operator without a match is an error, a shared one is not", run: (m) => {
		const own = (name: string, pattern: RegExp) => ({ name, pattern, replace: () => "" });
		const gone = own("gone", /no such code/g), other = own("other", /nor this/g), used = own("used", /const same/g);
		const idle = () => m.enumerateMutants([FIRST], [m.RELATIONAL_FLIP, m.NUMBER_SHIFT, used, gone, other]);
		strictEqual(idle().filter(({ operator }) => operator === "used").length, 1);
		process.env[m.ANCHORS_ONLY] = "1";
		try {
			throws(idle, { message: "mutation_operator_without_target:gone,other" });
			strictEqual(m.enumerateMutants([FIRST], [m.RELATIONAL_FLIP, m.NUMBER_SHIFT, used]).filter(({ operator }) => operator === "used").length, 1);
		} finally {
			delete process.env[m.ANCHORS_ONLY];
		}
	} },
	// Bug 773: a mutant of a type or a comment gives the same JavaScript, so no guard can kill it.
	{ name: "a mutant that changes only a type or a comment is no candidate, one beside it on the same line is", run: (m) => {
		const regions = [{ file: TYPES, anchor: "export interface Held", lines: 1 }, { file: TYPES, anchor: "export function settle" }];
		deepStrictEqual(m.enumerateMutants(regions, [m.NUMBER_SHIFT]).map(({ line, operator, id }) => `${line} ${operator} ${id.split("#")[2]}`), [
			"3 number-shift 2",
			"5 equality-flip 0", "5 literal-swap 0", "5 return-change 0", "5 statement-deletion 0",
			"6 boolean-flip 0",
			"7 number-shift 0",
			"8 logical-flip 0", "8 negation-removal 0", "8 boolean-flip 0", "8 statement-deletion 0",
		]);
	} },
	{ name: "a repeated line's mutant changes that line only", run: (m) => {
		const mutant = m.enumerateMutants([FIRST]).find((each) => each.line === 9 && each.operator === "equality-flip");
		deepStrictEqual(mutant && { file: mutant.file, before: mutant.before, after: mutant.after },
			{ file: FIXTURE, before: "\tif (a === b) return null;", after: "\tif (a !== b) return null;" });
	} },
];
