import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, overBudget } from "../fixtures/mutation.ts";
import { FIXTURE, MUTATION_OPERATORS, MUTATION_REGIONS, PATCHES } from "../unit/engine-5148-provenance.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-5148-provenance.guards.ts"),
	guards: ["BEHAVIOR_GUARDS"],
	copy: ["src/engine/apply-patch.ts", FIXTURE, ...PATCHES, "host/omo-check/patches/omo-5.1.48-gateway-port.manifest.json"],
};

test("5148 actual executable patch changes are killed by direct behavior sentinels", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS);
	// Every sentinel gets one real code mutation; the seed chooses its operator.
	const sample = MUTATION_REGIONS.flatMap((region, index) => sampleMutants(
		candidates.filter((mutant) => mutant.file === region.file && mutant.before.includes(region.anchor)), seed + index, 1));
	const first = sample[0];
	if (!first || sample.length !== 4) throw new Error("engine_5148_mutation_sample_incomplete");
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
		writeFileSync(join(directory, `engine-5148-seed${seed}.json`), `${JSON.stringify({ seed, results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 150_000);
