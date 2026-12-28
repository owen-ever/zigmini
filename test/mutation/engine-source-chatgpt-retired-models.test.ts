import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_OPERATORS, MUTATION_REGIONS } from "../engine-source/chatgpt-retired-models.guards.ts";

// Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run. Each mutant rewrites one added line of the
// chatgpt-retired-models source patch (bug 843); the guards replay the mutated patch on the upstream source and run it.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../engine-source/chatgpt-retired-models.guards.ts"),
	guards: ["BEHAVIOR_GUARDS"],
	copy: ["src/engine/apply-patch.ts", "host/omo-check/source"],
	timeoutMs: 60_000,
};
const SENTINELS = 4;

const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
// Only the patch's own operators: the line of the list also holds a hundred flags of the other models, and flipping those would crowd out
// the mutants that bring a retired model back.
const own = new Set(MUTATION_OPERATORS.map((operator) => operator.name));
const candidates = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS).filter((mutant) => own.has(mutant.operator));
const sample = sampleMutants(candidates, seed, SENTINELS);
const results: Omit<MutantResult, "before" | "after">[] = [];
/** An id ends with its line, and the line of the list is 20 KB long: file, operator and occurrence name the mutant. */
const short = (id: string): string => id.split("#", 3).join("#");

beforeAll(async () => {
	const first = sample[0];
	if (!first || sample.length < SENTINELS) throw new Error("engine_source_chatgpt_retired_models_mutation_sample_incomplete");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
}, 60_000);

afterAll(() => {
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `engine-source-chatgpt-retired-models-seed${seed}.json`),
			`${JSON.stringify({ seed, candidates: candidates.map((mutant) => short(mutant.id)), results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
});

// ZGW_MUTATION_SLICE=1/1 returns every candidate (a full sweep); each gets its own sentinel test.
const tests = Math.max(SENTINELS, sample.length);
for (let index = 0; index < tests; index++) {
	test(`engine source chatgpt-retired-models sentinel ${index + 1}/${tests} kills a seeded mutant of the list and the search model`, async () => {
		const mutant = sample[index];
		if (!mutant) throw new Error("engine_source_chatgpt_retired_models_mutation_sample_empty");
		const { before: _before, after: _after, ...run } = await runMutant(mutant, SPEC);
		const result = { ...run, id: short(run.id) };
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
		expect(result.killedBy).not.toBeNull();
	}, 120_000);
}
