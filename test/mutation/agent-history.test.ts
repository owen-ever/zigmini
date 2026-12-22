import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, type MutantResult, type MutationOperator, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-history.guards.ts";

test("agent history watchers kill bounded fresh-seed scope limit and research-rule mutations", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	// Each region is represented; randomness chooses code mutations, never test input data.
	const historyOperators: readonly MutationOperator[] = [
		{ name: "agent-scope-inversion", pattern: /WHERE c\.agent_id = \?/g, replace: () => "WHERE c.agent_id != ?" },
		{ name: "literal-escape-removal", pattern: /query\.replace\([^\n]+\)/g, replace: () => "query" },
	];
	const sample = MUTATION_REGIONS.flatMap(region => sampleMutants(enumerateMutants([region], [RELATIONAL_FLIP, NUMBER_SHIFT, ...historyOperators]), seed, 3));
	const spec = { module: join(import.meta.dir, "../unit/agent-history.guards.ts"), copy: ["src", "host/omo-bridge", "assets"] };
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} excluded=0`);
	const first = sample[0];
	if (!first) throw new Error("agent_history_mutation_sample_empty");
	await runControl(first, spec);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`agent_history_mutation_budget_exceeded:${seed}`);
		results.push(await runMutant(mutant, spec));
	}
	const survived = results.filter(result => result.killedBy === null);
	console.log(`AGENT_HISTORY_MUTATION_JSON ${JSON.stringify({ seed, killed: results.length - survived.length, survived: survived.length, excluded: {}, results })}`);
	expect(survived.map(result => result.id)).toEqual([]);
}, 180_000);
