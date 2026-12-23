import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult } from "../fixtures/mutation.ts";
import { MANIFEST, MUTATION_REGIONS } from "../unit/engine-5179-command-keeper.guards.ts";
import { isCode, MUTATION_OPERATORS } from "../unit/engine-5179-update-background.guards.ts";

// Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run. Each mutant rewrites one added line of the
// command-keeper patch (bug 704); the guards apply the mutated patch onto the built contract engine's stock files and run it.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-5179-command-keeper.guards.ts"),
	guards: ["BEHAVIOR_GUARDS"],
	copy: ["src/engine/apply-patch.ts", "src/engine/compat.json", MANIFEST, "host/omo-check/patches"],
	timeoutMs: 30_000,
};
const SENTINELS = 6;

const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
// Only added lines are code under test; a mutated context or removed line just stops the patch from applying.
const candidates = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS).filter((mutant) => isCode(mutant.before));
const sample = sampleMutants(candidates, seed, SENTINELS);
const results: Omit<MutantResult, "before" | "after">[] = [];

beforeAll(async () => {
	const first = sample[0];
	if (!first || sample.length < SENTINELS) throw new Error("engine_5179_command_keeper_mutation_sample_incomplete");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
}, 60_000);

afterAll(() => {
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `engine-5179-command-keeper-seed${seed}.json`),
			`${JSON.stringify({ seed, candidates: candidates.map((mutant) => mutant.id), results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
});

// ZGW_MUTATION_SLICE=1/1 returns every candidate (a full sweep); each gets its own sentinel test.
const tests = Math.max(SENTINELS, sample.length);
for (let index = 0; index < tests; index++) {
	test(`5179 command-keeper sentinel ${index + 1}/${tests} kills a seeded mutant of the kept commands`, async () => {
		const mutant = sample[index];
		if (!mutant) throw new Error("engine_5179_command_keeper_mutation_sample_empty");
		const { before: _before, after: _after, ...result } = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
		expect(result.killedBy).not.toBeNull();
	}, 60_000);
}
