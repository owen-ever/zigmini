import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult } from "../fixtures/mutation.ts";
import { MANIFEST, MUTATION_OPERATORS, MUTATION_REGIONS } from "../unit/engine-5179-git-master-original.guards.ts";

// Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run. Each mutant changes one setting override of the
// git-master-original patch (bug 569); the guards apply the mutated patch onto the built contract engine's stock files.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-5179-git-master-original.guards.ts"),
	guards: ["BEHAVIOR_GUARDS"],
	copy: ["src/engine/apply-patch.ts", "src/engine/compat.json", MANIFEST, "host/omo-check/patches"],
	timeoutMs: 30_000,
};

const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
const candidates = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS);
const NAMED = new Set(MUTATION_OPERATORS.map((operator) => operator.name));
// Every named operator has exactly one site and always runs; the seed picks ten of the generic operators' mutants.
const named = candidates.filter((mutant) => NAMED.has(mutant.operator));
const sample = [...named, ...sampleMutants(candidates.filter((mutant) => !NAMED.has(mutant.operator)), seed, 10)];
const results: Omit<MutantResult, "before" | "after">[] = [];

beforeAll(async () => {
	if (named.length !== MUTATION_OPERATORS.length) throw new Error(`engine_5179_git_master_mutation_sites:${named.length}/${MUTATION_OPERATORS.length}`);
	await runControl(sample[0]!, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
}, 60_000);

afterAll(() => {
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `engine-5179-git-master-original-seed${seed}.json`),
			`${JSON.stringify({ seed, candidates: candidates.map((mutant) => mutant.id), results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
});

sample.forEach((mutant, index) => {
	test(`5179 git-master-original sentinel ${index + 1}/${sample.length} kills a mutant of the patch (${mutant.operator})`, async () => {
		const { before: _before, after: _after, ...result } = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
		expect(result.killedBy).not.toBeNull();
	}, 60_000);
});
