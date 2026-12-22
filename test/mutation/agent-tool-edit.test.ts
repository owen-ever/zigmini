import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-tool-edit.guards.ts";

// Local only (bun run test:mutation agent-tool-edit, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const EDIT_FLIP: MutationOperator = {
	name: "edit-literal-flip",
	pattern: /"widen"|"narrow"|"same"|"allowed"|'pending'/g,
	replace: (m) => ({ "\"widen\"": "\"narrow\"", "\"narrow\"": "\"same\"", "\"same\"": "\"widen\"", "\"allowed\"": "\"denied\"", "'pending'": "'allowed'" })[m]!,
};

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-tool-edit.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("294 grant scope edit guard tests kill a seeded sample of code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 200_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [EDIT_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_tool_edit_mutation_sample_empty");
	const started = performance.now();
	await runControl(first, SPEC);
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-tool-edit-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "294 grant scope edit (src/agent/tool-permissions.ts editGrant/applyGrantScope/answerEdit/supersedeEdits, src/store.ts editAgentToolGrant)",
		seed, count, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 260_000);
