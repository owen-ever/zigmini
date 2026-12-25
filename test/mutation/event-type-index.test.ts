import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/event-type-index.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

/** SQL-level mutants of the indexes and of the names that pin them; the shared operators only see TypeScript, and these lines are SQL. */
const SWAPS: Record<string, string> = {
	"events(type, seq)": "events(seq, type)", "events(conv, type, seq)": "events(conv, seq, type)", "'$.decisionId'": "'$.request.decisionId'",
	"WHERE type = 'decision.operation';": "WHERE type = 'decision.answer';", "WHERE type IN ('decision.operation','decision.rebound');": "WHERE type IN ('decision.rebound');", " INDEXED BY work_items_open": "", " INDEXED BY work_updates_waiting": "",
	" WHERE status NOT IN ('completed','failed','cancelled');": ";", "WHERE delivery IN ('pending','sending','unknown')": "WHERE delivery IN ('pending')",
	"decisions(work_id, status, updated_at)": "decisions(updated_at, work_id)",
};
const SQL_INDEX: MutationOperator = {
	name: "sql-index",
	pattern: new RegExp(Object.keys(SWAPS).map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g"),
	replace: (m) => SWAPS[m]!,
};
const SQL_DROP: MutationOperator = { name: "sql-index-drop", pattern: /^\t*CREATE INDEX IF NOT EXISTS .*$/g, replace: () => "" };

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/event-type-index.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("bugs 445 and 702 guard tests kill a seeded sample of code mutants of the lookup indexes", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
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
	writeFileSync(file, `${JSON.stringify({ target: "bugs 445 and 702 lookup indexes (src/store.ts)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(candidates.length).toBeGreaterThanOrEqual(25);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 200_000);
