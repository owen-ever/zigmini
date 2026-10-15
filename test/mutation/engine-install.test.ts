import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS, type Modules } from "../unit/engine-install.guards.ts";

const EQUIVALENT: Record<string, string> = {};

test("engine installer guards kill a fresh seeded sample of code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	if (!Number.isInteger(count) || count < 1 || count > 60) throw new Error("mutation_count_must_be_1_to_60");
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		RELATIONAL_FLIP,
		{ name: "final-executable-check-deletion", pattern: /candidateExecutable\(candidate\);/g, replace: () => "void 0;" },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const load = async (src: string): Promise<Modules> => ({
		...await import(join(src, "engine/install.ts")),
		...await import(join(src, "engine/apply-patch.ts")),
	});
	const started = performance.now();
	const control = await runMutant({ ...sample[0]!, id: "control", after: sample[0]!.before }, load, GUARDS);
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > 120_000) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, load, GUARDS);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-engine-install-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "engine installer", seed, count, candidates: candidates.length, excluded: EQUIVALENT, results, survivors: survivors.map((result) => result.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((result) => result.id)).toEqual([]);
}, 150_000);
