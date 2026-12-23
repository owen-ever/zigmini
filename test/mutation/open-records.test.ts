import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/open-records.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

/** SQL-level mutants of the bug 702 lookups; the shared operators only see TypeScript, and these lines are SQL. */
const SWAPS: Record<string, string> = {
	"EXCEPT SELECT": "UNION SELECT", "NEW.type = 'main.user.pending'": "NEW.type = 'main.user.dispatched'", "NEW.type = 'main.user.dispatched'": "NEW.type = 'main.user.pending'",
	"conv = NEW.conv AND ": "", " AND message_seq = json_extract(NEW.data, '$.message_seq')": "", "seq < ? ORDER BY seq DESC LIMIT 20": "seq < ? ORDER BY seq LIMIT 20",
	"ORDER BY seq DESC LIMIT ?": "ORDER BY seq LIMIT ?", "AND work_id = ?\")": "AND work_id <> ?\")", "rowid < ?": "rowid <= ?", "ORDER BY rowid DESC": "ORDER BY rowid",
	"(created_at, id) < (?, ?)": "(created_at, id) <= (?, ?)", "ORDER BY created_at DESC, id DESC": "ORDER BY created_at, id", "WHERE work_id = ? ORDER BY seq LIMIT 1": "WHERE work_id = ? ORDER BY seq DESC LIMIT 1",
};
const SQL_LOOKUP: MutationOperator = {
	name: "sql-lookup",
	pattern: new RegExp(Object.keys(SWAPS).sort((a, b) => b.length - a.length).map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g"),
	replace: (m) => SWAPS[m]!,
};

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/open-records.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("bug 702 guard tests kill a seeded sample of code mutants of the lookups of open records", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
	const budgetMs = 200_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [SQL_LOOKUP]).filter((mutant) => !(mutant.id in EQUIVALENT));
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-open-records-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 702 lookups of open records (src/store.ts)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(candidates.length).toBeGreaterThanOrEqual(12);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 260_000);
