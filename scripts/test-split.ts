#!/usr/bin/env bun
/**
 * bun scripts/test-split.ts <unit|contract> (bug 270). Runs every test file of test/<suite> in one `bun test`, except
 * the files listed in test/timing-sensitive.json, then runs each listed file alone, one after another. Listed files have
 * fixed time limits that fail when other work loads the Mac. Every file runs exactly once: there is no retry, so a
 * listed file that fails alone still fails the command. Exit code 0 only when the shared run and every alone run pass.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Subprocess } from "bun";
import { withoutProductionInstall } from "../test/fixtures/production-env.ts";

export const LIST_FILE = "test/timing-sensitive.json";
export type Suite = "unit" | "contract";
export interface TimingEntry { readonly file: string; readonly bugs: readonly number[]; readonly reason: string }
export interface Plan { readonly shared: readonly string[]; readonly alone: readonly string[] }
export type Runner = (files: readonly string[]) => Promise<number>;

// The same names `bun test` discovers.
const TEST_FILE = /(?:\.test|_test|\.spec|_spec)\.(?:ts|tsx|js|jsx|mts|cts|mjs|cjs)$/;

export function isSuite(value: string | undefined): value is Suite {
	return value === "unit" || value === "contract";
}

export function suiteFiles(root: string, suite: Suite): string[] {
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

export function parseTimingList(text: string): TimingEntry[] {
	const value: unknown = JSON.parse(text);
	if (!Array.isArray(value)) throw new Error("timing_list_invalid:not_array");
	const seen = new Set<string>();
	return value.map((item: unknown, index) => {
		if (typeof item !== "object" || item === null) throw new Error(`timing_list_invalid:${index}`);
		const { file, bugs, reason } = item as Record<string, unknown>;
		if (typeof file !== "string" || !/^test\/(?:unit|contract)\/[^\s]+$/.test(file) || !TEST_FILE.test(file)) throw new Error(`timing_list_invalid:${index}:file`);
		if (file.includes("..")) throw new Error(`timing_list_invalid:${index}:file`);
		if (!Array.isArray(bugs) || bugs.length === 0 || !bugs.every((bug) => Number.isInteger(bug) && bug > 0)) throw new Error(`timing_list_invalid:${index}:bugs`);
		if (typeof reason !== "string" || reason.trim() === "") throw new Error(`timing_list_invalid:${index}:reason`);
		if (seen.has(file)) throw new Error(`timing_list_invalid:${index}:duplicate`);
		seen.add(file);
		return { file, bugs: [...bugs] as number[], reason };
	});
}

export function plan(files: readonly string[], list: readonly TimingEntry[], suite: Suite): Plan {
	const listed = new Set(list.filter((entry) => entry.file.startsWith(`test/${suite}/`)).map((entry) => entry.file));
	for (const file of listed) if (!files.includes(file)) throw new Error(`timing_list_missing:${file}`);
	return { shared: files.filter((file) => !listed.has(file)), alone: files.filter((file) => listed.has(file)) };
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
	log(`TEST_SPLIT result shared=${work.shared.length} alone=${work.alone.length} failed=${failed.length === 0 ? "none" : failed.join(",")}`);
	return failed.length === 0 ? 0 : 1;
}

/**
 * Bug 310: the contract harness needs an OMO; without an explicit ZGW_OMO_BIN it builds the CI one (test/fixtures/contract-engine.ts).
 * Bug 339: unit files start the harness too, so every suite gets it.
 */
export function needsContractEngine(env: Readonly<Record<string, string | undefined>>): boolean {
	return !env.ZGW_OMO_BIN;
}

let current: Subprocess | null = null;

/** `bun test ./<file>...`: a leading ./ makes bun take each argument as an exact path, not as a name filter. */
function bunRunner(root: string): Runner {
	return async (files) => {
		// An explicit env: Bun.spawn's default does not see process.env changes made at run time (the contract engine).
		current = Bun.spawn([process.execPath, "test", ...files.map((file) => `./${file}`)], { cwd: root, env: withoutProductionInstall({ ...process.env }), stdio: ["inherit", "inherit", "inherit"] });
		const code = await current.exited;
		current = null;
		return code;
	};
}

if (import.meta.main) {
	const suite = process.argv[2];
	if (!isSuite(suite) || process.argv.length !== 3) {
		console.error("usage: bun scripts/test-split.ts <unit|contract>");
		process.exit(2);
	}
	for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]] as const) {
		process.on(signal, () => {
			current?.kill(signal);
			process.exit(code);
		});
	}
	const root = join(import.meta.dir, "..");
	const work = plan(suiteFiles(root, suite), parseTimingList(readFileSync(join(root, LIST_FILE), "utf8")), suite);
	if (needsContractEngine(process.env)) {
		const { buildContractEngine } = await import("../test/fixtures/contract-engine.ts");
		process.env.ZGW_OMO_BIN = await buildContractEngine();
		console.log(`TEST_SPLIT contract engine ${process.env.ZGW_OMO_BIN.replace(process.env.HOME ?? "\u0000", "~")}`);
	}
	process.exit(await runPlan(work, bunRunner(root), (line) => console.log(line)));
}
