import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, overBudget, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/open-card-waits.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Bugs 846 and 847: most of the changed code is SQL, so the operators change its conditions.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/open-card-waits.guards.ts") };

const SQL: Record<string, string> = {
	"permission = 0": "permission = 1", "required = 1": "required = 0", "submission_id IS NULL": "submission_id IS NOT NULL",
	"submission_id IS NOT NULL": "submission_id IS NULL", "binding_state = 'expired'": "binding_state = 'closed'", "binding_state = 'live'": "binding_state = 'unknown'",
	"status = 'submitted'": "status = 'closed'", "status = 'waiting_input'": "status <> 'waiting_input'", "NOT EXISTS": "EXISTS", "AND NOT $": "AND $", " OR ": " AND ",
};
const OPERATORS: readonly MutationOperator[] = [
	{ name: "sql-condition", pattern: /permission = 0|required = 1|submission_id IS (?:NOT )?NULL|binding_state = '(?:expired|live)'|status = '(?:submitted|waiting_input)'|NOT EXISTS|AND NOT \$| OR /g,
		replace: (match) => SQL[match]! },
	{ name: "sql-and-to-or", pattern: / AND (?!NOT EXISTS)/g, replace: () => " OR " },
	{ name: "sql-pending-only", pattern: /\('pending','needs_review'\)/g, replace: () => "('pending')" },
	{ name: "sql-review-only", pattern: /\('pending','needs_review'\)/g, replace: () => "('needs_review')" },
	{ name: "expired-to-closed", pattern: /"expired"/g, replace: () => '"closed"' },
	{ name: "call-deletion", pattern: /^\t+if \(binding\.state === "expired"\) .*$/g, replace: () => "" },
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("bugs 846 and 847 guards kill a fresh seeded sample of the open card conditions' mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, OPERATORS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 16));
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 200_000)) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-open-card-waits-seed${seed}.json`);
	await Bun.write(file, `${JSON.stringify({ target: "bugs 846 and 847 open card conditions (src/store.ts)", seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((m) => m.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((mutant) => mutant.id)).toEqual([]);
}, 240_000);
