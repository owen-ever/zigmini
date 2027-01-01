import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, NUMBER_SHIFT, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_OPERATORS, MUTATION_REGIONS } from "../unit/skill-commands.guards.ts";

// Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run and ZGW_MUTATION_SLICE=1/1 runs every candidate. Each
// mutant changes one line of the change to bun or of the check; the guards run them on made-up documents.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/skill-commands.guards.ts"),
	copy: ["host/omo-check/source/skill-commands.ts", "host/omo-check/source/build.ts"],
};
const SENTINELS = 8;

const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
const candidates = enumerateMutants(MUTATION_REGIONS, [NUMBER_SHIFT, ...MUTATION_OPERATORS]);
const sample = sampleMutants(candidates, seed, SENTINELS);
const results: Omit<MutantResult, "before" | "after">[] = [];

beforeAll(async () => {
	const first = sample[0];
	if (!first) throw new Error("skill_commands_mutation_sample_empty");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
}, 180_000);

afterAll(() => {
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `skill-commands-seed${seed}.json`),
			`${JSON.stringify({ seed, candidates: candidates.map((mutant) => mutant.id), results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
});

for (const [index, mutant] of sample.entries()) {
	test(`skill commands sentinel ${index + 1}/${sample.length} kills a seeded mutant of the change to bun or of its check`, async () => {
		const { before: _before, after: _after, ...result } = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
		expect(result.killedBy).not.toBeNull();
	}, 180_000);
}
