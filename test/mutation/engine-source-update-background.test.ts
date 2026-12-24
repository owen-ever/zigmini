import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_OPERATORS, MUTATION_REGIONS } from "../engine-source/update-background.guards.ts";

// Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run. Each mutant rewrites one added line of the
// update-background source patch; the guards replay the mutated patch on the upstream source and run it.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../engine-source/update-background.guards.ts"),
	guards: ["BEHAVIOR_GUARDS"],
	copy: ["src/engine/apply-patch.ts", "host/omo-check/source"],
	timeoutMs: 60_000,
};
const SENTINELS = 3;
/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"host/omo-check/source/senpi/update-background.patch#equality-flip#0#+\t\tif ((this._sessionStartEvent.continued !== true && !moved) || this._restartContinued) return;":
		"Without the drain's hold and the handoff notice (`moved` is false), restartRelease reads the same holds in the same step and finds nothing to release, " +
		"so the method returns either way. Only _restartContinued differs, and a session object is bound, and this method called, once: a replaced session is a new object.",
	"host/omo-check/source/senpi/update-background.patch#logical-flip#1#+\t\tif ((this._sessionStartEvent.continued !== true && !moved) || this._restartContinued) return;":
		"The first and only call has _restartContinued false. Then the changed line never returns, and without the drain's hold and the notice " +
		"restartRelease finds nothing to release, so the method returns just after it.",
	"host/omo-check/source/senpi/update-background.patch#boolean-flip#0#+\t\tif ((this._sessionStartEvent.continued !== true && !moved) || this._restartContinued) return;":
		"continued is true or absent, never false, so the changed line returns whenever moved is false. For a continued session that did not move, " +
		"restartRelease finds nothing to release, and the method returns just after the line anyway.",
};

const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
// Only added lines are code under test; a mutated context line just stops the patch from applying.
const candidates = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS).filter((mutant) => mutant.before.startsWith("+") && !(mutant.id in EQUIVALENT));
const sample = sampleMutants(candidates, seed, SENTINELS);
const results: Omit<MutantResult, "before" | "after">[] = [];

beforeAll(async () => {
	const first = sample[0];
	if (!first || sample.length < SENTINELS) throw new Error("engine_source_update_background_mutation_sample_incomplete");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
}, 60_000);

afterAll(() => {
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `engine-source-update-background-seed${seed}.json`),
			`${JSON.stringify({ seed, candidates: candidates.map((mutant) => mutant.id), results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
});

// ZGW_MUTATION_SLICE=1/1 returns every candidate (a full sweep); each gets its own sentinel test.
const tests = Math.max(SENTINELS, sample.length);
for (let index = 0; index < tests; index++) {
	test(`engine source update-background sentinel ${index + 1}/${tests} kills a seeded mutant of the move to another engine`, async () => {
		const mutant = sample[index];
		if (!mutant) throw new Error("engine_source_update_background_mutation_sample_empty");
		const { before: _before, after: _after, ...result } = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
		expect(result.killedBy).not.toBeNull();
	}, 120_000);
}
