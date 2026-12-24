#!/usr/bin/env bun
/**
 * bun scripts/test-split.ts <unit|contract|parked|engine-source> (bug 270). Runs every test file of test/<suite> in one `bun test`, except
 * the files listed in test/timing-sensitive.json, then runs each listed file alone, one after another. Listed files have
 * fixed time limits that fail when other work loads the Mac. Every file runs exactly once: there is no retry, so a
 * listed file that fails alone still fails the command. Exit code 0 only when the shared run and every alone run pass.
 *
 * Work 619b0ff8 (operator decision, 2026-12-23): a suite run leaves out the files listed in test/parked.json. They test a feature that is locked
 * for users, and took more than 20 of the 83 minutes of a full run. `parked` (`bun run test:parked`) runs exactly those files. Every
 * run prints how many files it left out and that command, so they never go missing silently.
 *
 * `engine-source` (`bun run test:engine-source`, work 0d5f1d7d) runs the guards of the engine patches in host/omo-check/source on the
 * engine's own source. They only change with those patches, so a full run does not have them. Each file runs alone: it loads two
 * engines of its own.
 *
 * Bug 469: every run of a suite gets its own temp folder as TMPDIR (/tmp/zgw-test-*, short for the Unix socket paths below
 * it, bug 228) and removes it when the run ends: passed, failed, or stopped by SIGINT, SIGTERM or SIGHUP. Whatever a test
 * leaves there (a fixture without cleanup, a test killed by its time limit before its finally) goes with it. Before, the
 * runs used the caller's TMPDIR and left thousands of folders in it (about 31 GiB on 2026-11-27).
 */
import { chownSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Subprocess } from "bun";
import { importClosure } from "../test/fixtures/mutation.ts";
import { removeOwnedTemp } from "../test/fixtures/owned-temp.ts";
import { withoutProductionInstall } from "../test/fixtures/production-env.ts";

export const LIST_FILE = "test/timing-sensitive.json";
export const PARKED_FILE = "test/parked.json";
export type Suite = "unit" | "contract";
export type Mode = Suite | "parked" | "engine-source";
export interface TimingEntry { readonly file: string; readonly bugs: readonly number[]; readonly reason: string }
export interface ParkedEntry { readonly file: string; readonly reason: string }
export interface Plan {
	readonly shared: readonly string[];
	readonly alone: readonly string[];
	/** Files of the suite this run leaves out. */
	readonly parked: readonly string[];
}
export type Runner = (files: readonly string[]) => Promise<number>;

// The same names `bun test` discovers.
const TEST_FILE = /(?:\.test|_test|\.spec|_spec)\.(?:ts|tsx|js|jsx|mts|cts|mjs|cjs)$/;

export function isSuite(value: string | undefined): value is Suite {
	return value === "unit" || value === "contract";
}

export function isMode(value: string | undefined): value is Mode {
	return isSuite(value) || value === "parked" || value === "engine-source";
}

export function suiteFiles(root: string, suite: Suite | "engine-source"): string[] {
	const files: string[] = [];
	const walk = (dir: string): void => {
		const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, "en"));
		for (const entry of entries) {
			const path = join(dir, entry.name);
			if (entry.isDirectory() && entry.name !== "node_modules") walk(path);
			else if (entry.isFile() && TEST_FILE.test(entry.name)) files.push(relative(root, path));
		}
	};
	walk(join(root, "test", suite));
	return files;
}

/** The entries of a list file: each names one test file of a suite, once, with a reason. `name` starts the error messages. */
function listEntries(text: string, name: string): { file: string; reason: string; fields: Record<string, unknown> }[] {
	const value: unknown = JSON.parse(text);
	if (!Array.isArray(value)) throw new Error(`${name}_invalid:not_array`);
	const seen = new Set<string>();
	return value.map((item: unknown, index) => {
		if (typeof item !== "object" || item === null) throw new Error(`${name}_invalid:${index}`);
		const fields = item as Record<string, unknown>;
		const { file, reason } = fields;
		if (typeof file !== "string" || !/^test\/(?:unit|contract)\/[^\s]+$/.test(file) || !TEST_FILE.test(file)) throw new Error(`${name}_invalid:${index}:file`);
		if (file.includes("..")) throw new Error(`${name}_invalid:${index}:file`);
		if (typeof reason !== "string" || reason.trim() === "") throw new Error(`${name}_invalid:${index}:reason`);
		if (seen.has(file)) throw new Error(`${name}_invalid:${index}:duplicate`);
		seen.add(file);
		return { file, reason, fields };
	});
}

