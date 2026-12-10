#!/usr/bin/env bun
/**
 * bun run test:mutation (bug 121). Takes the shared heavy lock (/tmp/zgw-heavy.lock, ZGW_HEAVY_LOCK), then runs each
 * test/mutation/*.test.ts (ZGW_MUTATION_DIR) as its own `bun test <file>` process group with a per-file limit
 * (ZGW_MUTATION_FILE_S, 300 s) inside a whole-run limit (ZGW_MUTATION_TOTAL_S, 3600 s; bug 312). A file over its limit is killed
 * with SIGKILL and reported with its seed; files left when the run limit ends are reported as not run. The lock is
 * released on success, failure, limit and SIGINT/SIGTERM/SIGHUP. A lock held by an ancestor process (a caller that
 * took the lock around this command) is used as is and left to that caller.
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
import { chownSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { killGroup, killTree, supervised } from "../test/fixtures/mutation.ts";
import { bunPath, reapTree, removeTemp } from "../test/fixtures/mutation-safe.ts";
import { withoutProductionInstall } from "../test/fixtures/production-env.ts";
import { buildContractEngine } from "../test/fixtures/contract-engine.ts";
import { needsContractEngine } from "./test-split.ts";
import { type FileOutcome, planRun } from "./mutation-select.ts";

const ROOT = process.env.ZGW_MUTATION_ROOT ?? join(import.meta.dir, "..");
const LOCK = process.env.ZGW_HEAVY_LOCK ?? "/tmp/zgw-heavy.lock";
const DIR = process.env.ZGW_MUTATION_DIR ?? join(ROOT, "test/mutation");
const EVIDENCE = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
const FILE_S = Number(process.env.ZGW_MUTATION_FILE_S ?? 300);
const TOTAL_S = Number(process.env.ZGW_MUTATION_TOTAL_S ?? 3600);
const POLL_MS = Number(process.env.ZGW_HEAVY_LOCK_POLL_MS ?? 15_000);
const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 } as const;

let ownsLock = false;
let current: Subprocess | null = null;
let currentTemp: string | null = null;

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

async function ancestors(): Promise<Set<number>> {
	const parent = new Map<number, number>();
	for (const line of (await Bun.$`/bin/ps -A -o pid=,ppid=`.quiet().text()).split("\n")) {
		const [pid, ppid] = line.trim().split(/\s+/).map(Number);
		if (pid && ppid !== undefined) parent.set(pid, ppid);
	}
	const found = new Set<number>();
	for (let pid = parent.get(process.pid); pid && !found.has(pid); pid = parent.get(pid)) found.add(pid);
	return found;
}

function lockOwner(): number {
	try {
		return Number(readFileSync(join(LOCK, "pid"), "utf8").trim()) || 0;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0;
		throw error;
	}
}

async function acquireLock(): Promise<void> {
	let announced = false;
	for (;;) {
		try {
			mkdirSync(LOCK);
			writeFileSync(join(LOCK, "pid"), `${process.pid}\n`);
			ownsLock = true;
			console.log(`MUTATION_LOCK taken=${LOCK} pid=${process.pid}`);
			return;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		}
		const owner = lockOwner();
		if (owner > 0 && (await ancestors()).has(owner)) {
			console.log(`MUTATION_LOCK reused=ancestor pid=${owner}`);
			return;
		}
		if (owner > 0 && !alive(owner)) {
			console.log(`MUTATION_LOCK reclaimed dead owner pid=${owner}`);
			rmSync(LOCK, { recursive: true, force: true });
			continue;
		}
		if (!announced) console.log(`MUTATION_LOCK waiting ${LOCK} owner=${owner || "unknown"}`);
		announced = true;
		await Bun.sleep(POLL_MS);
	}
}

function releaseLock(): void {
	if (!ownsLock) return;
	ownsLock = false;
	if (lockOwner() === process.pid) rmSync(LOCK, { recursive: true, force: true });
}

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

async function main(): Promise<number> {
	const plan = await planRun(process.argv.slice(2), { root: ROOT, dir: DIR, evidenceDir: EVIDENCE });
	if (plan.exit !== null) return plan.exit;
	const files = plan.files;
	const outcomes: FileOutcome[] = [];
	await acquireLock();
	// Bug 339: pass the built engine, so the files (each with its own TMPDIR) do not look it up themselves.
	if (needsContractEngine(process.env)) {
		process.env.ZGW_OMO_BIN = await buildContractEngine();
		console.log(`MUTATION_RUN contract engine ${process.env.ZGW_OMO_BIN.replace(process.env.HOME ?? "\u0000", "~")}`);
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
	plan.finish(outcomes);
	return counts.passed === files.length ? 0 : 1;
}

// Bug 133: once a signal arrived, the run ends only through its handler (exit 128 + signal). The main flow may finish first
// when the handler's kill ends the current file; it then waits for the handler instead of exiting with its own code.
let interrupted: Promise<void> | null = null;
for (const [signal, number] of Object.entries(SIGNALS)) {
	process.on(signal, () => {
		interrupted ??= (async () => {
			console.log(`MUTATION_INTERRUPTED signal=${signal}`);
			const temp = currentTemp;
			if (current) await killTree(current.pid);
			if (temp) {
				await reapTree(temp);
				removeTemp(temp);
			}
			releaseLock();
			process.exit(128 + number);
		})();
	});
}
process.on("exit", releaseLock);

let code = 1;
try {
	code = await main();
} catch (error) {
	if (!interrupted) throw error;
} finally {
	releaseLock();
}
if (interrupted) await interrupted;
process.exit(code);
