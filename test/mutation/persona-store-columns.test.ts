import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/persona-store-columns.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/persona-store-columns.guards.ts") };

const EQUIVALENT: Readonly<Record<string, string>> = {
	["src/store.ts#statement-deletion#0#if (!conv) throw new Error(`conversation_create_failed:${id}`);"]:
		"A successful INSERT OR IGNORE with a non-null id guarantees that getConversation finds that id; deleting this unreachable error check cannot change behavior.",
};

test("persona store column watchers kill seeded code mutations", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, 24);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const first = sample[0];
	if (!first) throw new Error("persona_mutation_candidates_missing");
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (performance.now() - started > 120_000) throw new Error(`persona_mutation_budget_exceeded:${seed}`);
		results.push(await runMutant(mutant, SPEC));
	}
	const survivors = results.filter((result) => result.killedBy === null);
	console.log(`MUTATION_JSON ${JSON.stringify({
		task: 3, seed, candidates: candidates.length, killed: results.length - survivors.length,
		survived: survivors.length, equivalent: EQUIVALENT, results,
	})}`);
	expect(survivors.map((result) => result.id)).toEqual([]);
}, 180_000);
