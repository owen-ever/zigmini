import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-collaboration-fixture.guards.ts";

test("fixture baseline guards kill a bounded fresh-seed sample", async () => {
	// Given real mutations of the new machine-manifest admission guards.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	const candidates = enumerateMutants(MUTATION_REGIONS);
	const sample = sampleMutants(candidates, seed, 12);
	const spec = { module: join(import.meta.dir, "../unit/agent-collaboration-fixture.guards.ts"),
		copy: ["test/fixtures/agent-collaboration-fixture-baseline.ts"] };
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const first = sample[0];
	if (!first) throw new TypeError("fixture_mutation_sample_empty");
	await runControl(first, spec);
	// When each sampled changed module is run through the same deterministic guards.
	const results: MutantResult[] = [];
	for (const mutant of sample) results.push(await runMutant(mutant, spec));
	// Then every changed behavior must be detected; no equivalent exclusions are used.
	const survivors = results.filter(result => result.killedBy === null);
	console.log("T1_MUTATION", JSON.stringify({ seed, results, survivors }));
	expect(survivors).toEqual([]);
}, 120_000);
