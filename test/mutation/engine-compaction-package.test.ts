import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_OPERATORS, MUTATION_REGIONS } from "../unit/engine-compaction-package.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-compaction-package.guards.ts"),
	copy: ["src", "host/omo-check/patches", "test/fixtures/engine-compaction-package.hashes.json",
		"test/fixtures/engine/compaction-preservation", "test/fixtures/engine/compaction-intent",
		"test/fixtures/engine/turn-stats"],
	timeoutMs: 10000,
};

test("package guards kill bounded fresh installer code mutants", async () => {
	// Given a fresh seed and the existing isolated code-mutant runner.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("mutation_seed_must_be_uint32");
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 8);
	if (!Number.isInteger(count) || count < 1 || count > 8) throw new Error("mutation_count_must_be_1_to_8");
	const candidates = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS);
	const sample = sampleMutants(candidates, seed, count);
	const first = sample[0];
	if (!first || sample.length > 8) throw new Error("mutation_sample_invalid");
	const started = performance.now();
	const control = await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	// When sampled executable installer lines change, run the real package guards.
	const results = [];
	for (const mutant of sample) {
		if (overBudget(started, 110000)) throw new Error("mutation_budget_exceeded");
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	// Then every sampled mutant must fail an assertion, not survive or time out.
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `task-6-mutation-seed${seed}.json`), `${JSON.stringify({
			seed, count, guardCount: GUARDS.length, guardRatio: GUARDS.length / (GUARDS.length + 1),
			candidates: candidates.length, control, results, survivors, equivalentExclusions: [],
		}, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
	expect(results.filter((result) => result.verdict === "timeout")).toEqual([]);
}, 120000);
