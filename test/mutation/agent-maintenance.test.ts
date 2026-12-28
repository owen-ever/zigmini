import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-maintenance.guards.ts";

test("agent maintenance guards kill a fresh seeded sample", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS);
	const sample = sampleMutants(candidates, seed, 24);
	const spec = {
		module: join(import.meta.dir, "../unit/agent-maintenance.guards.ts"),
		copy: ["src/maintenance.ts", "src/main-waits.ts", "host/omo-bridge/continuity-control.ts"],
	};
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const first = sample[0];
	if (!first) throw new Error("mutation_sample_empty");
	await runControl(first, spec);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		results.push(await runMutant(mutant, spec));
	}
	const survivors = results.filter(result => result.killedBy === null);
	console.log(`AGENT_MAINTENANCE_MUTATION_JSON ${JSON.stringify({ seed, killed: results.length - survivors.length, survived: survivors.length, excluded: [], results })}`);
	expect(survivors.map(result => result.id)).toEqual([]);
}, 180_000);
