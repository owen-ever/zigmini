import { afterAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/accounts-service.guards.ts";

// Web onboarding todo 2: one sentinel per region of src/accounts/service.ts (login state machine, session lifetime, attention
// rule, key and account writes). Each run draws a fresh seed (ZGW_MUTATION_SEED reproduces one) and runs that region's guards
// against every sampled mutant.
const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
console.log(`MUTATION_SEED seed=${seed}`);
const record: Record<string, { candidates: number; results: MutantResult[] }> = {};

for (const region of Object.keys(MUTATION_REGIONS)) {
	test(`accounts service ${region} guards kill every seeded mutant of their region`, async () => {
		const candidates = enumerateMutants(MUTATION_REGIONS[region] ?? [], [RELATIONAL_FLIP]);
		const sample = sampleMutants(candidates, seed, 32);
		const spec = { module: join(import.meta.dir, "../unit/accounts-service.guards.ts"), only: `${region}:`, timeoutMs: 30_000 };
		const first = sample[0];
		if (!first) throw new Error(`mutation_sample_empty:${region}`);
		await runControl(first, spec);
		const results: MutantResult[] = [];
		for (const mutant of sample) results.push(await runMutant(mutant, spec));
		record[region] = { candidates: candidates.length, results };
		for (const result of results) console.log(`MUTANT ${region} ${result.verdict} line=${result.line} ${result.operator}: ${result.after.trim() || "<deleted>"}`);
		expect(results.filter((result) => result.killedBy === null).map((result) => result.id)).toEqual([]);
	}, 240_000);
}

afterAll(() => {
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const survivors = Object.values(record).flatMap((entry) => entry.results.filter((result) => result.killedBy === null).map((result) => result.id));
	writeFileSync(join(dir, `web-onboarding-login-task-2-seed${seed}.json`), `${JSON.stringify({ suite: "test/mutation/accounts-service.test.ts", seed, excluded: {}, survivors, regions: record }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} mutants=${Object.values(record).reduce((n, entry) => n + entry.results.length, 0)} survived=${survivors.length}`);
});