export function parseTimingList(text: string): TimingEntry[] {
	return listEntries(text, "timing_list").map(({ file, reason, fields: { bugs } }, index) => {
		if (!Array.isArray(bugs) || bugs.length === 0 || !bugs.every((bug) => Number.isInteger(bug) && bug > 0)) throw new Error(`timing_list_invalid:${index}:bugs`);
		return { file, bugs: [...bugs] as number[], reason };
	});
}

export function parseParkedList(text: string): ParkedEntry[] {
	return listEntries(text, "parked_list").map(({ file, reason }) => ({ file, reason }));
}

export function plan(files: readonly string[], timing: readonly TimingEntry[], parked: readonly ParkedEntry[], suite: Suite): Plan {
	const alone = new Set(timing.map((entry) => entry.file));
	for (const { file } of parked) if (alone.has(file)) throw new Error(`test_lists_overlap:${file}`);
	const left = new Set(parked.map((entry) => entry.file));
	const missing = (listed: ReadonlySet<string>) => [...listed].find((file) => file.startsWith(`test/${suite}/`) && !files.includes(file));
	const noTiming = missing(alone);
	if (noTiming !== undefined) throw new Error(`timing_list_missing:${noTiming}`);
	const noParked = missing(left);
	if (noParked !== undefined) throw new Error(`parked_list_missing:${noParked}`);
	return {
		shared: files.filter((file) => !alone.has(file) && !left.has(file)),
		alone: files.filter((file) => alone.has(file)),
		parked: files.filter((file) => left.has(file)),
	};
}

/** What a run does with the lists of the checkout: a suite without its parked files, the parked files of both suites, or each engine source file alone. */
export function workOf(root: string, mode: Mode): Plan {
	if (mode === "engine-source") return { shared: [], alone: suiteFiles(root, mode), parked: [] };
	const timing = parseTimingList(readFileSync(join(root, LIST_FILE), "utf8"));
	const parked = parseParkedList(readFileSync(join(root, PARKED_FILE), "utf8"));
	const suitePlan = (suite: Suite) => plan(suiteFiles(root, suite), timing, parked, suite);
	if (mode !== "parked") return suitePlan(mode);
	return { shared: [...suitePlan("unit").parked, ...suitePlan("contract").parked], alone: [], parked: [] };
}

export async function runPlan(work: Plan, runner: Runner, log: (line: string) => void): Promise<number> {
	const failed: string[] = [];
	if (work.shared.length > 0) {
		const code = await runner(work.shared);
		log(`TEST_SPLIT shared files=${work.shared.length} exit=${code}`);
		if (code !== 0) failed.push("shared");
	}
	for (const file of work.alone) {
		const code = await runner([file]);
		log(`TEST_SPLIT alone file=${file} exit=${code}`);
		if (code !== 0) failed.push(file);
	}
	log(`TEST_SPLIT parked files=${work.parked.length} left out of this run; run them with: bun run test:parked`);
	log(`TEST_SPLIT result shared=${work.shared.length} alone=${work.alone.length} failed=${failed.length === 0 ? "none" : failed.join(",")}`);
	return failed.length === 0 ? 0 : 1;
}

export interface RunTemp {
	readonly dir: string;
	/** Removes the folder on the first call only. False when the removal failed; the log line names the error. */
	end(): boolean;
}

/** Bug 469: the run's temp folder, made by `make` and removed by `remove`. */
export function runTemp(make: () => string, remove: (dir: string) => void, log: (line: string) => void): RunTemp {
	const dir = make();
	let ended = false;
	let removed = false;
	return {
		dir,
		end() {
			if (ended) return removed;
			ended = true;
			try {
				remove(dir);
				removed = true;
				log("TEST_SPLIT temp removed");
			} catch (error) {
				log(`TEST_SPLIT temp_cleanup_failed ${error instanceof Error ? error.message : String(error)}`);
			}
			return removed;
		},
	};
}

/** Bug 469: runs the plan with TMPDIR in the run's temp folder, and removes the folder after a pass, a failure or a throw. */
export async function runInTemp(work: Plan, temp: RunTemp, runner: (tmp: string) => Runner, log: (line: string) => void): Promise<number> {
	let code: number;
	try {
		code = await runPlan(work, runner(temp.dir), log);
	} finally {
		if (!temp.end()) code = 1;
	}
	return code;
}

