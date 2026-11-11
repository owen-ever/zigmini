import { deepStrictEqual, rejects, strictEqual, throws } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 270 (scripts/test-split.ts). They take the module as a parameter so the mutation run can
// execute them against a mutated copy.

export const ROOT = join(import.meta.dir, "..", "..");
export const SCRIPT_FILE = "scripts/test-split.ts";
export type Modules = typeof import("../../scripts/test-split.ts");

const entry = (file: string, bugs: unknown = [270], reason: unknown = "fixed limit") => ({ file, bugs, reason });
const list = (...items: unknown[]) => JSON.stringify(items);

function recorder(codes: Record<string, number> = {}) {
	const calls: string[][] = [];
	const lines: string[] = [];
	const runner = async (files: readonly string[]) => {
		calls.push([...files]);
		return codes[files.join(" ")] ?? 0;
	};
	return { calls, lines, runner, log: (line: string) => { lines.push(line); } };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "only unit and contract are suites", run: (m) => {
		for (const suite of ["unit", "contract"]) strictEqual(m.isSuite(suite), true);
		for (const other of [undefined, "", "e2e", "mutation", "Unit"]) strictEqual(m.isSuite(other), false);
	} },
	{ name: "suite files are the bun test file names under the suite in a stable order", run: (m) => {
		const root = mkdtempSync(join(tmpdir(), "zgw-test-split-"));
		try {
			const unit = join(root, "test/unit");
			mkdirSync(join(unit, "sub"), { recursive: true });
			mkdirSync(join(unit, "node_modules"), { recursive: true });
			mkdirSync(join(root, "test/contract"), { recursive: true });
			for (const name of ["b.test.ts", "a_test.ts", "c.spec.ts", "d_spec.js", "helper.ts", "x.guards.ts", "sub/e.test.ts",
				"node_modules/f.test.ts"]) writeFileSync(join(unit, name), "");
			writeFileSync(join(root, "test/contract/g.contract.test.ts"), "");
			deepStrictEqual(m.suiteFiles(root, "unit"),
				["test/unit/a_test.ts", "test/unit/b.test.ts", "test/unit/c.spec.ts", "test/unit/d_spec.js", "test/unit/sub/e.test.ts"]);
			deepStrictEqual(m.suiteFiles(root, "contract"), ["test/contract/g.contract.test.ts"]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	} },
	{ name: "the timing list keeps valid entries and rejects every malformed field", run: (m) => {
		deepStrictEqual(m.parseTimingList(list(entry("test/unit/a.test.ts", [264, 270]), entry("test/contract/b.contract.test.ts"))), [
			{ file: "test/unit/a.test.ts", bugs: [264, 270], reason: "fixed limit" },
			{ file: "test/contract/b.contract.test.ts", bugs: [270], reason: "fixed limit" },
		]);
		deepStrictEqual(m.parseTimingList("[]"), []);
		// Bug 299: bug number 1 is a valid positive number.
		deepStrictEqual(m.parseTimingList(list(entry("test/unit/a.test.ts", [1])))[0]!.bugs, [1]);
		for (const [text, error] of [
			['{"file":"test/unit/a.test.ts"}', "timing_list_invalid:not_array"],
			["[null]", "timing_list_invalid:0"],
			[list(entry("test/e2e/a.test.ts")), "timing_list_invalid:0:file"],
			[list(entry("test/unit/a.guards.ts")), "timing_list_invalid:0:file"],
			[list(entry("test/unit/../contract/a.test.ts")), "timing_list_invalid:0:file"],
			[list({ bugs: [270], reason: "r" }), "timing_list_invalid:0:file"],
			[list(entry("test/unit/a.test.ts", [])), "timing_list_invalid:0:bugs"],
			[list(entry("test/unit/a.test.ts", [0])), "timing_list_invalid:0:bugs"],
			[list(entry("test/unit/a.test.ts", [2.5])), "timing_list_invalid:0:bugs"],
			[list(entry("test/unit/a.test.ts", "270")), "timing_list_invalid:0:bugs"],
			[list(entry("test/unit/a.test.ts", [270], " ")), "timing_list_invalid:0:reason"],
			[list(entry("test/unit/a.test.ts", [270], 1)), "timing_list_invalid:0:reason"],
			[list(entry("test/unit/a.test.ts"), entry("test/unit/a.test.ts")), "timing_list_invalid:1:duplicate"],
		] as const) throws(() => m.parseTimingList(text), { message: error });
	} },
	{ name: "the plan moves only this suite's listed files out of the shared run", run: (m) => {
		const files = ["test/unit/a.test.ts", "test/unit/b.test.ts", "test/unit/c.test.ts"];
		const timing = m.parseTimingList(list(entry("test/unit/c.test.ts"), entry("test/unit/a.test.ts"), entry("test/contract/a.test.ts")));
		deepStrictEqual(m.plan(files, timing, "unit"), { shared: ["test/unit/b.test.ts"], alone: ["test/unit/a.test.ts", "test/unit/c.test.ts"] });
		deepStrictEqual(m.plan(["test/contract/a.test.ts", "test/contract/b.test.ts"], timing, "contract"),
			{ shared: ["test/contract/b.test.ts"], alone: ["test/contract/a.test.ts"] });
		deepStrictEqual(m.plan(files, [], "unit"), { shared: files, alone: [] });
		throws(() => m.plan(files.slice(1), timing, "unit"), { message: "timing_list_missing:test/unit/a.test.ts" });
	} },
	{ name: "the shared run goes first once, then every listed file runs alone once", run: async (m) => {
		const ok = recorder();
		strictEqual(await m.runPlan({ shared: ["s1", "s2"], alone: ["t1", "t2"] }, ok.runner, ok.log), 0);
		deepStrictEqual(ok.calls, [["s1", "s2"], ["t1"], ["t2"]]);
		deepStrictEqual(ok.lines, ["TEST_SPLIT shared files=2 exit=0", "TEST_SPLIT alone file=t1 exit=0", "TEST_SPLIT alone file=t2 exit=0",
			"TEST_SPLIT result shared=2 alone=2 failed=none"]);
		const none = recorder();
		strictEqual(await m.runPlan({ shared: [], alone: ["t1"] }, none.runner, none.log), 0);
		deepStrictEqual(none.calls, [["t1"]]);
	} },
	{ name: "any failing run fails the whole command without a retry", run: async (m) => {
		const shared = recorder({ "s1": 1 });
		strictEqual(await m.runPlan({ shared: ["s1"], alone: ["t1"] }, shared.runner, shared.log), 1);
		deepStrictEqual(shared.calls, [["s1"], ["t1"]]);
		strictEqual(shared.lines.at(-1), "TEST_SPLIT result shared=1 alone=1 failed=shared");
		const alone = recorder({ "t2": 3 });
		strictEqual(await m.runPlan({ shared: ["s1"], alone: ["t1", "t2", "t3"] }, alone.runner, alone.log), 1);
		deepStrictEqual(alone.calls, [["s1"], ["t1"], ["t2"], ["t3"]]);
		deepStrictEqual(alone.lines.slice(2), ["TEST_SPLIT alone file=t2 exit=3", "TEST_SPLIT alone file=t3 exit=0",
			"TEST_SPLIT result shared=1 alone=3 failed=t2"]);
		await rejects(m.runPlan({ shared: ["s1"], alone: [] }, async () => { throw new Error("runner_failed"); }, () => {}), { message: "runner_failed" });
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["export function isSuite", "export function suiteFiles", "export function parseTimingList", "export function plan",
		"export async function runPlan"].map((anchor) => ({ file: SCRIPT_FILE, anchor })),
	{ file: SCRIPT_FILE, anchor: "const TEST_FILE", lines: 1 },
];

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, SCRIPT_FILE)) as Modules;
