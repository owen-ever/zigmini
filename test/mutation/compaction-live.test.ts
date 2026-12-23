import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, overBudget } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_OPERATORS, MUTATION_REGIONS } from "../unit/compaction-live.guards.ts";

test("live admission guards kill bounded fresh executable mutants", async () => {
	// Given the existing process-isolated mutator and a fresh reproducible seed.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 8);
	if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff || !Number.isInteger(count) || count < 1 || count > 8) throw new Error("invalid_mutation_budget");
	const spec: GuardSpec = { module: join(import.meta.dir, "../unit/compaction-live.guards.ts"),
		copy: ["test/fixtures/compaction-live.ts"], timeoutMs: 10000 };
	const candidates = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS);
	const sample = sampleMutants(candidates, seed, count);
	const first = sample[0];
	if (!first) throw new Error("empty_mutation_sample");
	const control = await runControl(first, spec);
	const started = performance.now();
	const results = [];
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	// When real admission code is mutated, then every mutant must fail a guard, not time out.
	for (const mutant of sample) {
		if (overBudget(started, 110000)) throw new Error("mutation_budget_exceeded");
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `task-7-live-mutation-seed${seed}.json`), `${JSON.stringify({
			seed, count, guardCount: GUARDS.length, control, results, survivors, equivalentExclusions: [],
		}, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
	expect(results.filter((result) => result.verdict === "timeout")).toEqual([]);
}, 120000);
