import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_OPERATORS, MUTATION_REGIONS } from "../unit/engine-build.guards.ts";

// Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run and ZGW_MUTATION_SLICE=1/1 runs every candidate. Each
// mutant changes one line of the engine build or of the artifact checks; the guards run them on small fake trees.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-build.guards.ts"),
	copy: ["host/omo-check/source/build.ts", "src/engine/artifact.ts", "host/omo-check/source/inputs.json"],
	timeoutMs: 40_000,
};
const SENTINELS = 8;

const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, ...MUTATION_OPERATORS]);
const sample = sampleMutants(candidates, seed, SENTINELS);
const results: Omit<MutantResult, "before" | "after">[] = [];

beforeAll(async () => {
	const first = sample[0];
	if (!first) throw new Error("engine_build_mutation_sample_empty");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
}, 180_000);

afterAll(() => {
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `engine-build-seed${seed}.json`),
			`${JSON.stringify({ seed, candidates: candidates.map((mutant) => mutant.id), results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
});

for (const [index, mutant] of sample.entries()) {
	test(`engine build sentinel ${index + 1}/${sample.length} kills a seeded mutant of the build or the artifact checks`, async () => {
		const { before: _before, after: _after, ...result } = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
		expect(result.killedBy).not.toBeNull();
	}, 180_000);
}
