import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/mutation-enumerate.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/mutation-enumerate.guards.ts"),
	copy: ["test/fixtures/mutation.ts", "test/fixtures/mutation-duplicate-lines.txt", "test/fixtures/mutation-type-lines.ts"],
	timeoutMs: 10_000,
};

test("bug 607 mutant candidate guards kill bounded seeded code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Math.min(64, Math.max(1, Number(process.env.ZGW_MUTATION_COUNT ?? 24)));
	const candidates = enumerateMutants(MUTATION_REGIONS);
	const sample = sampleMutants(candidates, seed, count);
	const first = sample[0];
	if (!first) throw new Error("mutation_enumerate_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const started = performance.now();
	await runControl(first, SPEC, (mutant) => runMutant(mutant, SPEC));
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`mutation_budget_exceeded seed=${seed} completed=${results.length}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `mutation-enumerate-seed${seed}.json`), `${JSON.stringify({
		target: "test/fixtures/mutation.ts enumerateMutants", seed, count, candidates: candidates.length, excluded: {}, ms, results, survivors,
	}, null, 2)}\n`);
	expect(survivors).toEqual([]);
}, 150_000);
