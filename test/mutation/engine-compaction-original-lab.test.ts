import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MANIFEST } from "../fixtures/engine/compaction-original/lab.ts";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult, type MutationRegion, overBudget } from "../fixtures/mutation.ts";
import { LAB, ROOTS_REGIONS, WRITE_REGIONS } from "../unit/engine-compaction-original-lab.guards.ts";

// Bug 418: the lab engine guards. Local only (bun run test:mutation, before a dev merge); ZGW_MUTATION_SEED replays a run.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-compaction-original-lab.guards.ts"),
	copy: [LAB, "src/engine/compat.json", MANIFEST],
	timeoutMs: 20_000,
};

async function run(slug: string, regions: readonly MutationRegion[]): Promise<void> {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Math.min(64, Math.max(1, Number(process.env.ZGW_MUTATION_COUNT ?? 24)));
	const candidates = enumerateMutants(regions);
	const sample = sampleMutants(candidates, seed, count);
	const first = sample[0];
	if (!first) throw new Error(`${slug}_mutation_candidates_missing`);
	console.log(`MUTATION_SEED ${slug} seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`mutation_budget_exceeded seed=${seed} completed=${results.length}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT ${slug} seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${slug}-seed${seed}.json`), `${JSON.stringify({
		target: `${LAB} (${regions.map((region) => region.anchor).join(", ")})`, seed, count, candidates: candidates.length, excluded: {}, ms, results, survivors,
	}, null, 2)}\n`);
	expect(survivors).toEqual([]);
}

test("bug 418 lab engine roots guards kill seeded mutants", () => run("engine-compaction-original-lab-roots", ROOTS_REGIONS), 150_000);
test("bug 418 lab write target guards kill seeded mutants", () => run("engine-compaction-original-lab-write", WRITE_REGIONS), 150_000);
