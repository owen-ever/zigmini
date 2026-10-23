import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/setup-wizard.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/setup-wizard.guards.ts") };

test("setup wizard watches kill fresh seeded language, login, QR and readiness mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 24);
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]);
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const control = sample[0];
	if (control === undefined) throw new Error("no_setup_wizard_mutants");
	await runControl(control, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-setup-wizard-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "setup wizard 169, 171, 172 and diagnostics 168", seed, count: sample.length, candidates: candidates.length, results, survivors: survivors.map((result) => result.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors.map((result) => result.id)).toEqual([]);
}, 300_000);
