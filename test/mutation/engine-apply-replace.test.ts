import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, runControl, runMutant, sampleMutants, type GuardSpec, overBudget } from "../fixtures/mutation.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-install.guards.ts"),
	only: "replace-blocks-change-exactly-one-occurrence",
};

// Bug 300 sentinel (one of the two among six new tests): the replace-block branch of the patch applier.
test("replace-block guards kill a fresh seeded sample of apply-patch mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants([{ file: "src/engine/apply-patch.ts", anchor: "if (lines[i] === REPLACE_BLOCK) {", lines: 15 }], [NUMBER_SHIFT]);
	const sample = sampleMutants(candidates, seed, 10);
	if (!sample[0]) throw new Error("apply_replace_mutation_candidates_missing");
	await runControl(sample[0], SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const results = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `engine-apply-replace-seed${seed}.json`),
			`${JSON.stringify({ seed, candidates: candidates.map((mutant) => mutant.id), results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 150_000);
