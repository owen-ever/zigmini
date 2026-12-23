import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type * as OwnedTemp from "../fixtures/owned-temp.ts";
import type * as Runner from "../../scripts/windows-tests.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 700 guards for the Windows test base: the Windows branches of test/fixtures/owned-temp.ts, driven on this Mac
// by passing the platform, with the Mac result of each branch pinned beside it, and the verdict, environment, list and stop
// rules of scripts/windows-tests.ts. Every file guard works in its own sandbox under the os temp folder.

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/owned-temp.ts", anchor: "function defaultRoots(" },
	{ file: "test/fixtures/owned-temp.ts", anchor: "function strictlyInside(" },
	{ file: "test/fixtures/owned-temp.ts", anchor: "if (path.split(isWindows(platform)", lines: 1 },
	{ file: "test/fixtures/owned-temp.ts", anchor: "if (!isWindows(platform) && stat.uid", lines: 1 },
	{ file: "scripts/windows-tests.ts", anchor: "export function parseList(" },
	{ file: "scripts/windows-tests.ts", anchor: "export function expandList(", lines: 14 },
	{ file: "scripts/windows-tests.ts", anchor: "export function junitCounts(" },
	{ file: "scripts/windows-tests.ts", anchor: "export function fileVerdict(" },
	{ file: "scripts/windows-tests.ts", anchor: "export function runEnv(" },
	{ file: "scripts/windows-tests.ts", anchor: "export function windowsStop(" },
];
export const COPY = ["test/fixtures/owned-temp.ts", "scripts/windows-tests.ts"] as const;

export type Modules = { readonly owned: typeof OwnedTemp; readonly runner: typeof Runner };

export const load = async (_src: string, root: string): Promise<Modules> => ({
	owned: await import(join(root, "test/fixtures/owned-temp.ts")) as typeof OwnedTemp,
	runner: await import(join(root, "scripts/windows-tests.ts")) as typeof Runner,
});

function inBox(run: (temp: string, folder: (name?: string) => string) => void): void {
	const base = realpathSync(mkdtempSync(join(tmpdir(), "zgw-testbase-guard-")));
	try {
		const temp = join(base, "tmp");
		mkdirSync(temp);
		run(temp, (name = "case-") => mkdtempSync(join(temp, name)));
	} finally {
		rmSync(base, { recursive: true });
	}
}

const other = () => process.getuid!() + 1;
const SUITES = (tests: number, failures: number, errors = 0) =>
	`<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="bun test" tests="${tests}" assertions="${tests}" failures="${failures}" errors="${errors}" skipped="0" time="0.1">\n</testsuites>\n`;

