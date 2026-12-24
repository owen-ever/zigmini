import { deepStrictEqual, rejects, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Mutation guard tests for bug 270 (scripts/test-split.ts). They take the module as a parameter so the mutation run can
// execute them against a mutated copy.

export const ROOT = join(import.meta.dir, "..", "..");
export const SCRIPT_FILE = "scripts/test-split.ts";
export type Modules = typeof import("../../scripts/test-split.ts");

const entry = (file: string, bugs: unknown = [270], reason: unknown = "fixed limit") => ({ file, bugs, reason });
const parkedEntry = (file: string, reason: unknown = "locked") => ({ file, reason });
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

/** Bug 469: a run temp folder that records its removals instead of touching the disk. */
function fakeTemp(m: Modules, lines: string[], failure?: Error) {
	const removed: string[] = [];
	const temp = m.runTemp(() => "/fake/zgw-test-a", (dir) => {
		removed.push(dir);
		if (failure) throw failure;
	}, (line) => { lines.push(line); });
	return { temp, removed };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "only unit and contract are suites", run: (m) => {
		for (const suite of ["unit", "contract"]) strictEqual(m.isSuite(suite), true);
		for (const other of [undefined, "", "e2e", "mutation", "Unit"]) strictEqual(m.isSuite(other), false);
	} },
	{ name: "a run is one suite, the parked files or the engine source files", run: (m) => {
		for (const mode of ["unit", "contract", "parked", "engine-source"]) strictEqual(m.isMode(mode), true);
		for (const other of [undefined, "", "engine", "all"]) strictEqual(m.isMode(other), false);
	} },
	{ name: "the engine source run has each of its files alone, and no other run has them", run: (m) => {
		const root = mkdtempSync(join(tmpdir(), "zgw-test-split-"));
		try {
			for (const [suite, name] of [["unit", "a"], ["contract", "b"], ["engine-source", "two"], ["engine-source", "one"]] as const) {
				mkdirSync(join(root, "test", suite), { recursive: true });
				writeFileSync(join(root, "test", suite, `${name}.test.ts`), "");
			}
			for (const file of [m.LIST_FILE, m.PARKED_FILE]) writeFileSync(join(root, file), "[]");
			deepStrictEqual(m.workOf(root, "engine-source"), { shared: [], alone: ["test/engine-source/one.test.ts", "test/engine-source/two.test.ts"], parked: [] });
			deepStrictEqual([m.workOf(root, "unit"), m.workOf(root, "contract"), m.workOf(root, "parked")].flatMap(({ shared, alone, parked }) => [...shared, ...alone, ...parked]),
				["test/unit/a.test.ts", "test/contract/b.test.ts"]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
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
	{ name: "the parked list keeps files with their reasons and rejects every malformed field", run: (m) => {
		deepStrictEqual(m.parseParkedList(list(parkedEntry("test/contract/a.contract.test.ts"), parkedEntry("test/unit/b.test.ts", "r"))), [
			{ file: "test/contract/a.contract.test.ts", reason: "locked" },
			{ file: "test/unit/b.test.ts", reason: "r" },
		]);
		for (const [text, error] of [
			['{"file":"test/unit/a.test.ts"}', "parked_list_invalid:not_array"],
			["[null]", "parked_list_invalid:0"],
			[list(parkedEntry("test/mutation/a.test.ts")), "parked_list_invalid:0:file"],
			[list(parkedEntry("test/contract/a.contract.inproc.ts")), "parked_list_invalid:0:file"],
			[list(parkedEntry("test/contract/../unit/a.test.ts")), "parked_list_invalid:0:file"],
			[list({ file: "test/unit/a.test.ts" }), "parked_list_invalid:0:reason"],
			[list(parkedEntry("test/unit/a.test.ts", " ")), "parked_list_invalid:0:reason"],
			[list(parkedEntry("test/unit/a.test.ts"), parkedEntry("test/unit/a.test.ts")), "parked_list_invalid:1:duplicate"],
		] as const) throws(() => m.parseParkedList(text), { message: error });
	} },
	{ name: "the plan moves only this suite's listed files out of the shared run", run: (m) => {
		const files = ["test/unit/a.test.ts", "test/unit/b.test.ts", "test/unit/c.test.ts"];
		const timing = m.parseTimingList(list(entry("test/unit/c.test.ts"), entry("test/unit/a.test.ts"), entry("test/contract/a.test.ts")));
		deepStrictEqual(m.plan(files, timing, [], "unit"), { shared: ["test/unit/b.test.ts"], alone: ["test/unit/a.test.ts", "test/unit/c.test.ts"], parked: [] });
		deepStrictEqual(m.plan(["test/contract/a.test.ts", "test/contract/b.test.ts"], timing, [], "contract"),
			{ shared: ["test/contract/b.test.ts"], alone: ["test/contract/a.test.ts"], parked: [] });
		deepStrictEqual(m.plan(files, [], [], "unit"), { shared: files, alone: [], parked: [] });
		throws(() => m.plan(files.slice(1), timing, [], "unit"), { message: "timing_list_missing:test/unit/a.test.ts" });
	} },
	{ name: "the plan leaves this suite's parked files out, and refuses a missing file and a file in both lists", run: (m) => {
		const files = ["test/unit/a.test.ts", "test/unit/b.test.ts", "test/unit/c.test.ts"];
		const timing = m.parseTimingList(list(entry("test/unit/c.test.ts")));
		const parked = m.parseParkedList(list(parkedEntry("test/unit/b.test.ts"), parkedEntry("test/contract/z.test.ts")));
		deepStrictEqual(m.plan(files, timing, parked, "unit"), { shared: ["test/unit/a.test.ts"], alone: ["test/unit/c.test.ts"], parked: ["test/unit/b.test.ts"] });
		throws(() => m.plan(["test/contract/y.test.ts"], timing, parked, "contract"), { message: "parked_list_missing:test/contract/z.test.ts" });
		// A file in both lists is refused by the run of either suite.
		const both = m.parseParkedList(list(parkedEntry("test/unit/c.test.ts")));
		for (const suite of ["unit", "contract"] as const) {
			throws(() => m.plan(suite === "unit" ? files : [], timing, both, suite), { message: "test_lists_overlap:test/unit/c.test.ts" });
		}
	} },
	{ name: "a suite run leaves the parked files of the checkout out, and the parked run has exactly those files", run: (m) => {
		const root = mkdtempSync(join(tmpdir(), "zgw-test-split-"));
		try {
			for (const suite of ["unit", "contract"]) {
				mkdirSync(join(root, "test", suite), { recursive: true });
				for (const name of ["kept.test.ts", "parked.test.ts", "timed.test.ts"]) writeFileSync(join(root, "test", suite, name), "");
			}
			writeFileSync(join(root, m.LIST_FILE), list(entry("test/contract/timed.test.ts")));
			writeFileSync(join(root, m.PARKED_FILE), list(parkedEntry("test/contract/parked.test.ts"), parkedEntry("test/unit/parked.test.ts")));
			deepStrictEqual(m.workOf(root, "unit"), { shared: ["test/unit/kept.test.ts", "test/unit/timed.test.ts"], alone: [], parked: ["test/unit/parked.test.ts"] });
			deepStrictEqual(m.workOf(root, "contract"),
				{ shared: ["test/contract/kept.test.ts"], alone: ["test/contract/timed.test.ts"], parked: ["test/contract/parked.test.ts"] });
			deepStrictEqual(m.workOf(root, "parked"), { shared: ["test/unit/parked.test.ts", "test/contract/parked.test.ts"], alone: [], parked: [] });
			rmSync(join(root, "test/unit/parked.test.ts"));
			throws(() => m.workOf(root, "parked"), { message: "parked_list_missing:test/unit/parked.test.ts" });
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	} },
	{ name: "bug 729: the document reader is prepared only for a run whose files reach it and where Swift is available", run: (m) => {
		const root = mkdtempSync(join(tmpdir(), "zgw-test-split-"));
		try {
			for (const [file, text] of [
				["test/fixtures/attachments/documents/native-harness.ts", ""],
				["test/fixtures/guards.ts", 'import { build } from "./attachments/documents/native-harness.ts";'],
				["test/unit/plain.test.ts", 'import { test } from "bun:test";'],
				["test/unit/reads.test.ts", 'import { GUARDS } from "../fixtures/guards.ts";'],
				["test/contract/isolated.test.ts", 'isolatedContract(join(import.meta.dir, "isolated.inproc.ts"), 1);'],
				["test/contract/isolated.inproc.ts", 'import { build } from "../fixtures/attachments/documents/native-harness.ts";'],
			] as const) {
				mkdirSync(join(root, file, ".."), { recursive: true });
				writeFileSync(join(root, file), text);
			}
			const needs = (work: Partial<Record<"shared" | "alone" | "parked", string[]>>, available = true) =>
				m.needsNativeBuild(root, { shared: [], alone: [], parked: [], ...work }, () => available);
			strictEqual(needs({ shared: ["test/unit/plain.test.ts", "test/unit/reads.test.ts"] }), true);
			strictEqual(needs({ alone: ["test/contract/isolated.test.ts"] }), true);
			strictEqual(needs({ shared: ["test/unit/plain.test.ts"], parked: ["test/unit/reads.test.ts"] }), false);
			strictEqual(needs({ shared: ["test/unit/reads.test.ts"] }, false), false);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	} },
	{ name: "the shared run goes first once, then every listed file runs alone once", run: async (m) => {
		const ok = recorder();
		strictEqual(await m.runPlan({ shared: ["s1", "s2"], alone: ["t1", "t2"], parked: ["p1"] }, ok.runner, ok.log), 0);
		deepStrictEqual(ok.calls, [["s1", "s2"], ["t1"], ["t2"]]);
		deepStrictEqual(ok.lines, ["TEST_SPLIT shared files=2 exit=0", "TEST_SPLIT alone file=t1 exit=0", "TEST_SPLIT alone file=t2 exit=0",
			"TEST_SPLIT parked files=1 left out of this run; run them with: bun run test:parked", "TEST_SPLIT result shared=2 alone=2 failed=none"]);
		const none = recorder();
		strictEqual(await m.runPlan({ shared: [], alone: ["t1"], parked: [] }, none.runner, none.log), 0);
		deepStrictEqual(none.calls, [["t1"]]);
	} },
	{ name: "any failing run fails the whole command without a retry", run: async (m) => {
		const shared = recorder({ "s1": 1 });
		strictEqual(await m.runPlan({ shared: ["s1"], alone: ["t1"], parked: [] }, shared.runner, shared.log), 1);
		deepStrictEqual(shared.calls, [["s1"], ["t1"]]);
		strictEqual(shared.lines.at(-1), "TEST_SPLIT result shared=1 alone=1 failed=shared");
		const alone = recorder({ "t2": 3 });
		strictEqual(await m.runPlan({ shared: ["s1"], alone: ["t1", "t2", "t3"], parked: [] }, alone.runner, alone.log), 1);
		deepStrictEqual(alone.calls, [["s1"], ["t1"], ["t2"], ["t3"]]);
		deepStrictEqual(alone.lines.slice(2), ["TEST_SPLIT alone file=t2 exit=3", "TEST_SPLIT alone file=t3 exit=0",
			"TEST_SPLIT parked files=0 left out of this run; run them with: bun run test:parked", "TEST_SPLIT result shared=1 alone=3 failed=t2"]);
		await rejects(m.runPlan({ shared: ["s1"], alone: [], parked: [] }, async () => { throw new Error("runner_failed"); }, () => {}), { message: "runner_failed" });
	} },
	{ name: "bug 469: the files run in the run temp folder, which is removed once after a pass", run: async (m) => {
		const ok = recorder();
		const { temp, removed } = fakeTemp(m, ok.lines);
		const seen: string[] = [];
		strictEqual(await m.runInTemp({ shared: ["s1"], alone: ["t1"], parked: [] }, temp, (tmp) => { seen.push(tmp); return ok.runner; }, ok.log), 0);
		deepStrictEqual(seen, ["/fake/zgw-test-a"]);
		deepStrictEqual(ok.calls, [["s1"], ["t1"]]);
		deepStrictEqual(removed, ["/fake/zgw-test-a"]);
		deepStrictEqual(ok.lines.slice(-2), ["TEST_SPLIT result shared=1 alone=1 failed=none", "TEST_SPLIT temp removed"]);
		// A second end (the signal path after the normal path) removes nothing more and keeps the result.
		strictEqual(temp.end(), true);
		deepStrictEqual(removed, ["/fake/zgw-test-a"]);
	} },
	{ name: "bug 469: the run temp folder is removed after a failing file and after a runner that throws", run: async (m) => {
		const failing = recorder({ "t1": 1 });
		const first = fakeTemp(m, failing.lines);
		strictEqual(await m.runInTemp({ shared: [], alone: ["t1"], parked: [] }, first.temp, () => failing.runner, failing.log), 1);
		deepStrictEqual(first.removed, ["/fake/zgw-test-a"]);
		const lines: string[] = [];
		const second = fakeTemp(m, lines);
		await rejects(m.runInTemp({ shared: ["s1"], alone: [], parked: [] }, second.temp, () => async () => { throw new Error("runner_failed"); }, () => {}),
			{ message: "runner_failed" });
		deepStrictEqual(second.removed, ["/fake/zgw-test-a"]);
		deepStrictEqual(lines, ["TEST_SPLIT temp removed"]);
	} },
	{ name: "bug 469: a failed removal fails a passing run once and names the error", run: async (m) => {
		const ok = recorder();
		const { temp, removed } = fakeTemp(m, ok.lines, new Error("owned_temp_not_owner:/fake/zgw-test-a"));
		strictEqual(await m.runInTemp({ shared: ["s1"], alone: [], parked: [] }, temp, () => ok.runner, ok.log), 1);
		strictEqual(ok.lines.at(-1), "TEST_SPLIT temp_cleanup_failed owned_temp_not_owner:/fake/zgw-test-a");
		strictEqual(temp.end(), false);
		deepStrictEqual(removed, ["/fake/zgw-test-a"]);
		strictEqual(ok.lines.filter((line) => line.startsWith("TEST_SPLIT temp")).length, 1);
	} },
	{ name: "bug 469: a child gets TMPDIR in the run temp folder and no production install variable", run: (m) => {
		const env = m.runEnv({ PATH: "/bin", TMPDIR: "/var/folders/xx/T/", ZGW_DATA_DIR: "/installed/data" }, "/tmp/zgw-test-a");
		strictEqual(env.TMPDIR, "/tmp/zgw-test-a/");
		strictEqual(env.PATH, "/bin");
		strictEqual("ZGW_DATA_DIR" in env, false);
	} },
	{ name: "bug 469: what a file leaves in a real run temp folder goes with the folder", run: async (m) => {
		const lines: string[] = [];
		const temp = m.runTemp(() => mkdtempSync(join(tmpdir(), "zgw-test-split-run-")), (dir) => removeOwnedTemp(dir), (line) => { lines.push(line); });
		const left = join(temp.dir, "collaboration-store-a", "gateway.sqlite");
		strictEqual(await m.runInTemp({ shared: ["s1"], alone: [], parked: [] }, temp, (tmp) => async () => {
			mkdirSync(join(tmp, "collaboration-store-a"));
			writeFileSync(left, "left by a fixture");
			return 0;
		}, () => {}), 0);
		strictEqual(existsSync(temp.dir), false);
		deepStrictEqual(lines, ["TEST_SPLIT temp removed"]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["export function isSuite", "export function isMode", "export function suiteFiles", "function listEntries", "export function parseTimingList", "export function parseParkedList",
		"export function plan", "export function workOf",
		"export async function runPlan", "export function runTemp", "export async function runInTemp", "export function runEnv", "export function needsNativeBuild"].map((anchor) => ({ file: SCRIPT_FILE, anchor })),
	{ file: SCRIPT_FILE, anchor: "const TEST_FILE", lines: 1 },
];

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, SCRIPT_FILE)) as Modules;
