import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_OPERATORS, MUTATION_REGIONS } from "../unit/engine-compaction-preservation.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-compaction-preservation.guards.ts"),
	copy: [
		"src/engine/apply-patch.ts",
		"host/omo-check/patches/omo-5.1.35-request-rules.patch",
		"host/omo-check/patches/omo-5.1.35-compaction-model.patch",
		"host/omo-check/patches/omo-5.1.35-compaction-refusal.patch",
		"host/omo-check/patches/omo-5.1.35-compaction-preservation.patch",
		"host/omo-check/patches/omo-5.1.35-compaction-idle.patch",
		"host/omo-check/patches/omo-5.1.35-compaction-intent.patch",
		"test/fixtures/engine/compaction-intent",
		"src",
		"scripts",
		"assets",
		"test/fixtures/engine/request-rules",
		"test/fixtures/engine/compaction-refusal",
		"test/fixtures/engine/compaction-preservation",
	],
	timeoutMs: 10000,
};

test("preservation guards kill bounded fresh actual code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("mutation_seed_must_be_uint32");
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 8);
	if (!Number.isInteger(count) || count < 1 || count > 8) throw new Error("mutation_count_must_be_1_to_8");
	const allCandidates = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS);
	const equivalentExclusions = allCandidates.filter((mutant) => mutant.operator === "boolean-flip" &&
		mutant.before.includes(", false, undefined, true)") &&
		mutant.after === mutant.before.replace(", false, undefined, true)", ", true, undefined, true)"))
		.map((mutant) => ({ id: mutant.id, reason: "The refused flag remains true. Structured refusal and the refusal-first retry/fallback gates dominate the redundant transient flag on every compaction route." }));
	const candidates = allCandidates.filter((mutant) => !equivalentExclusions.some((excluded) => excluded.id === mutant.id));
	const sample = sampleMutants(candidates, seed, count);
	if (sample.length > 8) throw new Error("mutation_sample_exceeds_bundle_limit");
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_empty");
	const started = performance.now();
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const results = [];
	for (const mutant of sample) {
		if (overBudget(started, 110000)) throw new Error("mutation_budget_exceeded");
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `task-3-mutation-seed${seed}.json`),
			`${JSON.stringify({ seed, count, guardCount: GUARDS.length, guardRatio: 1, candidates: candidates.length, results, survivors, equivalentExclusions }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 120000);
