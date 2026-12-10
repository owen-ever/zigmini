import { afterAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/accounts-api.guards.ts";

// Web onboarding todo 4: one sentinel per region of src/accounts/api.ts (routing, phone link rule, login and phone flows, listing,
// writes, status cache, body reading, replies). Local only (bun run test:mutation); each run draws a fresh seed
// (ZGW_MUTATION_SEED reproduces one) and runs that region's guards against every sampled mutant.
const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
console.log(`MUTATION_SEED seed=${seed}`);
const record: Record<string, { candidates: number; results: MutantResult[] }> = {};

for (const region of Object.keys(MUTATION_REGIONS)) {
	test(`accounts api ${region} guards kill every seeded mutant of their region`, async () => {
		const candidates = enumerateMutants(MUTATION_REGIONS[region] ?? [], [RELATIONAL_FLIP]);
		const sample = sampleMutants(candidates, seed, 24);
		const spec = { module: join(import.meta.dir, "../unit/accounts-api.guards.ts"), only: `${region}:`, timeoutMs: 30_000 };
		const first = sample[0];
		if (!first) throw new Error(`mutation_sample_empty:${region}`);
		await runControl(first, spec);
		const results: MutantResult[] = [];
		for (const mutant of sample) results.push(await runMutant(mutant, spec));
		record[region] = { candidates: candidates.length, results };
		for (const result of results) console.log(`MUTANT ${region} ${result.verdict} line=${result.line} ${result.operator}: ${result.after.trim() || "<deleted>"}`);
		expect(results.filter((result) => result.killedBy === null).map((result) => result.id)).toEqual([]);
	}, 280_000);
}

afterAll(() => {
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const survivors = Object.values(record).flatMap((entry) => entry.results.filter((result) => result.killedBy === null).map((result) => result.id));
	writeFileSync(join(dir, `web-onboarding-login-task-4-seed${seed}.json`), `${JSON.stringify({ suite: "test/mutation/accounts-api.test.ts", seed, excluded: {}, survivors, regions: record }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} mutants=${Object.values(record).reduce((n, entry) => n + entry.results.length, 0)} survived=${survivors.length}`);
});
