import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/reconcile-work.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/reconcile-work.guards.ts") };

const OPERATORS: readonly MutationOperator[] = [RELATIONAL_FLIP, NUMBER_SHIFT,
	{ name: "schedule-removal", pattern: /this\.schedule\((?:work\.id|workId)\);/g, replace: () => "" },
	{ name: "summary-untranslated", pattern: /say\(RECONCILE_CONFIRM_SUMMARIES\[verdict\.reason\]!\)/g, replace: () => "verdict.reason" },
	{ name: "turn-uncounted", pattern: /binding\.turns\+\+;/g, replace: () => ";" },
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/work.ts#number-shift#0#return Math.max(this.bindings.get(workId)?.turnAt ?? 0,":
		"its only reader (pick in src/housekeeping/reconcile/work.ts) takes the later of this and the time of the latest command, which is always set and never as early as 1 ms after 1970.",
	"src/housekeeping/reconcile/work.ts#number-shift#0#const idle = state !== null && !state.isStreaming && at(state.stateReadAt) > Math.max(at(latest.acceptedAt ?? latest.createdAt), e.activeSince ?? 0);":
		"the reader itself: the later of the two is the time of the latest command, also when this is 1 ms after 1970.",
};

test("bug 282 reconcile guard tests kill a seeded sample of classifier and router trigger mutants", async () => {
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-reconcile-work-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 282 reconcile classifier and WorkRouter triggers T2-T4", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
