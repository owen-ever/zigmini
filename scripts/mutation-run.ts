#!/usr/bin/env bun
/**
 * bun run test:mutation (bug 121). Runs each test/mutation/*.test.ts (ZGW_MUTATION_DIR) as its own `bun test <file>` process
 * group with a per-file limit (ZGW_MUTATION_FILE_S, 300 s) inside a whole-run limit (ZGW_MUTATION_TOTAL_S, 3600 s; bug 312). A
 * file over its limit is killed with SIGKILL and reported with its seed; files left when the run limit ends are reported as
 * not run.
 * Improvement 514 E (bug 446): the run takes a mutation heavy slot instead of its own /tmp lock, which other heavy commands
 * did not see. Once the files are known (so --list and an empty selection take no slot), and when the caller is not already
 * inside a mutation slot (needsSlot), the script runs itself once more through runHeavy("mutation") with the planned files in
 * ZGW_MUTATION_PLANNED; that run hands the file outcomes back in a file, so the selection record is written by this process
 * only. Inside a slot of another kind runHeavy refuses with exit 2 (bug 608). The slot run gets the stop signals from
 * runHeavy, and ends itself like on SIGHUP when this process dies (its parent changes), so a killed run still leaves no file
 * process and no temp dir (bug 133).
 * Work 85c771dd (bug 599): with no argument it runs the files that watch a file changed since the merge base with
 * origin/dev (`--base <commit>` sets the base), after an anchor check of every file (scripts/mutation-select.ts); `--list`
 * stops after the selection. `--all` runs every file, as no argument did before. Other arguments filter file names by
 * substring. ZGW_MUTATION_ROOT sets the repository (default: this checkout).
 * Bug 133: each file runs under the supervisor with TMPDIR (and ZGW_MUTATION_TMP) set to its own temp dir, so a killed
 * run script leaves no file process and every file's temp dirs are removed when the file ends.
 * Bug 228: that temp dir is made under a short base (ZGW_MUTATION_TMP_BASE, default /tmp), not under the long per-user
 * os.tmpdir() (/var/folders/... on macOS), because the contract harness builds the gateway home, and so a Unix socket
 * path (103-byte limit), below it.
 */
import { chownSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { needsSlot, nestedRefused, runHeavy } from "../host/heavy-slot.ts";
import { killGroup, killTree, supervised } from "../test/fixtures/mutation.ts";
import { bunPath, reapTree, removeTemp } from "../test/fixtures/mutation-safe.ts";
import { withoutProductionInstall } from "../test/fixtures/production-env.ts";
import { buildContractEngine } from "../test/fixtures/contract-engine.ts";
import { needsContractEngine } from "./test-split.ts";
import { type FileOutcome, planRun } from "./mutation-select.ts";

const ROOT = process.env.ZGW_MUTATION_ROOT ?? join(import.meta.dir, "..");
const DIR = process.env.ZGW_MUTATION_DIR ?? join(ROOT, "test/mutation");
const EVIDENCE = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
const FILE_S = Number(process.env.ZGW_MUTATION_FILE_S ?? 300);
const TOTAL_S = Number(process.env.ZGW_MUTATION_TOTAL_S ?? 3600);
const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 } as const;
/** Improvement 514 E: the files a slot run of this script runs, and the file it writes their outcomes to. */
const PLANNED = "ZGW_MUTATION_PLANNED";
const PARENT_POLL_MS = 500;

interface Planned {
	readonly files: readonly string[];
	readonly outcomes: string;
}

let current: Subprocess | null = null;
let currentTemp: string | null = null;

async function pump(stream: ReadableStream<Uint8Array>, sink: NodeJS.WriteStream, seen: string[]): Promise<void> {
	const decoder = new TextDecoder();
	for await (const chunk of stream) {
		sink.write(chunk);
		seen.push(decoder.decode(chunk, { stream: true }));
	}
}

