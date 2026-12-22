import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, sampleMutants, type MutantResult, runControl, runMutant, type GuardSpec } from "../fixtures/mutation.ts";
import { ENGINE_FILE, MUTATION_REGIONS, SCRIPT_FILE } from "../unit/heavy-slot.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Improvement 514: the mutants go into the engine src/heavy-slot.ts. runMutant copies it, its repository entry
// host/heavy-slot.ts and every file they import (importClosure), and the guards run against the import and the
// subprocess of that copy.

// Work 567c0b80: the guards run real command groups (limit, grace kill, perl alarm, three signals), about 4.3 s. Improvement
// 514 added the seeded races over attempt() (two and three claimers, 200 orders each) and the guards of the dynamic total,
// so the unmutated guards take about 7 s in a plain process (2026-12-22). The mutant limit stays ten times the control
// (runControl's rule); a killed mutant usually stops at its first failing guard, long before the races at the end.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/heavy-slot.guards.ts"), copy: [ENGINE_FILE, SCRIPT_FILE], timeoutMs: 120_000 };

// Bug 520 replaced the four race-only `force: true` removals with discard(), whose final removal has no force flag.
const EQUIVALENT: Record<string, string> = {
	// Work 63902443 (bug 607 sweep).
	"src/heavy-slot.ts#statement-deletion#0#return false;#copy2":
		"isLeftover's catch: without it the function returns undefined, and both callers in reap() use the result only as a condition (`!isLeftover(...)` and `owner !== null || isLeftover(...)`), where undefined acts as false",
	// Work 567c0b80.
	"src/heavy-slot.ts#relational-flip#0#while (groupAlive(pgid) && Date.now() < until) await Bun.sleep(GROUP_POLL_MS);":
		"untilGone's wall-clock bound: `<=` instead of `<` differs only when Date.now() equals the bound to the millisecond, and then adds one more 50 ms poll of a group that is still alive; the signals sent and the result do not change",
};

test("improvement 40 guard tests kill a seeded sample of code mutants of heavy-slot.ts", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 240_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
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
