import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/persona-control.guards.ts";

test("persona control watchers kill bounded fresh-seed path cap lock and allowlist mutations", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	// Each region is represented; randomness chooses code mutations, never test input data.
	const sample = MUTATION_REGIONS.flatMap(region => sampleMutants(enumerateMutants([region], [RELATIONAL_FLIP]), seed, 3));
	const spec = { module: join(import.meta.dir, "../unit/persona-control.guards.ts"), copy: ["src", "host/omo-bridge", "assets"] };
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} excluded=0`);
	const first = sample[0];
	if (!first) throw new Error("persona_control_mutation_sample_empty");
	await runControl(first, spec);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (performance.now() - started > 120_000) throw new Error(`persona_control_mutation_budget_exceeded:${seed}`);
		results.push(await runMutant(mutant, spec));
	}
	const survived = results.filter(result => result.killedBy === null);
	console.log(`PERSONA_CONTROL_MUTATION_JSON ${JSON.stringify({ seed, killed: results.length - survived.length, survived: survived.length, excluded: {}, results })}`);
	expect(survived.map(result => result.id)).toEqual([]);
}, 180_000);
