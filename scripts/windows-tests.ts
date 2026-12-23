#!/usr/bin/env bun
/**
 * bun scripts/windows-tests.ts [--list] [--list-file <file>] [--out <file>] [--limit <seconds>] (improvement 700).
 * Runs the Windows test set on a Windows PC over SSH, with Bun only (Windows has no sh): the type check, then each file of
 * test/windows-tests.json in its own `bun test` process with a time limit, a throwaway zigmini home and temp folder, and
 * no inherited zigmini variables. Prints one line per file and writes a JSON result. Bun on Windows can crash with exit
 * code 0 and write no report (oven-sh/bun#40376), so a file passes only with its JUnit report. Exit code 0 only when the
 * type check and every file pass.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { isWindows } from "../src/runtime/platform.ts";
import { killTree } from "../src/runtime/process-tree.ts";
import { childEnv, taskkillCommand } from "../src/runtime/windows-process.ts";
import { tildeHome } from "../src/security/terms.ts";
import { removeOwnedTemp } from "../test/fixtures/owned-temp.ts";
import { withoutProductionInstall } from "../test/fixtures/production-env.ts";

export const LIST_FILE = "test/windows-tests.json";
const FILE_LIMIT_S = 120;
const TYPECHECK_LIMIT_S = 600;

export interface WindowsList {
	/** Repository paths or Bun glob patterns (files other workers are still writing). */
	readonly files: readonly string[];
	readonly exclude: readonly { readonly file: string; readonly reason: string }[];
}

export function parseList(text: string): WindowsList {
	const value: unknown = JSON.parse(text);
	if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("windows_list_invalid:not_object");
	const { files, exclude = [] } = value as Record<string, unknown>;
	if (!Array.isArray(files) || files.length === 0 || !files.every((file) => typeof file === "string" && file !== "")) throw new Error("windows_list_invalid:files");
	if (!Array.isArray(exclude)) throw new Error("windows_list_invalid:exclude");
	const excluded = exclude.map((item: unknown, index) => {
		const { file, reason } = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
		if (typeof file !== "string" || typeof reason !== "string" || reason.trim() === "") throw new Error(`windows_list_invalid:exclude:${index}`);
		return { file, reason };
	});
	return { files: files as string[], exclude: excluded };
}

/**
 * The files to run, sorted, and the exact entries that name no file. A pattern that matches nothing is not missing: it names
 * files that are still being written.
 */
