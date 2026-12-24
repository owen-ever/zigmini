import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type HarnessEdit, harnessMutants, runHarnessMutant } from "../fixtures/harness-mutation.ts";
import { sampleMutants, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { omoUnderTest } from "../contract/harness.ts";
import { tildeHome } from "../../src/security/terms.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Mutates how the contract harness ends its engine (improvement 517) and runs the harness cleanup contract test on it
// (test/fixtures/harness-mutation.ts). Not mutated: the bridgeEnded check, which closes a race that no test can bring about.

const ROOT = join(import.meta.dir, "../..");
const HARNESS = "test/contract/harness.ts";
const GUARD = "test/contract/harness-cleanup.contract.test.ts";
const EDITS: readonly HarnessEdit[] = [
	{ file: HARNESS, anchor: "const how = options.q03", name: "condition-negation", from: "options.engineEndsItself ?", to: "!options.engineEndsItself ?" },
	{ file: HARNESS, anchor: "const how = options.q03", name: "signal-swap", from: '["--kill"]', to: '["--stop"]' },
	{ file: HARNESS, anchor: ".catch((error: unknown) => { errors.push(error); }));", name: "error-dropped", from: "errors.push(error);", to: "" },
	{ file: HARNESS, anchor: "await Promise.all(drained);", name: "statement-deletion", from: "await Promise.all(drained);", to: "" },
	{ file: HARNESS, anchor: "contract harness folder left behind", name: "statement-deletion", from: "errors.push(", to: "void (" },
	{ file: HARNESS, anchor: "contract harness folder left behind", name: "equality-flip", from: "===", to: "!==" },
];

test("improvement 517 guards kill a seeded sample of mutants of how the contract harness ends its engine", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 4);
	const budgetMs = 240_000;
	const candidates = harnessMutants(EDITS);
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0 omo=${omoUnderTest()}`);
	const started = performance.now();
	const control = await runHarnessMutant({ ...sample[0]!, id: "control", after: sample[0]!.before }, GUARD);
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runHarnessMutant(mutant, GUARD);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const evidence = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(evidence, { recursive: true });
	const file = join(evidence, `${new Date().toISOString().replaceAll(":", "")}-harness-stop-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "improvement 517: how the contract harness ends its engine (test/contract/harness.ts)", omo: tildeHome(omoUnderTest()), seed, count, candidates: candidates.length,
		excluded: {}, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 290_000);
