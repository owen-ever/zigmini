import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, overBudget } from "../fixtures/mutation.ts";
import { AUTHORITY_PATCH, FIXTURE, MANIFEST, MUTATION_OPERATORS, MUTATION_REGIONS, PATCHES } from "../unit/engine-5151-failover.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-5151-failover.guards.ts"),
	guards: ["BEHAVIOR_GUARDS"],
	// The guards also replay the thinking-scope and the two 357 patches (revision 8), so the whole patch folder is copied;
	// the mutated patch line is written after the copy.
	copy: ["src/engine/apply-patch.ts", FIXTURE, ...PATCHES, AUTHORITY_PATCH, MANIFEST, "host/omo-check/patches"],
};

test("5151 provider failover patch changes are killed by direct behavior sentinels", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS);
	const sample = MUTATION_REGIONS.flatMap((region, index) => sampleMutants(
		candidates.filter((mutant) => mutant.file === region.file && mutant.before.includes(region.anchor)), seed + index, 1));
	const first = sample[0];
	if (!first || sample.length !== MUTATION_REGIONS.length) throw new Error("engine_5151_mutation_sample_incomplete");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const results = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `engine-5151-failover-seed${seed}.json`), `${JSON.stringify({ seed, results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 150_000);