export function expandList(root: string, list: WindowsList): { files: string[]; missing: string[] } {
	const excluded = new Set(list.exclude.map((entry) => entry.file));
	const files = new Set<string>();
	const missing: string[] = [];
	for (const entry of list.files) {
		if (!/[*?[{]/.test(entry)) {
			if (existsSync(resolve(root, entry))) files.add(entry);
			else missing.push(entry);
			continue;
		}
		for (const file of new Bun.Glob(entry).scanSync({ cwd: root })) files.add(file.replaceAll("\\", "/"));
	}
	return { files: [...files].filter((file) => !excluded.has(file)).sort(), missing };
}

export interface Counts { readonly tests: number; readonly failures: number; readonly errors: number }

/** The counts of the `<testsuites>` element of Bun's JUnit report, or null when the report does not carry them. */
export function junitCounts(xml: string): Counts | null {
	const tag = /<testsuites\b([^>]*)>/.exec(xml)?.[1];
	if (tag === undefined) return null;
	const count = (name: string) => {
		const value = new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
		return value === undefined ? undefined : /^\d+$/.test(value) ? Number(value) : Number.NaN;
	};
	const tests = count("tests"), failures = count("failures"), errors = count("errors") ?? 0;
	if (tests === undefined || failures === undefined || [tests, failures, errors].some(Number.isNaN)) return null;
	return { tests, failures, errors };
}

export interface Verdict { readonly status: "pass" | "fail"; readonly reason: string; readonly counts: Counts | null }

/** `exit` is null when the process ended by a signal. */
export function fileVerdict(exit: number | null, timedOut: boolean, report: string | null): Verdict {
	const counts = report === null ? null : junitCounts(report);
	const fail = (reason: string): Verdict => ({ status: "fail", reason, counts });
	if (timedOut) return fail("timeout");
	if (exit === null) return fail("exit_signal");
	if (counts === null) return fail("no_report");
	if (exit !== 0) return fail(`exit_${exit}`);
	if (counts.failures + counts.errors > 0) return fail("failures");
	if (counts.tests === 0) return fail("no_tests");
	return { status: "pass", reason: "passed", counts };
}

/**
 * Bug 97: zigmini variables of the calling session break tests, so none is inherited. Windows reads TEMP and TMP for the
 * temp folder, the Mac TMPDIR; all three point at the throwaway folder.
 */
export function runEnv(base: Readonly<Record<string, string | undefined>>, home: string, temp: string,
	platform: string = process.platform): Record<string, string | undefined> {
	const kept = Object.entries(withoutProductionInstall(base)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key.toUpperCase()));
	return childEnv(Object.fromEntries(kept), { ZIGMINI_HOME: home, ZGW_HOME: home, TMPDIR: temp, TEMP: temp, TMP: temp }, platform);
}

/** Windows has no process groups and a signal ends only one process: taskkill /T ends the tree. Null on the Mac. */
export function windowsStop(pid: number, platform: string = process.platform): string[] | null {
	return isWindows(platform) ? taskkillCommand(pid) : null;
}

async function stop(pid: number): Promise<void> {
	const command = windowsStop(pid);
	if (command === null) await killTree(pid);
	else await Bun.spawn(command, { stdout: "ignore", stderr: "ignore" }).exited;
}

interface Run { readonly exit: number | null; readonly timedOut: boolean; readonly output: string; readonly ms: number }

async function run(command: readonly string[], cwd: string, env: Record<string, string | undefined>, limitS: number): Promise<Run> {
	const started = performance.now();
	const proc = Bun.spawn([...command], { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		void stop(proc.pid);
	}, limitS * 1000);
	const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	clearTimeout(timer);
	return { exit: proc.signalCode === null ? proc.exitCode : null, timedOut, output: `${out}${err}`, ms: Math.round(performance.now() - started) };
}

const tail = (text: string, lines = 40) => tildeHome(text.trimEnd().split(/\r?\n/).slice(-lines).join("\n"));

async function testFile(root: string, file: string, limitS: number) {
	const box = mkdtempSync(join(tmpdir(), "zgw-wintest-"));
	try {
		const home = join(box, "home"), temp = join(box, "tmp"), report = join(box, "report.xml");
		mkdirSync(home);
		mkdirSync(temp);
		// A leading ./ makes bun take the argument as a path, not as a name filter.
		const target = isAbsolute(file) ? file : `./${file}`;
		const result = await run([process.execPath, "test", "--reporter=junit", `--reporter-outfile=${report}`, target], root,
			runEnv(process.env, home, temp), limitS);
		let xml: string | null = null;
		try {
			xml = readFileSync(report, "utf8");
		} catch {
			xml = null;
		}
		const verdict = fileVerdict(result.exit, result.timedOut, xml);
		return { file, ...verdict, exit: result.exit, ms: result.ms, output: verdict.status === "pass" ? "" : tail(result.output) };
	} finally {
		removeOwnedTemp(box);
	}
}

function option(args: readonly string[], name: string): string | undefined {
	const index = args.indexOf(name);
	return index < 0 ? undefined : args[index + 1];
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	const root = join(import.meta.dir, "..");
	const listFile = resolve(root, option(args, "--list-file") ?? LIST_FILE);
	const { files, missing } = expandList(root, parseList(readFileSync(listFile, "utf8")));
	if (args.includes("--list")) {
		for (const file of files) console.log(file);
		for (const file of missing) console.log(`missing ${file}`);
		process.exit(missing.length === 0 ? 0 : 1);
	}
	const limitS = Number(option(args, "--limit") ?? FILE_LIMIT_S);
	const started = new Date().toISOString();
	const typecheck = await run([process.execPath, join(root, "node_modules/typescript/bin/tsc"), "--noEmit", "-p", root], root,
		withoutProductionInstall(process.env), TYPECHECK_LIMIT_S);
	const typecheckPass = typecheck.exit === 0 && !typecheck.timedOut;
	console.log(`WINDOWS_TEST ${typecheckPass ? "pass" : "fail"} typecheck exit=${typecheck.exit} ms=${typecheck.ms}`);
	if (!typecheckPass) console.log(tail(typecheck.output, 20));
	const results = [];
	for (const file of missing) {
		results.push({ file, status: "fail", reason: "missing", counts: null, exit: null, ms: 0, output: "" });
		console.log(`WINDOWS_TEST fail ${file} reason=missing`);
	}
	for (const file of files) {
		const result = await testFile(root, file, limitS);
		results.push(result);
		console.log(`WINDOWS_TEST ${result.status} ${file} reason=${result.reason} tests=${result.counts?.tests ?? "-"} exit=${result.exit} ms=${result.ms}`);
	}
	const failed = results.filter((result) => result.status !== "pass").length + (typecheckPass ? 0 : 1);
	const out = resolve(root, option(args, "--out") ?? join(".omo/evidence/windows-tests", `${started.replaceAll(":", "")}.json`));
	mkdirSync(join(out, ".."), { recursive: true });
	writeFileSync(out, `${JSON.stringify({ platform: process.platform, arch: process.arch, bun: Bun.version, started, limitS,
		typecheck: { status: typecheckPass ? "pass" : "fail", exit: typecheck.exit, timedOut: typecheck.timedOut, ms: typecheck.ms, output: typecheckPass ? "" : tail(typecheck.output) },
		files: results, failed }, null, 2)}\n`);
	console.log(`WINDOWS_TEST_RESULT files=${results.length} failed=${failed} out=${tildeHome(out)}`);
	process.exit(failed === 0 ? 0 : 1);
}
