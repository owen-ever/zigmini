import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/persona-definition.guards.ts";

test("persona definition watchers kill a seeded sample of definition and registry mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, {
		name: "entry-separator-insertion", pattern: /\.join\(""\)/g, replace: () => '.join("\\n")',
	}]);
	// Sample both files so the registry is always exercised, not just the larger parser.
	const sample = [
		...candidates.filter((mutant) => mutant.operator === "entry-separator-insertion"),
		...["src/persona/definition.ts", "src/persona/fields.ts"].flatMap((file) =>
			sampleMutants(candidates.filter((mutant) => mutant.file === file && mutant.operator !== "entry-separator-insertion"), seed, 8)),
	];
	const spec = { module: join(import.meta.dir, "../unit/persona-definition.guards.ts") };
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
	const evidence = { seed, killed: results.length - survivors.length, survived: survivors.length, excluded: {}, results };
	// The executor records this JSON with apply_patch; fixture runners own all temporary file writes and cleanup.
	console.log(`PERSONA_MUTATION_JSON ${JSON.stringify(evidence)}`);
	expect(survivors.map((result) => result.id)).toEqual([]);
}, 180_000);
