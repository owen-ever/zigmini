import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, sampleMutants, type MutantResult, overBudget, runControl, runMutant, type GuardSpec } from "../fixtures/mutation.ts";
import { ENGINE_FILE, MUTATION_REGIONS, SCRIPT_FILE } from "../unit/heavy-slot.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Improvement 514: the mutants go into the engine src/heavy-slot.ts. runMutant copies it, its repository entry
// host/heavy-slot.ts and every file they import (importClosure), and the guards run against the import and the
// subprocess of that copy.

// The guards run real command groups, so the unmutated control takes several seconds. The base limit stays at 45 s; runControl
// adapts it to the measured control time (improvement 514 todo 6), so a slower guard set needs no higher base.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/heavy-slot.guards.ts"), guards: ["SLOT_GUARDS"], copy: [ENGINE_FILE, SCRIPT_FILE], timeoutMs: 45_000 };
/** Improvement 741: a mutant that the first group does not kill goes to the second, so every guard still counts. */
const RULES: GuardSpec = { ...SPEC, guards: ["RULE_GUARDS"] };

// Bug 520 replaced the four race-only `force: true` removals with discard(), whose final removal has no force flag.
const EQUIVALENT: Record<string, string> = {
	"src/heavy-slot.ts#boolean-flip#1#const child = Bun.spawn([...command], { env, stdin: \"inherit\", stdout: \"inherit\", stderr: \"inherit\", detached: true, windowsHide: true });":
		"windowsHide only keeps a console window from showing on Windows; the program that runs, its output and its exit code are the same, and a Mac ignores the option (test/unit/windows-hide.test.ts requires it at every site)",
	"src/heavy-slot.ts#boolean-flip#0#const top = Bun.spawnSync([\"git\", \"-C\", cwd, \"rev-parse\", \"--show-toplevel\"], { stdout: \"pipe\", stderr: \"ignore\", windowsHide: true });":
		"windowsHide only keeps a console window from showing on Windows; the program that runs, its output and its exit code are the same, and a Mac ignores the option (test/unit/windows-hide.test.ts requires it at every site)",
	// Work 63902443 (bug 607 sweep).
	"src/heavy-slot.ts#statement-deletion#0#return false;#copy2":
		"isLeftover's catch: without it the function returns undefined, and both callers in reap() use the result only as a condition (`!isLeftover(...)` and `owner !== null || isLeftover(...)`), where undefined acts as false",
	// Work 567c0b80.
	// Improvement 514, guard gaps C.
	"src/heavy-slot.ts#number-shift#0#const outcome = await supervise(command, childEnv, limitMs, options.graceMs ?? KILL_GRACE_MS, () => notice(limitLine(kind, limitMs ?? 0, lang)), (bound) => {":
		"runUnslotted's onLimit callback is called only by supervise's limit timer, which exists only when limitMs !== null, and limitMs is a constant of the run; so `limitMs ?? 0` always takes limitMs and the fallback is only there for the type",
	"src/heavy-slot.ts#number-shift#0#const first = owners.get(\"total-1\");":
		"exclusiveHolder: holdsAlone is true only when one pid owns both total-1 and total-2, and then owners.get(\"total-1\") and owners.get(\"total-2\") are that same pid; for every other owner map (one of them missing, or two different owners) both lookups lead to false. The map is built by liveOwners, so no content of the shared folder can make the two lookups differ in the result",
	"src/heavy-slot.ts#boolean-flip#0#let restart = false;":
		"acquire's first restart value is read by turn() only while freeSince is still null: both are local variables that only the same branch sets (freeSince from turn(), restart right after it), so no file in the shared slot folder can set one without the other, and turn() takes `now` for a null freeSince either way, so true and false give the same claim decision",
};

test("improvement 40 guard tests kill a seeded sample of code mutants of heavy-slot.ts", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 240_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	for (const spec of [SPEC, RULES]) await runControl(sample[0]!, spec);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const first = await runMutant(mutant, SPEC);
		const result = first.killedBy === null ? await runMutant(mutant, RULES) : first;
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-heavy-slot-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "improvement 40 src/heavy-slot.ts", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
