import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/work-watch-compaction-log.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/work-watch-compaction-log.guards.ts"),
	copy: ["src", "scripts", "assets"],
};
// observe() reads emitCompaction's result only through `described ? <string fields error/provider/model> : {}`: null,
// undefined and a string all yield no fields, so no input can tell these catch-path returns apart.
const EQUIVALENT: Readonly<Record<string, string>> = {
	"src/work-watch.ts#return-change#0#return null;": "a string result has no string error/provider/model fields, same as null",
	"src/work-watch.ts#statement-deletion#0#return null;": "undefined is falsy like null, so the observation gets no described fields either way",
};

test("work compaction log guards kill a bounded seeded sample of actual code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, 8).slice(0, 8);
	const first = sample[0];
	if (!first) throw new Error("work_compaction_log_mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`work_compaction_log_mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `work-watch-compaction-log-mutations-seed${seed}.json`);
	writeFileSync(file, JSON.stringify({ seed, candidates: candidates.length, excluded: EQUIVALENT, ms,
		results, survivors: survivors.map((mutant) => mutant.id) }, null, 2) + "\n");
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	expect(survivors.map((mutant) => mutant.id)).toEqual([]);
}, 120_000);
