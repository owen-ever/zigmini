import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/event-type-index.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

/** SQL-level mutants of the two bug 445 indexes; the shared operators only see TypeScript, and these lines are SQL. */
const SQL_INDEX: MutationOperator = {
	name: "sql-index",
	pattern: /events\(type, seq\)|'\$\.decisionId'|WHERE type = 'decision\.operation';$/g,
	replace: (m) => ({
		"events(type, seq)": "events(seq, type)", "'$.decisionId'": "'$.request.decisionId'",
		"WHERE type = 'decision.operation';": "WHERE type = 'decision.answer';",
	})[m]!,
};
const SQL_DROP: MutationOperator = { name: "sql-index-drop", pattern: /^\t*CREATE INDEX IF NOT EXISTS (?:events_type|decision_operation_decision) .*$/g, replace: () => "" };

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/event-type-index.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("bug 445 guard tests kill a seeded sample of code mutants of the event type indexes", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 8);
	const budgetMs = 150_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [SQL_INDEX, SQL_DROP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-event-type-index-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 445 event type indexes (src/store.ts events_type, decision_operation_decision)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(candidates.length).toBeGreaterThanOrEqual(4);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 200_000);
