import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_OPERATORS, MUTATION_REGIONS } from "../engine-source/omo-desktop-engine-source.guards.ts";

// Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run. Each mutant rewrites an added line of the
// omo-desktop-engine-source patch, the line of src/engine/build-id.ts that names our engine, or the address that
// host/omo-check/source/mirrors.ts names; the guards run the engine's own download with them.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../engine-source/omo-desktop-engine-source.guards.ts"),
	guards: ["BEHAVIOR_GUARDS"],
	copy: ["src/engine", "host/omo-check/source"],
	timeoutMs: 60_000,
};
const SENTINELS = 6;

const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
// In the patch only added lines are code under test; a mutated context line just stops the patch from applying.
const candidates = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS).filter((mutant) => !mutant.file.endsWith(".patch") || mutant.before.startsWith("+"));
const sample = sampleMutants(candidates, seed, SENTINELS);
const results: Omit<MutantResult, "before" | "after">[] = [];

beforeAll(async () => {
	const first = sample[0];
	if (!first || sample.length < SENTINELS) throw new Error("engine_source_omo_desktop_engine_source_mutation_sample_incomplete");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
}, 60_000);

afterAll(() => {
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `engine-source-omo-desktop-engine-source-seed${seed}.json`),
			`${JSON.stringify({ seed, candidates: candidates.map((mutant) => mutant.id), results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
});

// ZGW_MUTATION_SLICE=1/1 returns every candidate (a full sweep); each gets its own sentinel test.
const tests = Math.max(SENTINELS, sample.length);
for (let index = 0; index < tests; index++) {
	test(`engine source omo-desktop-engine-source sentinel ${index + 1}/${tests} kills a seeded mutant of the download`, async () => {
		const mutant = sample[index];
		if (!mutant) throw new Error("engine_source_omo_desktop_engine_source_mutation_sample_empty");
		const { before: _before, after: _after, ...result } = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
		expect(result.killedBy).not.toBeNull();
	}, 120_000);
}
