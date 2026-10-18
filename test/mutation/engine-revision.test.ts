import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS, type Modules } from "../unit/engine-revision.guards.ts";

test("engine revision guards kill a fresh seeded sample of naming and comparison mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	if (!Number.isInteger(count) || count < 1 || count > 60) throw new Error("mutation_count_must_be_1_to_60");
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]);
	const sample = sampleMutants(candidates, seed, count);
	const load = async (src: string): Promise<Modules> => ({
		build: await import(join(src, "engine/build-id.ts")), request: await import(join(src, "update/request.ts")),
	});
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_empty");
	const control = await runMutant({ ...first, id: "control", after: first.before }, load, GUARDS);
	expect(control.killedBy).toBeNull();
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const results = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (performance.now() - started > 120_000) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, load, GUARDS);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `engine-revision-seed${seed}.json`), `${JSON.stringify({ seed, count, candidates: candidates.length, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 150_000);
