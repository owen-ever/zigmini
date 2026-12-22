import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, runControl, runMutant, sampleMutants, type GuardSpec, overBudget } from "../fixtures/mutation.ts";
import { FIXTURE, MANIFEST, PATCH } from "../unit/engine-5151-terra.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-5151-terra.guards.ts"),
	guards: ["BEHAVIOR_GUARDS"],
	copy: ["src/engine/apply-patch.ts", FIXTURE, MANIFEST, PATCH],
};

// One mutation sentinel out of five new tests (20%). All three shipped copies must kill real code mutations.
test("Terra catalog behavior kills seeded metadata mutations in every runtime copy", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants([{ file: PATCH, anchor: '+"chat:gpt-6.1-terra":', lines: 1 }], [NUMBER_SHIFT]);
	const first = candidates[0];
	if (!first) throw new Error("terra_mutation_candidates_missing");
	// Each copy has the same added line. Apply each chosen replacement to each hunk, not just the first copy.
	const lines = readPatchLines();
	const targetLines = lines.flatMap((line, index) => line.startsWith('+"chat:gpt-6.1-terra":') ? [index + 1] : []);
	if (targetLines.length !== 3) throw new Error("terra_mutation_copies_missing");
	const sample = targetLines.flatMap((line, index) => sampleMutants(candidates, seed + index, 2)
		.map((mutant) => ({ ...mutant, id: `${mutant.id}#copy${index}`, line })));
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length * targetLines.length}`);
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
		writeFileSync(join(directory, `engine-5151-terra-seed${seed}.json`), `${JSON.stringify({ seed, results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 150_000);

function readPatchLines(): string[] {
	return readFileSync(join(import.meta.dir, "../..", PATCH), "utf8").split("\n");
}
