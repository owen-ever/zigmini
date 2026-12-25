import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_OPERATORS, MUTATION_REGIONS } from "../engine-source/required-question-safe-point.guards.ts";

// Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run. Each mutant changes one added line of the
// required-question-safe-point source patch (bug 511); the guards replay the mutated patch on the upstream source and run it.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../engine-source/required-question-safe-point.guards.ts"),
	guards: ["BEHAVIOR_GUARDS"],
	copy: ["src/engine/apply-patch.ts", "host/omo-check/source"],
	timeoutMs: 120_000,
};

const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
const candidates = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS);
// One seeded mutant per patched region: every region gets its own sentinel test.
const sample = MUTATION_REGIONS.map((region, index) => sampleMutants(
	candidates.filter((mutant) => mutant.file === region.file && mutant.before.includes(region.anchor)), seed + index, 1)[0]);
const results: Omit<MutantResult, "before" | "after">[] = [];

beforeAll(async () => {
	const first = sample[0];
	if (!first || sample.some((mutant) => mutant === undefined)) throw new Error("engine_source_required_question_safe_point_mutation_sample_incomplete");
	await runControl(first, SPEC);
	console.log("MUTATION_SEED seed=" + seed + " sample=" + sample.length + " candidates=" + candidates.length);
}, 180_000);

afterAll(() => {
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, "engine-source-required-question-safe-point-seed" + seed + ".json"),
			JSON.stringify({ seed, candidates: candidates.map((mutant) => mutant.id), results, survivors }, null, 2) + "\n");
	}
	console.log("MUTATION_RESULT seed=" + seed + " killed=" + (results.length - survivors.length) + "/" + results.length);
});

MUTATION_REGIONS.forEach((region, index) => {
	const at = region.anchor.slice(1).trim().slice(0, 48);
	test("engine source required-question-safe-point sentinel " + (index + 1) + "/" + MUTATION_REGIONS.length + " kills a seeded mutant of " + at, async () => {
		const mutant = sample[index];
		if (!mutant) throw new Error("engine_source_required_question_safe_point_mutation_region_empty:" + region.anchor);
		const { before: _before, after: _after, ...result } = await runMutant(mutant, SPEC);
		results.push(result);
		console.log("MUTANT " + JSON.stringify(result));
		expect(result.killedBy).not.toBeNull();
	}, 600_000);
});
