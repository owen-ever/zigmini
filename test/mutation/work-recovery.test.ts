import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/work-recovery.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Bugs 655 and 674: mutants change one line of the recovery after a reconnect (src/work.ts, src/work-recovery.ts); the guards run the mutant tree's src/.

// The guards run hours of fake time against a real store, so the control needs more than a tenth of the default 10 s limit.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/work-recovery.guards.ts"), timeoutMs: 30_000 };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/work.ts#relational-flip#0#if (attempt < (this.appliedAttempts.get(workId) ?? 0)) return false;": "every attempt has its own number and asks once, so the two sides are never equal",
	"src/work.ts#statement-deletion#0#this.rechecks.delete(workId);": "the map then keeps the handle of a timer that already ran; its only readers pass it to clearTimeout, which ignores it",
};

test("bug 655 and 674 guards kill a fresh seeded sample of the work recovery mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 16));
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 200_000)) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-work-recovery-seed${seed}.json`);
	await Bun.write(file, `${JSON.stringify({ target: "bugs 655 and 674 work recovery after a reconnect (src/work.ts, src/work-recovery.ts)", seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((m) => m.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((mutant) => mutant.id)).toEqual([]);
}, 240_000);
