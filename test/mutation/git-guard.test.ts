import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/git-guard.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/git-guard.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/security/git-guard.ts#boolean-flip#0#finally { rmSync(claimed, { force: true }); }":
		"consumeApproval: the path was created by the rename two lines before, so rmSync never meets a missing path and force does not change the result",
	"src/security/git-guard.ts#boolean-flip#0#rmSync(target, { force: true });":
		"GuardState.claim (denials, passes, cards): the path was created by the rename on the line before, so rmSync never meets a missing path and force does not change the result",
	"src/security/git-guard.ts#statement-deletion#0#return false;":
		"commitNoVerify's last line: without it the function returns undefined, and its only caller uses the result as a condition",
	"src/security/git-guard.ts#boolean-flip#0#const call = gitCall(segment, null, false);":
		"readsOnly (bug 397): the third argument only sets call.envReset, and readsOnly never reads envReset",
	"src/security/git-guard.ts#statement-deletion#0#if (passes.length === 0) return [];":
		"claimClearedCards (bug 419): with no pass the next claim's filter (passes.some) accepts no card, so it renames nothing and returns [] too; found by the full sweep of bug 499",
	// Work 63902443 (bug 607 sweep).
	"src/security/git-guard.ts#statement-deletion#0#return null;#copy3":
		"scanError's last line (git-guard.ts:65): without it the function returns undefined, and its only caller (classifyScan, git-guard.ts:92) reads it through ??, which treats undefined as null",
};

test("the git guard guard tests kill a seeded sample of code mutants of the git security guard", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 10);
	const budgetMs = 90_000;
	const candidates = enumerateMutants(MUTATION_REGIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-git-guard-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "git security guard (bypass rules, commit plans, scan outcome, session env, push input, state with session-bound denials and approvals, card, scan scopes)", seed, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 120_000);
