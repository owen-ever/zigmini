import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/persona-files.guards.ts";

test("persona file guards kill a fresh seeded sample of storage mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		{ name: "retention-shift", pattern: /\.slice\(20\)/g, replace: () => ".slice(21)" },
	]);
	// Always exercise retention; choose the other seven mutations from the fresh seed.
	const sample = [
		...candidates.filter((mutant) => mutant.operator === "retention-shift"),
		...sampleMutants(candidates.filter((mutant) => mutant.operator !== "retention-shift"), seed, 7),
	];
	const spec = { module: join(import.meta.dir, "../unit/persona-files.guards.ts") };
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const first = sample[0];
	if (!first) throw new Error("mutation_sample_empty");
	await runControl(first, spec);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (performance.now() - started > 120_000) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		results.push(await runMutant(mutant, spec));
	}
	const survivors = results.filter((result) => result.killedBy === null);
	console.log(`PERSONA_FILES_MUTATION_JSON ${JSON.stringify({ seed, killed: results.length - survivors.length, survived: survivors.length, excluded: {}, results })}`);
	expect(survivors.map((result) => result.id)).toEqual([]);
}, 180_000);
