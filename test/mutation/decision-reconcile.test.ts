import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runMutant, sampleMutants, type MutantResult, type MutationOperator } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS, type Modules } from "../unit/decision-reconcile.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

/** SQL-level mutants of the answered native permission query; the shared operators only see the TypeScript around it. */
const SQL_FLIP: MutationOperator = {
	name: "sql-flip",
	pattern: /permission = 1|work_id = \?|'live_response'|submission_mode = 'answer'|submission_id IS NOT NULL|\('submitted','needs_review'\)/g,
	replace: (m) => ({
		"permission = 1": "permission = 0", "work_id = ?": "work_id <> ?", "'live_response'": "'follow_up_command'",
		"submission_mode = 'answer'": "submission_mode = 'resume'", "submission_id IS NOT NULL": "submission_id IS NULL",
		"('submitted','needs_review')": "('submitted')",
	})[m]!,
};

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("bug 113 guard tests kill a seeded sample of code mutants of the decision reconcile on an OMO status change", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 150_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [SQL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const load = async (src: string): Promise<Modules> => ({
		work: await import(join(src, "work.ts")), store: await import(join(src, "store.ts")), decisions: await import(join(src, "decisions.ts")),
	});
	const started = performance.now();
	const control = await runMutant({ ...sample[0]!, id: "control", after: sample[0]!.before }, load, GUARDS);
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, load, GUARDS);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-decision-reconcile-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 113 decision reconcile on OMO status change (src/work.ts onStatus, src/store.ts receipt reconcile)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 200_000);
