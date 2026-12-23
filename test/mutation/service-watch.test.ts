import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/service-watch.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The guards inject launchctl, so a mutant never reaches the real launchd.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/service-watch.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("service watch guards kill a seeded sample of code mutants of the recovery and of the refusals", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = Math.max(60_000, count * 3_000);
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	// ZGW_MUTATION_SLICE=k/n runs the k-th of n fixed slices of all candidates instead of a seeded sample, so separate
	// processes (each mutant's module copy stays in memory) can cover every candidate.
	const slice = /^(\d+)\/(\d+)$/.exec(process.env.ZGW_MUTATION_SLICE ?? "");
	const sample = slice
		? candidates.filter((_, index) => index % Number(slice[2]) === Number(slice[1]) - 1)
		: sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} slice=${slice?.[0] ?? "none"} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-service-watch-${slice ? `slice${slice[1]}of${slice[2]}` : `seed${seed}`}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "service watch and foreign registration refusals (src/cli/service-watch.ts, src/cli/launchd.ts, src/update/cli.ts, src/update/handoff-system.ts)", seed, slice: slice?.[0] ?? null, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 900_000);
