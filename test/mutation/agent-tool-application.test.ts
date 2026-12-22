import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-tool-application.guards.ts";

test("agent tool application guards kill a fresh seeded sample of mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]);
	const sample = sampleMutants(candidates, seed, 16);
	const spec = { module: join(import.meta.dir, "../unit/agent-tool-application.guards.ts") };
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const first = sample[0];
	if (!first) throw new Error("mutation_sample_empty");
	await runControl(first, spec);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (overBudget(started, 150_000)) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		results.push(await runMutant(mutant, spec));
	}
	const survivors = results.filter((result) => result.killedBy === null);
	console.log(`AGENT_TOOL_APPLICATION_MUTATION_JSON ${JSON.stringify({ seed, killed: results.length - survivors.length, survived: survivors.length, excluded: {}, results })}`);
	expect(survivors.map((result) => result.id)).toEqual([]);
}, 200_000);
