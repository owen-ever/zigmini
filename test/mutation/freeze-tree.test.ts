import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, runControl, runMutant, sampleMutants, type MutantResult, type MutationOperator } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/freeze-tree.guards.ts";

// Bug 344: the parent-before-child freeze of the bug 118 restart contract test. Local only (bun run test:mutation, before a
// dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const ROOT = join(import.meta.dir, "../..");
const CALL_DELETION: MutationOperator = {
	name: "call-deletion", pattern: /^\t+(?:stop\(root\)|deps\.signal\(pid, "SIGSTOP"\)|stopped\.push\(pid\));$/g, replace: () => "",
};
/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("bug 344 freeze guards kill a seeded sample of mutants of freezeTree", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0]!;
	const candidates = enumerateMutants(MUTATION_REGIONS, [NUMBER_SHIFT, CALL_DELETION]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 10));
	const spec = { module: join(import.meta.dir, "../unit/freeze-tree.guards.ts"), copy: ["test/fixtures/freeze-tree.ts"] };
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new TypeError("freeze_tree_mutation_sample_empty");
	await runControl(first, spec);
	const started = performance.now();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-freeze-tree-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 344 freezeTree (test/fixtures/freeze-tree.ts)", seed, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors).toEqual([]);
}, 240_000);
