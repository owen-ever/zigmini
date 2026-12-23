import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_OPERATORS, MUTATION_REGIONS, PATCH } from "../unit/engine-compaction-refusal.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-compaction-refusal.guards.ts"),
	copy: [
		"src/engine/apply-patch.ts", PATCH, "host/omo-check/patches/omo-5.1.35-request-rules.patch",
		"test/fixtures/engine/compaction-refusal", "test/fixtures/engine/request-rules",
	],
};

test("compaction refusal guards kill a fresh bounded sample of actual code mutants", async () => {
	// Given: the fixture runner copies and mutates the executable patch, not its input values.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 8);
	if (!Number.isInteger(count) || count < 1 || count > 8) throw new Error("mutation_count_must_be_1_to_8");
	const candidates = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS);
	const sample = sampleMutants(candidates, seed, count);
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_empty");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const results = [];
	const started = performance.now();
	// When: the same guards execute each randomly sampled code mutation.
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/gateway-provider-compaction/attempt-01");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `task-2-mutation-seed${seed}.json`), `${JSON.stringify({ seed, count, candidates: candidates.length, results, survivors, equivalentExclusions: [] }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	// Then: the unmutated control passes, and no sampled mutant survives.
	expect(survivors).toEqual([]);
}, 150_000);
