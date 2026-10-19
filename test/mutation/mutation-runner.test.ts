import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeTemp } from "../fixtures/mutation-safe.ts";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationRegion, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { CHILD_REGIONS, CONTROL_REGIONS, COPY, LOCK_REGIONS, RUN_REGIONS, SUPERVISOR_REGIONS, TREE_REGIONS } from "../unit/mutation-runner.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Bug 121: mutates the mutation runners themselves (test/fixtures/mutation.ts, scripts/mutation-run.ts); each mutant tree
// holds copies of both, and its guards drive the copy against throwaway fake suites and fake source trees.

const GUARDS_MODULE = join(import.meta.dir, "../unit/mutation-runner.guards.ts");

// Bug 137: these mutants change code that removes files and kills processes, so every mutant runs in a sandbox: a temp
// HOME, BUN_INSTALL and PATH, and bun only through a link in the sandbox (ZGW_MUTATION_BUN), never by its real path.
const SANDBOX = mkdtempSync(join(tmpdir(), "zgw-mutant-sandbox-"));
for (const dir of ["bin", "home", "bun-install"]) mkdirSync(join(SANDBOX, dir));
symlinkSync(process.execPath, join(SANDBOX, "bin", "bun"));
Object.assign(process.env, { HOME: join(SANDBOX, "home"), BUN_INSTALL: join(SANDBOX, "bun-install"),
	PATH: `${join(SANDBOX, "bin")}:/usr/bin:/bin`, ZGW_MUTATION_BUN: join(SANDBOX, "bin", "bun") });
afterAll(() => removeTemp(SANDBOX));

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"scripts/mutation-run.ts#boolean-flip#1#rmSync(LOCK, { recursive: true, force: true });":
		"the path was just created or read by this process; force only matters if another process removes it in between, a race no single-process guard can produce",
	"scripts/mutation-run.ts#boolean-flip#1#if (lockOwner() === process.pid) rmSync(LOCK, { recursive: true, force: true });":
		"the path was just created or read by this process; force only matters if another process removes it in between, a race no single-process guard can produce",
	"scripts/mutation-run.ts#boolean-flip#0#ownsLock = false;":
		"the flag only stops a second release; the second release reads the pid file, which no longer names this process once the lock was removed, so it removes nothing",
	"scripts/mutation-run.ts#number-shift#0#}, limitS * 1000);":
		"changes a millisecond conversion by 0.1%; limits and reports are whole seconds, so no deterministic guard can tell the two apart",
	"scripts/mutation-run.ts#number-shift#0#const deadline = started + TOTAL_S * 1000;":
		"changes a millisecond conversion by 0.1%; limits and reports are whole seconds, so no deterministic guard can tell the two apart",
	"scripts/mutation-run.ts#number-shift#0#const remainingS = Math.floor((deadline - performance.now()) / 1000);":
		"changes a millisecond conversion by 0.1%; limits and reports are whole seconds, so no deterministic guard can tell the two apart",
	"scripts/mutation-run.ts#number-shift#0#const seconds = Math.round((performance.now() - started) / 1000);":
		"changes a millisecond conversion by 0.1%; limits and reports are whole seconds, so no deterministic guard can tell the two apart",
	"scripts/mutation-run.ts#relational-flip#0#if (owner > 0 && (await ancestors()).has(owner)) {":
		"owner 0 (no pid file) is never in the ancestor set: the ancestor walk stops at a parent pid of 0",
	"scripts/mutation-run.ts#relational-flip#0#if (owner > 0 && !alive(owner)) {":
		"owner 0 reaches alive(0), and kill(0, 0) signals this process group, so 0 always counts as alive and is never reclaimed",
	"scripts/mutation-run.ts#number-shift#0#if (owner > 0 && !alive(owner)) {":
		"owner 1 never reaches this line: pid 1 is an ancestor of every process, so the line before reuses the lock",
	"test/fixtures/mutation.ts#statement-deletion#0#if (code !== \"ESRCH\" && code !== \"EPERM\") throw error;":
		"process.kill with a known signal name on this process's own descendants fails only with ESRCH or EPERM, which are already ignored; no other error can reach the deleted throw",
	"test/fixtures/mutation.ts#relational-flip#0#for (let round = 0; round < 3; round++) {":
		"the stop passes repeat only to catch processes forked while the tree is collected; two, three or four passes give the same tree unless a process forks in that moment, a race no guard can produce",
	"test/fixtures/mutation.ts#number-shift#0#for (let round = 0; round < 3; round++) {":
		"the stop passes repeat only to catch processes forked while the tree is collected; two, three or four passes give the same tree unless a process forks in that moment, a race no guard can produce",
	"test/fixtures/mutation.ts#number-shift#1#for (let round = 0; round < 3; round++) {":
		"the stop passes repeat only to catch processes forked while the tree is collected; two, three or four passes give the same tree unless a process forks in that moment, a race no guard can produce",
	"test/fixtures/mutation.ts#logical-flip#0#if (pid && ppid) parents.set(pid, ppid);":
		"ps lists no pid 0, and a parent pid of 0 (launchd) is never in the tree, so entries with a zero never join it",
	"test/fixtures/mutation.ts#equality-flip#1#if (code !== \"ESRCH\" && code !== \"EPERM\") throw error;":
		"EPERM from a group signal appeared only by chance on macOS while group members were exiting; a deterministic guard would have to signal another user's process group",
	"test/fixtures/mutation.ts#boolean-flip#0#for (const [pid, ppid] of parents) if (tree.has(ppid) && !tree.has(pid)) { tree.add(pid); grew = true; }":
		"ps lists processes by rising pid and a child's pid is above its parent's unless pids wrapped around, so one pass over the list already collects the whole tree",
};

