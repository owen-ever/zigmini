import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/bug-fix-schedule.guards.ts";

// Improvement 443 (scheduled bug fixes). Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/bug-fix-schedule.guards.ts") };

const OPERATORS: readonly MutationOperator[] = [RELATIONAL_FLIP, NUMBER_SHIFT,
	{ name: "statement-removed", pattern: /^\t+this\.save\((?:state|closed)\);$/gm, replace: () => "" },
	{ name: "once-key-ignored", pattern: /if \(this\.getSetting\(onceKey\) !== null\) return null;/g, replace: () => "" },
	{ name: "status-filter-widened", pattern: /'completed', 'failed', 'cancelled'/g, replace: () => "'completed', 'failed'" },
	{ name: "slot-floor-to-ceil", pattern: /Math\.floor\(/g, replace: () => "Math.ceil(" },
	{ name: "minus-to-plus", pattern: / - /g, replace: () => " + " },
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/store.ts#number-shift#0#return this.db.query<{ n: number }, []>(\"SELECT COUNT(*) AS n FROM work_items WHERE status NOT IN ('completed', 'failed', 'cancelled')\").get()?.n ?? 0;":
		"Bug 460: COUNT(*) without GROUP BY always returns exactly one row, so get() never returns null and the ?? fallback never runs; no input can observe ?? 1.",
};

test("bug-fix schedule guard tests kill a seeded sample of schedule mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 24);
	const budgetMs = 270_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, OPERATORS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-bug-fix-schedule-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "improvement 443: scheduled bug fixes (src/bug-fix-schedule.ts, usage weeklyReset, store writeOnce)", seed, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
