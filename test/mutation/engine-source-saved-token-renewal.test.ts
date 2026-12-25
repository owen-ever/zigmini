import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_OPERATORS, MUTATION_REGIONS } from "../engine-source/saved-token-renewal.guards.ts";

// Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run. Each mutant rewrites one added line of the
// saved-token-renewal source patch (bug 799); the guards replay the mutated patch on the upstream source and run it.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../engine-source/saved-token-renewal.guards.ts"),
	guards: ["GUARDS"],
	copy: ["src/engine/apply-patch.ts", "host/omo-check/source"],
	timeoutMs: 60_000,
};
const SENTINELS = 6;
const EQUIVALENT: Record<string, string> = {
	"host/omo-check/source/senpi/saved-token-renewal.patch#boolean-flip#0#+\t\t\t\t\treturn refused ? { error: SIGN_IN_NEEDED } : { tokenExpired: true };":
		"The value of tokenExpired is never read: UsagePoller.#read, the only caller, just asks `\"tokenExpired\" in credential`, and its type allows only true.",
};

const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
// Only added lines are code under test; a mutated context line just stops the patch from applying.
const all = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS).filter((mutant) => mutant.before.startsWith("+"));
const candidates = all.filter((mutant) => !(mutant.id in EQUIVALENT));
const sample = sampleMutants(candidates, seed, SENTINELS);
const results: Omit<MutantResult, "before" | "after">[] = [];

beforeAll(async () => {
	expect(Object.keys(EQUIVALENT).filter((id) => !all.some((mutant) => mutant.id === id))).toEqual([]);
	const first = sample[0];
	if (!first || sample.length < SENTINELS) throw new Error("engine_source_saved_token_renewal_mutation_sample_incomplete");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
}, 60_000);

afterAll(() => {
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `engine-source-saved-token-renewal-seed${seed}.json`),
			`${JSON.stringify({ seed, candidates: candidates.map((mutant) => mutant.id), excluded: EQUIVALENT, results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
});

// ZGW_MUTATION_SLICE=1/1 returns every candidate (a full sweep); each gets its own sentinel test.
const tests = Math.max(SENTINELS, sample.length);
for (let index = 0; index < tests; index++) {
	test(`engine source saved-token-renewal sentinel ${index + 1}/${tests} kills a seeded mutant of the renewal and the refused sign-in`, async () => {
		const mutant = sample[index];
		if (!mutant) throw new Error("engine_source_saved_token_renewal_mutation_sample_empty");
		const { before: _before, after: _after, ...result } = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
		expect(result.killedBy).not.toBeNull();
	}, 120_000);
}
