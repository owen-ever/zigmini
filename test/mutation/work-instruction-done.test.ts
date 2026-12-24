import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/work-instruction-done.guards.ts";

// Bug 767 (work 8e12c85f). Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/work-instruction-done.guards.ts"), copy: ["src", "host/omo-bridge", "assets"] };

const OPERATORS: readonly MutationOperator[] = [RELATIONAL_FLIP, NUMBER_SHIFT,
	{ name: "close-dropped", pattern: /"close", (?=")/g, replace: () => "" },
	{ name: "scope-swap", pattern: /"(?:work|instruction)"/g, replace: (match) => match === '"work"' ? '"instruction"' : '"work"' },
	{ name: "scope-dropped", pattern: /\.\.\.reportScope\(params\), /g, replace: () => "" },
	{ name: "wait-dropped", pattern: /\.\.\.instructionWait\(report\), /g, replace: () => "" },
	{ name: "done-ignored", pattern: /(?:instructionDone\((?:update|report)\)|updates\.some\(instructionDone\)|turnCut\(entries\))/g, replace: () => "false" },
	{ name: "cut-reason-swap", pattern: /"(?:error|aborted)"/g, replace: () => '"stop"' },
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	'src/store.ts#number-shift#0#return this.db.query("SELECT 1 FROM scheduled_run_occurrences WHERE work_id = ? LIMIT 1").get(workId) !== null;':
		"The query asks only whether a row exists; the value the row carries is never read.",
	'src/store.ts#number-shift#1#return this.db.query("SELECT 1 FROM scheduled_run_occurrences WHERE work_id = ? LIMIT 1").get(workId) !== null;':
		"The query asks only whether a row exists, and get reads the first one whether the limit is one or two.",
	"src/work.ts#number-shift#0#const before = this.store.recentEvents(work.ownerConv, 1).at(-1)?.seq ?? 0;":
		"recentEvents returns the newest events, oldest first, so the last one is the newest event whether one or two are read.",
	"src/work.ts#number-shift#2#const before = this.store.recentEvents(work.ownerConv, 1).at(-1)?.seq ?? 0;":
		"A report publishes a card only when it replaces a question that was rechecked, and the recheck is itself a stored event, so no such card can be event 1.",
};

test("work instruction guard tests kill a seeded sample of the mutants of bug 767", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 150);
	const budgetMs = 270_000;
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-work-instruction-done-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 767: a finished instruction leaves the work open and waiting", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
