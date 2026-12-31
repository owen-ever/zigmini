import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget,
} from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/heavy-capacity-publisher.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/heavy-capacity-publisher.guards.ts") };

/** Bug 989: the old question, whether one more slot starts a waiter. */
const ONE_MORE_SLOT: MutationOperator = {
	name: "one-more-slot", pattern: /ceiling\(sample\)|(?<=canStart\(snapshot, wait, )most\b/g, replace: (m) => m === "most" ? "total + 1" : "from.total + 1",
};

const EQUIVALENT: Readonly<Record<string, string>> = {
	"src/heavy-capacity-publisher.ts#number-shift#0#private generation = 0;":
		"generation is only compared with values taken from itself after ++ (tick keeps a copy, publish and finally compare it with the field), never read from outside or logged, so its start value cannot be observed.",
};

test("improvement 514 capacity publisher guards kill a seeded sample of code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT, ONE_MORE_SLOT]).filter((mutant) => !(mutant.id in EQUIVALENT));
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-heavy-capacity-publisher-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors).toEqual([]);
}, 150_000);