export const GUARDS: readonly Guard<Modules>[] = [
	{
		// Windows gives every file uid 0 and the user uid -1, so the owner check would refuse every folder there.
		name: "on Windows a folder of another uid is removed; on the Mac it is refused",
		run: ({ owned }) => inBox((temp, folder) => {
			const mac = folder(), windows = folder();
			throws(() => owned.removeOwnedTemp(mac, { tempRoots: [temp], uid: other() }, "darwin"), /^Error: owned_temp_not_owner:/);
			ok(existsSync(mac));
			owned.removeOwnedTemp(windows, { tempRoots: [temp], uid: other() }, "win32");
			strictEqual(existsSync(windows), false);
		}),
	},
	{
		name: "on Windows the default root is the os temp folder only; on the Mac /private/tmp is one too",
		run: ({ owned }) => {
			const inTmp = () => realpathSync(mkdtempSync(join("/private/tmp", "zgw-testbase-")));
			const windows = inTmp(), mac = inTmp();
			try {
				throws(() => owned.removeOwnedTemp(windows, {}, "win32"), /^Error: owned_temp_outside_temp_roots:/);
				ok(existsSync(windows));
				owned.removeOwnedTemp(mac, {}, "darwin");
				strictEqual(existsSync(mac), false);
			} finally {
				for (const dir of [windows, mac]) if (existsSync(dir)) rmSync(dir, { recursive: true });
			}
			const inOsTemp = mkdtempSync(join(tmpdir(), "zgw-testbase-os-"));
			try {
				owned.removeOwnedTemp(inOsTemp, {}, "win32");
				strictEqual(existsSync(inOsTemp), false);
			} finally {
				if (existsSync(inOsTemp)) rmSync(inOsTemp, { recursive: true });
			}
		},
	},
	{
		// A backslash separates folders on Windows only; on the Mac it is a letter of the name.
		// The Mac looks the name up and finds no such file.
		name: "on Windows a .. between backslashes is refused; on the Mac it is part of a name",
		run: ({ owned }) => inBox((temp, folder) => {
			const first = folder(), second = folder();
			const path = `${first}\\..\\${basename(second)}`;
			throws(() => owned.removeOwnedTemp(path, { tempRoots: [temp] }, "win32"), /^Error: owned_temp_dot_dot_path:/);
			throws(() => owned.removeOwnedTemp(path, { tempRoots: [temp] }, "darwin"), (error: NodeJS.ErrnoException) => error.code === "ENOENT");
			ok(existsSync(first) && existsSync(second));
		}),
	},
	{
		name: "on Windows and on the Mac only a path strictly inside a temp root is removed; relative paths are refused",
		run: ({ owned }) => inBox((temp, folder) => {
			for (const platform of ["win32", "darwin"]) {
				const lookalike = `${temp}-${platform}`;
				mkdirSync(lookalike);
				try {
					throws(() => owned.removeOwnedTemp(lookalike, { tempRoots: [temp] }, platform), /^Error: owned_temp_outside_temp_roots:/);
				} finally {
					rmSync(lookalike, { recursive: true });
				}
				throws(() => owned.removeOwnedTemp(temp, { tempRoots: [temp] }, platform), /^Error: owned_temp_outside_temp_roots:/);
				const inside = folder();
				throws(() => owned.removeOwnedTemp(basename(inside), { tempRoots: [temp] }, platform), /^Error: owned_temp_relative_path:/);
				const nested = join(inside, "a", "b");
				mkdirSync(nested, { recursive: true });
				owned.removeOwnedTemp(nested, { tempRoots: [temp] }, platform);
				deepStrictEqual([existsSync(nested), existsSync(join(inside, "a"))], [false, true], platform);
			}
		}),
	},
	{
		// Bun on Windows can crash with exit code 0 and write no report (oven-sh/bun#40376), so only a report proves a pass.
		name: "a file passes only with exit 0, a readable report, tests and no failures; a timeout wins",
		run: ({ runner }) => {
			const verdict = (exit: number | null, timedOut: boolean, report: string | null) => {
				const result = runner.fileVerdict(exit, timedOut, report);
				return `${result.status}:${result.reason}`;
			};
			strictEqual(verdict(0, false, SUITES(3, 0)), "pass:passed");
			strictEqual(verdict(0, false, null), "fail:no_report");
			strictEqual(verdict(0, false, "garbage"), "fail:no_report");
			strictEqual(verdict(1, false, SUITES(3, 1)), "fail:exit_1");
			strictEqual(verdict(0, false, SUITES(3, 1)), "fail:failures");
			strictEqual(verdict(0, false, SUITES(3, 0, 1)), "fail:failures");
			strictEqual(verdict(0, false, SUITES(0, 0)), "fail:no_tests");
			strictEqual(verdict(null, true, SUITES(3, 0)), "fail:timeout");
			strictEqual(verdict(null, false, SUITES(3, 0)), "fail:exit_signal");
			deepStrictEqual(runner.fileVerdict(0, false, SUITES(4, 0)).counts, { tests: 4, failures: 0, errors: 0 });
		},
	},
	{
		name: "the report counts come from the testsuites element; a report without them is unreadable",
		run: ({ runner }) => {
			deepStrictEqual(runner.junitCounts(SUITES(7, 2)), { tests: 7, failures: 2, errors: 0 });
			deepStrictEqual(runner.junitCounts('<testsuites tests="5" failures="0"></testsuites>'), { tests: 5, failures: 0, errors: 0 });
			strictEqual(runner.junitCounts('<testsuite tests="5" failures="0"></testsuite>'), null);
			strictEqual(runner.junitCounts('<testsuites failures="0"></testsuites>'), null);
			strictEqual(runner.junitCounts('<testsuites tests="x" failures="0"></testsuites>'), null);
			strictEqual(runner.junitCounts(""), null);
		},
	},
	{
		name: "a test child drops inherited zigmini variables and gets the throwaway home and temp folder",
		run: ({ runner }) => {
			const base = { PATH: "/bin", ZGW_PORT: "8700", ZIGMINI_HOME: "/real", zgw_data_dir: "/real", Tmp: "C:\\old", KEEP: "1" };
			const mac = runner.runEnv(base, "/h", "/t", "darwin");
			deepStrictEqual(mac, { PATH: "/bin", Tmp: "C:\\old", KEEP: "1", ZIGMINI_HOME: "/h", ZGW_HOME: "/h", TMPDIR: "/t", TEMP: "/t", TMP: "/t" });
			// Windows names ignore case: the old Tmp would reach the child beside the new TMP.
			const windows = runner.runEnv(base, "/h", "/t", "win32");
			deepStrictEqual(windows, { PATH: "/bin", KEEP: "1", ZIGMINI_HOME: "/h", ZGW_HOME: "/h", TMPDIR: "/t", TEMP: "/t", TMP: "/t" });
		},
	},
	{
		name: "the list expands patterns, keeps exact files, drops excluded ones and reports a missing exact file",
		run: ({ runner }) => inBox((temp) => {
			mkdirSync(join(temp, "test", "unit"), { recursive: true });
			for (const name of ["a.test.ts", "windows-x.test.ts", "windows-y.test.ts", "windows-y.guards.ts"]) writeFileSync(join(temp, "test", "unit", name), "");
			const list = runner.parseList(JSON.stringify({
				files: ["test/unit/a.test.ts", "test/unit/windows-*.test.ts", "test/unit/a.test.ts", "test/unit/gone.test.ts", "test/unit/later-*.test.ts"],
				exclude: [{ file: "test/unit/windows-y.test.ts", reason: "Mac pins" }],
			}));
			deepStrictEqual(runner.expandList(temp, list), { files: ["test/unit/a.test.ts", "test/unit/windows-x.test.ts"], missing: ["test/unit/gone.test.ts"] });
		}),
	},
	{
		name: "a list must name files and give every exclusion a reason",
		run: ({ runner }) => {
			strictEqual(runner.parseList('{"files":["test/unit/a.test.ts"]}').exclude.length, 0);
			for (const [bad, reason] of [["[]", "not_object"], ["null", "not_object"], ['"text"', "not_object"], ['{"files":[]}', "files"], ['{"files":[1]}', "files"], ['{"files":["a"],"exclude":{}}', "exclude"],
				['{"files":["a"],"exclude":[null]}', "exclude:0"], ['{"files":["a"],"exclude":[{"file":"a"}]}', "exclude:0"], ['{"files":["a"],"exclude":[{"file":"a","reason":" "}]}', "exclude:0"]] as const)
				throws(() => runner.parseList(bad), { message: `windows_list_invalid:${reason}` }, bad);
		},
	},
	{
		// Windows has no process groups: taskkill /T ends the tree that `bun test` started.
		name: "a timed-out file is stopped by taskkill on Windows and by the process tree kill on the Mac",
		run: ({ runner }) => {
			const command = runner.windowsStop(4242, "win32");
			ok(command !== null && /taskkill\.exe$/i.test(command[0]!), String(command));
			deepStrictEqual(command.slice(1), ["/PID", "4242", "/T", "/F"]);
			strictEqual(runner.windowsStop(4242, "darwin"), null);
		},
	},
];
