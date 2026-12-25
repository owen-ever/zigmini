import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../engine-source/question-idle-sweep.guards.ts";

// Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run. Each mutant changes one added line of the
// question-idle-sweep source patch (bug 811); the guards replay the mutated patch on the upstream source and run it.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../engine-source/question-idle-sweep.guards.ts"),
	guards: ["BEHAVIOR_GUARDS"],
	copy: ["src/engine/apply-patch.ts", "host/omo-check/source"],
	timeoutMs: 120_000,
};

const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
const candidates = enumerateMutants(MUTATION_REGIONS);
// The patch is two lines, so every mutant of them runs, in an order the seed decides.
const sample = sampleMutants(candidates, seed, candidates.length);
const results: Omit<MutantResult, "before" | "after">[] = [];

beforeAll(async () => {
	const first = sample[0];
	if (!first || MUTATION_REGIONS.some(({ anchor }) => !candidates.some((mutant) => mutant.before.includes(anchor)))) {
		throw new Error("engine_source_question_idle_sweep_mutation_sample_incomplete");
	}
	await runControl(first, SPEC);
	console.log("MUTATION_SEED seed=" + seed + " sample=" + sample.length + " candidates=" + candidates.length);
}, 180_000);

afterAll(() => {
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, "engine-source-question-idle-sweep-seed" + seed + ".json"),
			JSON.stringify({ seed, candidates: candidates.map((mutant) => mutant.id), results, survivors }, null, 2) + "\n");
	}
	console.log("MUTATION_RESULT seed=" + seed + " killed=" + (results.length - survivors.length) + "/" + results.length);
});

sample.forEach((mutant, index) => {
	test("engine source question-idle-sweep sentinel " + (index + 1) + "/" + sample.length + " kills " + mutant.operator, async () => {
		const { before: _before, after: _after, ...result } = await runMutant(mutant, SPEC);
		results.push(result);
		console.log("MUTANT " + JSON.stringify(result));
		expect(result.killedBy).not.toBeNull();
	}, 600_000);
});