async function sweep(name: string, regions: readonly MutationRegion[], spec: GuardSpec, defaultCount = 4): Promise<void> {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? defaultCount);
	const candidates = enumerateMutants(regions, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, spec);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), verdict: result.verdict, killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-mutation-runner-${name}-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: `bug 121 mutation runner (${name})`, seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}

test("bug 121 verdict guards kill a seeded sample of mutants of the child-process verdict and tree kill", () =>
	sweep("child", CHILD_REGIONS, { module: GUARDS_MODULE, guards: ["VERDICT_GUARDS"], copy: COPY, timeoutMs: 80_000 }), 300_000);

test("bug 121 verdict guards kill a seeded sample of mutants of the mutant tree", () =>
	sweep("tree", TREE_REGIONS, { module: GUARDS_MODULE, guards: ["VERDICT_GUARDS"], copy: COPY, timeoutMs: 80_000 }, 2), 300_000);

test("bug 133 verdict guards kill a seeded sample of mutants of the child supervisor and its temp dirs", () =>
	sweep("supervisor", SUPERVISOR_REGIONS, { module: GUARDS_MODULE, guards: ["VERDICT_GUARDS"], copy: COPY, timeoutMs: 80_000 }), 300_000);

test("bug 121 control guards kill a seeded sample of mutants of the control check and limit", () =>
	sweep("control", CONTROL_REGIONS, { module: GUARDS_MODULE, guards: ["CONTROL_GUARDS"], copy: COPY, timeoutMs: 15_000 }), 100_000);

test("bug 121 script guards kill a seeded sample of mutants of the run script's shared lock", () =>
	sweep("script-lock", LOCK_REGIONS, { module: GUARDS_MODULE, guards: ["SCRIPT_GUARDS"], copy: COPY, timeoutMs: 160_000 }, 2), 300_000);

test("bug 121 script guards kill a seeded sample of mutants of the run script's file and run limits", () =>
	sweep("script-run", RUN_REGIONS, { module: GUARDS_MODULE, guards: ["SCRIPT_GUARDS"], copy: COPY, timeoutMs: 160_000 }, 2), 300_000);
