import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/heavy-capacity.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/heavy-capacity.guards.ts") };

const EQUIVALENT: Readonly<Record<string, string>> = {
	"src/heavy-capacity.ts#relational-flip#0#const known = typeof most === \"number\" && Number.isInteger(most) && most >= total && most <= MAX_TOTAL;":
		"`>=` and `>` differ only at most === total, where the ceiling is `known ? most : total`, the same number either way. known is used for nothing else.",
};
/** Shifts decimals and numbers with separators too, which the shared NUMBER_SHIFT skips. */
const THRESHOLD_SHIFT: MutationOperator = {
	name: "number-shift", pattern: /(?<![\w.])\d+(?:_\d+)*(?:\.\d+)?(?![\w.])/g, replace: (value) => String(Number(value.replaceAll("_", "")) + 1),
};

test("improvement 514 capacity guards kill a seeded sample of code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, THRESHOLD_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 32));
	const budgetMs = 120_000;
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-heavy-capacity-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors).toEqual([]);
}, 150_000);
