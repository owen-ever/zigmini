import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type HarnessEdit, harnessMutants, runHarnessMutant } from "../fixtures/harness-mutation.ts";
import { sampleMutants, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { omoUnderTest } from "../contract/harness.ts";
import { tildeHome } from "../../src/security/terms.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Mutates the bug 63 MCP switch in the contract harness and runs the guard contract test on it (test/fixtures/harness-mutation.ts).

const ROOT = join(import.meta.dir, "../..");
const HARNESS = "test/contract/harness.ts";
const GUARD = "test/contract/mcp-isolation.contract.test.ts";
const ANCHOR = 'disabledBuiltinExtensions: ["mcp"],';
const EDITS: readonly HarnessEdit[] = [
	{ file: HARNESS, anchor: ANCHOR, name: "statement-deletion", from: ANCHOR, to: "" },
	{ file: HARNESS, anchor: ANCHOR, name: "array-empty", from: '["mcp"]', to: "[]" },
	{ file: HARNESS, anchor: ANCHOR, name: "literal-swap", from: '"mcp"', to: '"mcp-servers"' },
	{ file: HARNESS, anchor: ANCHOR, name: "key-rename", from: "disabledBuiltinExtensions", to: "disabledExtensions" },
];

test("bug 63 guard kills a seeded sample of mutants of the contract harness MCP switch", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? EDITS.length);
	const budgetMs = 120_000;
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
	const file = join(evidence, `${new Date().toISOString().replaceAll(":", "")}-harness-mcp-isolation-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 63 contract harness MCP switch", omo: tildeHome(omoUnderTest()), seed, count, candidates: candidates.length,
		excluded: {}, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 180_000);
