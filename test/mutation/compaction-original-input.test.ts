import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/compaction-original-input.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/compaction-original-input.guards.ts"),
	copy: ["src", "scripts", "assets"],
};
// acceptedInputId's caller reads its result only through `?? crypto.randomUUID()`: undefined and null take the same branch.
const EQUIVALENT: Readonly<Record<string, string>> = {
	"src/hub.ts#statement-deletion#0#return null;": "acceptedInputId falling off the end returns undefined, which the only caller's ?? treats like null",
};

test("original input receipt guards kill a bounded seeded sample of actual code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, 8).slice(0, 8);
	const first = sample[0];
	if (!first) throw new Error("original_input_mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`original_input_mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `compaction-original-input-mutations-seed${seed}.json`);
	writeFileSync(file, JSON.stringify({ seed, candidates: candidates.length, excluded: EQUIVALENT, ms,
		results, survivors: survivors.map((mutant) => mutant.id) }, null, 2) + "\n");
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	expect(survivors.map((mutant) => mutant.id)).toEqual([]);
}, 120_000);
