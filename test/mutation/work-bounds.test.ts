import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/work-bounds.guards.ts";

// Usage-leak fix (work 90f218a9). Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/work-bounds.guards.ts") };

const OPERATORS: readonly MutationOperator[] = [RELATIONAL_FLIP, NUMBER_SHIFT,
	{ name: "page-unbounded", pattern: /\.slice\([^()]*\)/g, replace: () => "" },
	{ name: "decision-filter-removed", pattern: /openDecisions\(this\.store\.allDecisions/g, replace: () => "(this.store.allDecisions" },
	{ name: "observation-kept", pattern: /u\.kind !== "observation"/g, replace: () => "true" },
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	// With no cursor, findIndex looks for a work whose id is undefined or null. Work ids are always strings, so it
	// returns -1 and from is 0 either way.
	'src/work.ts#logical-flip#0#const from = p.cursor === undefined || p.cursor === null ? 0 : newest.findIndex((w) => w.id === p.cursor) + 1;':
		"no work id is undefined or null, so findIndex(...) + 1 is 0, the same as the guarded branch",
	// With no open decision, since is undefined and every createdAt >= undefined comparison is false, so the final
	// filter also returns [].
	"src/work.ts#statement-deletion#0#if (since === undefined) return [];":
		"without an open decision the final filter keeps nothing: no status is open and createdAt >= undefined is false",
};

test("usage-leak guard tests kill a seeded sample of work list and get bound mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 240_000;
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-work-bounds-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "usage-leak fix: zgw_work_list and zgw_work_get bounds", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
