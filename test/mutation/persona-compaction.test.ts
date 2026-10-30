import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/persona-compaction.guards.ts";

test("persona compaction watchers kill fresh-seed startup and lock branch mutations", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const sample = MUTATION_REGIONS.flatMap(region => sampleMutants(enumerateMutants([region]), seed, 4));
	const spec = { module: join(import.meta.dir, "../unit/persona-compaction.guards.ts"), copy: ["src", "host/omo-bridge", "assets"] };
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} excluded=0`);
	const first = sample[0];
	if (!first) throw new Error("persona_compaction_mutation_sample_empty");
	await runControl(first, spec);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (performance.now() - started > 120_000) throw new Error(`persona_compaction_mutation_budget_exceeded:${seed}`);
		results.push(await runMutant(mutant, spec));
	}
	const survived = results.filter(result => result.killedBy === null);
	console.log(`PERSONA_COMPACTION_MUTATION_JSON ${JSON.stringify({ seed, killed: results.length - survived.length,
		survived: survived.length, excluded: {}, results })}`);
	expect(survived.map(result => result.id)).toEqual([]);
}, 180_000);