/** The child environment: TMPDIR in the run's temp folder, with the trailing slash macOS gives TMPDIR. */
export function runEnv(env: Readonly<Record<string, string | undefined>>, tmp: string): Record<string, string | undefined> {
	return { ...withoutProductionInstall({ ...env }), TMPDIR: `${tmp}/` };
}

/**
 * Bug 310: the contract harness needs an OMO; without an explicit ZGW_OMO_BIN it builds the CI one (test/fixtures/contract-engine.ts).
 * Bug 339: unit files start the harness too, so every suite gets it.
 */
export function needsContractEngine(env: Readonly<Record<string, string | undefined>>): boolean {
	return !env.ZGW_OMO_BIN;
}

const NATIVE_HARNESS = "test/fixtures/attachments/documents/native-harness.ts";

function swiftAvailable(): boolean {
	return process.platform === "darwin" && process.arch === "arm64"
		&& Bun.spawnSync(["xcrun", "--find", "swiftc"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).exitCode === 0;
}

/** Bug 729: whether a file of this run reaches the Swift document reader, by its imports, and this machine can compile it. */
export function needsNativeBuild(root: string, work: Plan, available: () => boolean = swiftAvailable): boolean {
	return importClosure(root, [...work.shared, ...work.alone]).includes(NATIVE_HARNESS) && available();
}

let current: Subprocess | null = null;
// Set by a stop signal: no further file starts, and the exit code is the signal's.
let stopCode: number | null = null;

async function runBun(root: string, tmp: string, args: readonly string[]): Promise<number> {
	if (stopCode !== null) return stopCode;
	// An explicit env: Bun.spawn's default does not see process.env changes made at run time (the contract engine).
	current = Bun.spawn([process.execPath, ...args], { cwd: root, env: runEnv(process.env, tmp), stdio: ["inherit", "inherit", "inherit"] });
	const code = await current.exited;
	current = null;
	return code;
}

/** `bun test ./<file>...`: a leading ./ makes bun take each argument as an exact path, not as a name filter. */
function bunRunner(root: string, tmp: string): Runner {
	return (files) => runBun(root, tmp, ["test", ...files.map((file) => `./${file}`)]);
}

if (import.meta.main) {
	const mode = process.argv[2];
	if (!isMode(mode) || process.argv.length !== 3) {
		console.error("usage: bun scripts/test-split.ts <unit|contract|parked|engine-source>");
		process.exit(2);
	}
	let temp: RunTemp | null = null;
	for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]] as const) {
		process.on(signal, () => {
			stopCode = code;
			const child = current;
			child?.kill(signal);
			// Bug 469: the temp folder goes after the running file has exited, so nothing writes into it any more.
			void (child?.exited ?? Promise.resolve()).then(() => {
				temp?.end();
				process.exit(code);
			});
		});
	}
	const root = join(import.meta.dir, "..");
	const work = workOf(root, mode);
	if (mode === "engine-source") {
		const { prepareEngineSource } = await import("../test/fixtures/engine-source-checkout.ts");
		process.env.ZGW_ENGINE_SOURCE = await prepareEngineSource();
	} else if (needsContractEngine(process.env)) {
		const { buildContractEngine } = await import("../test/fixtures/contract-engine.ts");
		process.env.ZGW_OMO_BIN = await buildContractEngine();
		console.log(`TEST_SPLIT contract engine ${process.env.ZGW_OMO_BIN.replace(process.env.HOME ?? "\u0000", "~")}`);
	}
	const log = (line: string) => console.log(line);
	temp = runTemp(() => {
		const dir = mkdtempSync("/tmp/zgw-test-");
		// Bug 228: a folder made in /tmp gets the group wheel; the user's own group keeps the setgid checks of the tests true.
		chownSync(dir, process.getuid!(), process.getgid!());
		return dir;
	}, (dir) => removeOwnedTemp(dir), log);
	log(`TEST_SPLIT temp ${temp.dir}`);
	// Bug 729: a cold build here does not run inside a test's time limit. It is a child in the run's temp folder, so a stop signal ends it too.
	if (needsNativeBuild(root, work)) {
		const prepared = await runBun(root, temp.dir, [NATIVE_HARNESS]);
		log(`TEST_SPLIT document reader exit=${prepared}`);
		if (prepared !== 0) {
			temp.end();
			process.exit(stopCode ?? prepared);
		}
	}
	const code = await runInTemp(work, temp, (tmp) => bunRunner(root, tmp), log);
	process.exit(stopCode ?? code);
}
