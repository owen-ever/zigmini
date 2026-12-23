import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/work-watch-verdict.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Bugs 646 to 652 and 654: mutants change one line of the watcher's verdict, alert and card rules, the store's end of an input wait, or the
// router's hand-over of the entries it read; the guards run the mutant tree's store, watcher, router and slot reader.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/work-watch-verdict.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("bugs 646 to 654 guards kill a fresh seeded sample of the work watcher's verdict mutants", async () => {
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-work-watch-verdict-seed${seed}.json`);
	await Bun.write(file, `${JSON.stringify({ target: "bugs 646 to 652 and 654 work watcher verdicts (src/work-watch.ts, src/store.ts, src/work.ts)", seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((m) => m.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((mutant) => mutant.id)).toEqual([]);
}, 240_000);
