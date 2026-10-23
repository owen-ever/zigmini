import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_OPERATORS, MUTATION_REGIONS, PATCH } from "../unit/engine-turn-stats.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-turn-stats.guards.ts"),
	copy: ["src/engine/apply-patch.ts", "host/omo-check/patches/omo-5.1.35-turn-stats.patch", "test/fixtures/engine/turn-stats"],
	timeoutMs: 2000,
};

test("turn stats guards kill a bounded fresh sample of real executable source mutations", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	if (!Number.isInteger(seed) || !Number.isInteger(count) || count < 1 || count > 20) throw new Error("invalid_turn_stats_mutation_bounds");
	const candidates = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS);
	const sourcePatchSha256 = createHash("sha256").update(readFileSync(join(import.meta.dir, "../..", PATCH))).digest("hex");
	const sample = sampleMutants(candidates, seed, count);
	const first = sample[0];
	if (!first) throw new Error("turn_stats_mutation_candidates_empty");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const results = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (performance.now() - started > 60_000) throw new Error("turn_stats_mutation_budget_exceeded");
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../fixtures/engine/turn-stats/evidence");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `engine-turn-stats-seed${seed}.json`), `${JSON.stringify({ seed, count, sourcePatchSha256, candidates: candidates.length, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 90_000);
