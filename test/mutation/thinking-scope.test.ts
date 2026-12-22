import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationRegion, NUMBER_SHIFT, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { FALLBACK_REGIONS, HELPER_REGIONS, ROTATION_REGIONS, WORK_REGIONS } from "../unit/thinking-scope.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/thinking-scope.guards.ts"), timeoutMs: 20_000 };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/thinking-scope.ts#statement-deletion#0#if (!path) return null;":
		"readFileSync on a null or empty path throws, and the catch right below returns null, so the result is null either way.",
};

async function run(label: string, regions: readonly MutationRegion[], file: string): Promise<void> {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
	const budgetMs = 170_000;
	const candidates = enumerateMutants(regions, [NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED ${label} seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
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
	console.log(`MUTATION_RESULT ${label} seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const evidence = join(dir, `${new Date().toISOString().replaceAll(":", "")}-${file}-seed${seed}.json`);
	writeFileSync(evidence, `${JSON.stringify({ target: label, seed, count, candidates: candidates.length, excluded: EQUIVALENT, ms, results,
		survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${evidence}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}

test("bug 369 guards kill seeded mutants of the work start level (main's live level, its session file, refusal)", async () => {
	await run("bug 369 work start level (src/work.ts, src/thinking-scope.ts)", WORK_REGIONS, "thinking-scope-work");
}, 210_000);

test("bug 369 guards kill seeded mutants of the rotation level carry (read before close, stored, passed on creation)", async () => {
	await run("bug 369 rotation level carry (src/hub.ts, src/thinking-scope.ts)", ROTATION_REGIONS, "thinking-scope-rotation");
}, 210_000);

test("bug 369 guards kill seeded mutants of the level readers (engine state, session file)", async () => {
	await run("bug 369 level readers (src/thinking-scope.ts)", HELPER_REGIONS, "thinking-scope-helpers");
}, 210_000);

test("bug 432 guards kill seeded mutants of the fallback rung level read (rotation and work start)", async () => {
	await run("bug 432 fallback rung level (src/thinking-scope.ts, src/hub.ts, src/work.ts)", FALLBACK_REGIONS, "thinking-scope-fallback");
}, 210_000);