async function runFile(file: string, limitS: number): Promise<{ outcome: "passed" | "failed" | "timeout"; seed: string }> {
	const uid = process.getuid?.();
	const gid = process.getgid?.();
	if (uid === undefined || gid === undefined) throw new Error("mutation_posix_ids_unavailable");
	// Bug 228: the os.tmpdir() of a macOS user alone is ~56 bytes of a 103-byte socket path.
	const temp = mkdtempSync(join(process.env.ZGW_MUTATION_TMP_BASE ?? "/tmp", "zgw-mutant-run-"));
	// Bug 228: on macOS a dir made in /tmp gets the group wheel and its files inherit it, so chmod drops their setgid bit
	// (the security baseline guards check 2600). The user's own group keeps temp files like those under os.tmpdir().
	chownSync(temp, uid, gid);
	currentTemp = temp;
	const child = Bun.spawn(supervised([bunPath(), "test", file], [temp]),
		{ cwd: ROOT, env: { ...withoutProductionInstall(process.env), TMPDIR: temp, ZGW_MUTATION_TMP: temp }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
	current = child;
	const seen: string[] = [];
	const output = Promise.all([pump(child.stdout, process.stdout, seen), pump(child.stderr, process.stderr, seen)]);
	let timedOut = false;
	let killing: Promise<void> = Promise.resolve();
	const timer = setTimeout(() => {
		timedOut = true;
		killing = killTree(child.pid);
	}, limitS * 1000);
	const code = await child.exited;
	clearTimeout(timer);
	await killing;
	killGroup(child.pid);
	current = null;
	await reapTree(temp);
	removeTemp(temp);
	currentTemp = null;
	await output;
	const seed = /MUTATION_SEED seed=(\d+)/.exec(seen.join(""))?.[1] ?? "unknown";
	if (timedOut) return { outcome: "timeout", seed };
	return { outcome: code === 0 ? "passed" : "failed", seed };
}

/** Runs the files one after another within the limits and returns the exit code and each file's outcome. */
async function runFiles(files: readonly string[]): Promise<{ code: number; outcomes: FileOutcome[] }> {
	const outcomes: FileOutcome[] = [];
	// Bug 339: pass the built engine, so the files (each with its own TMPDIR) do not look it up themselves.
	if (needsContractEngine(process.env)) {
		process.env.ZGW_OMO_BIN = await buildContractEngine();
		console.log(`MUTATION_RUN contract engine ${process.env.ZGW_OMO_BIN.replace(process.env.HOME ?? "\u0000", "~")}`);
	}
	// Work 0d5f1d7d: these files run the engine's own source, which they do not fetch themselves (test/fixtures/engine-source-checkout.ts).
	if (files.some((file) => file.startsWith("engine-source-"))) {
		const { prepareEngineSource } = await import("../test/fixtures/engine-source-checkout.ts");
		process.env.ZGW_ENGINE_SOURCE = await prepareEngineSource();
	}
	const started = performance.now();
	const deadline = started + TOTAL_S * 1000;
	const counts = { passed: 0, failed: 0, timedOut: 0, notRun: 0 };
	for (const [index, file] of files.entries()) {
		const remainingS = Math.floor((deadline - performance.now()) / 1000);
		if (remainingS <= 0) {
			const rest = files.slice(index);
			counts.notRun = rest.length;
			console.log(`MUTATION_TOTAL_TIMEOUT limit=${TOTAL_S}s notRun=${rest.join(",")}`);
			outcomes.push(...rest.map((name) => ({ file: name, outcome: "not_run" as const, seed: "" })));
			break;
		}
		const limitS = Math.min(FILE_S, remainingS);
		const { outcome, seed } = await runFile(join(DIR, file), limitS);
		outcomes.push({ file, outcome, seed });
		if (outcome === "passed") counts.passed++;
		else if (outcome === "failed") {
			counts.failed++;
			console.log(`MUTATION_FILE_FAILED file=${file} seed=${seed}`);
		} else {
			counts.timedOut++;
			console.log(`MUTATION_FILE_TIMEOUT file=${file} limit=${limitS}s seed=${seed}`);
		}
	}
	const seconds = Math.round((performance.now() - started) / 1000);
	console.log(`MUTATION_RUN files=${files.length} passed=${counts.passed} failed=${counts.failed} timedOut=${counts.timedOut} notRun=${counts.notRun} seconds=${seconds}`);
	return { code: counts.passed === files.length ? 0 : 1, outcomes };
}

/**
 * Improvement 514 E: runs this script once more inside a mutation slot with the planned files, and adds the outcomes that
 * run wrote to this run's selection record. A stop signal reaches the slot run through runHeavy, which returns its status.
 */
async function runInSlot(args: readonly string[], files: readonly string[], finish: (outcomes: readonly FileOutcome[]) => void): Promise<number> {
	const outcomes = join(tmpdir(), `zgw-mutation-outcomes-${process.pid}-${Date.now()}.json`);
	const planned: Planned = { files, outcomes };
	try {
		const code = await runHeavy("mutation", [bunPath(), ...process.execArgv, import.meta.path, ...args], { env: { ...process.env, [PLANNED]: JSON.stringify(planned) } });
		if (existsSync(outcomes)) finish(JSON.parse(readFileSync(outcomes, "utf8")) as FileOutcome[]);
		return code;
	} finally {
		rmSync(outcomes, { force: true });
	}
}

/** The slot run: ends like on SIGHUP once the planning process is gone, runs the planned files and hands back their outcomes. */
async function runPlanned(planned: Planned): Promise<number> {
	const parent = process.ppid;
	setInterval(() => {
		if (process.ppid !== parent) interrupt("SIGHUP");
	}, PARENT_POLL_MS).unref();
	const { code, outcomes } = await runFiles(planned.files);
	writeFileSync(planned.outcomes, JSON.stringify(outcomes));
	return code;
}

async function main(): Promise<number> {
	const handoff = process.env[PLANNED];
	if (handoff !== undefined) {
		// The files of this run must not see it: a suite that starts this script would run these files instead of its own.
		delete process.env[PLANNED];
		listenForSignals();
		return await runPlanned(JSON.parse(handoff) as Planned);
	}
	const args = process.argv.slice(2);
	const plan = await planRun(args, { root: ROOT, dir: DIR, evidenceDir: EVIDENCE });
	if (plan.exit !== null) return plan.exit;
	// needsSlot is false inside a slot of any kind; runHeavy still has to refuse the slot of another kind (bug 608).
	if (needsSlot(process.env, "mutation") || nestedRefused(process.env, "mutation") !== null) return await runInSlot(args, plan.files, plan.finish);
	listenForSignals();
	const { code, outcomes } = await runFiles(plan.files);
	plan.finish(outcomes);
	return code;
}

// Bug 133: once a signal arrived, the run ends only through its handler (exit 128 + signal). The main flow may finish first
// when the handler's kill ends the current file; it then waits for the handler instead of exiting with its own code.
// Only the process that runs files listens: the planning process that waits for a slot run leaves the signals to runHeavy,
// which stops the slot run and records its end.
let interrupted: Promise<void> | null = null;

function interrupt(signal: keyof typeof SIGNALS): void {
	interrupted ??= (async () => {
		console.log(`MUTATION_INTERRUPTED signal=${signal}`);
		const temp = currentTemp;
		if (current) await killTree(current.pid);
		if (temp) {
			await reapTree(temp);
			removeTemp(temp);
		}
		process.exit(128 + SIGNALS[signal]);
	})();
}

function listenForSignals(): void {
	for (const signal of Object.keys(SIGNALS) as (keyof typeof SIGNALS)[]) process.on(signal, () => interrupt(signal));
}

let code = 1;
try {
	code = await main();
} catch (error) {
	if (!interrupted) throw error;
}
if (interrupted) await interrupted;
process.exit(code);
