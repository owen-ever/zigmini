import { afterAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/accounts-attention.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/accounts-attention.guards.ts"), copy: ["src", "scripts", "assets"] };
const EQUIVALENT: Readonly<Record<string, string>> = {};
const PER_REGION = 12;
const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
const results: MutantResult[] = [];
let candidates = 0;
let controlled = false;
const started = performance.now();

afterAll(() => {
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `web-onboarding-login-task-8-seed${seed}.json`), JSON.stringify({ seed, candidates, excluded: EQUIVALENT,
		ms: Math.round(performance.now() - started), results, survivors }, null, 2) + "\n");
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} survivors=${survivors.length}`);
});

for (const region of MUTATION_REGIONS) {
	test(`accounts attention guards kill a seeded sample of mutants in: ${region.anchor}`, async () => {
		const found = enumerateMutants([region]).filter((mutant) => !(mutant.id in EQUIVALENT));
		candidates += found.length;
		const sample = sampleMutants(found, seed, PER_REGION);
		const first = sample[0];
		if (!first) throw new Error(`accounts_attention_mutation_candidates_missing:${region.anchor}`);
		console.log(`MUTATION_SEED seed=${seed} region=${JSON.stringify(region.anchor)} sample=${sample.length} candidates=${found.length} excluded=${Object.keys(EQUIVALENT).length}`);
		if (!controlled) {
			await runControl(first, SPEC);
			controlled = true;
		}
		const own: MutantResult[] = [];
		const regionStarted = performance.now();
		for (const mutant of sample) {
			if (overBudget(regionStarted, 150_000)) throw new Error(`accounts_attention_mutation_budget_exceeded seed=${seed}`);
			const result = await runMutant(mutant, SPEC);
			own.push(result);
			console.log(`MUTANT ${JSON.stringify(result)}`);
		}
		results.push(...own);
		expect(own.filter((result) => result.killedBy === null).map((result) => result.id)).toEqual([]);
	}, 180_000);
}
