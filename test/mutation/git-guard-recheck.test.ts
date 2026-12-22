import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/git-guard-recheck.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/git-guard-recheck.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	// Bug 601: found by an exhaustive run of the 2.4.0-beta guard fix.
	"src/store.ts#boolean-flip#0#return { decision: this.getDecision(id)!, operation, fresh: true };":
		"Only DecisionService.answer reads this claim's fresh. The guard-card settle path sets no live route, no main input and no work command, so after it fresh only decides whether answer() calls refresh() once more right after the refresh in its own finally block; nothing changes between the two, so the second finds nothing to do.",
	"src/decisions.ts#equality-flip#0#!(decision.status === \"needs_review\" && decision.reason === context)) {":
		"Only pending and needs_review cards reach this line (submitted is excluded before it, the rest are resolved). A pending card's reason is always null and context is not, so the flipped test still calls review() for it; for a needs_review card it now also calls review() with the same reason, and review() returns at once for that.",
	"src/decisions.ts#literal-swap#0#!(decision.status === \"needs_review\" && decision.reason === context)) {":
		"Only pending and needs_review cards reach this line. A pending card's reason is always null and context is not, so the swapped test is always true: review() runs for every card here, and for a needs_review card with the same reason review() returns at once.",
};

test("git guard recheck guards (bug 591) kill a seeded sample of code mutants of the guard card rules", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 240_000;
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-git-guard-recheck-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "git guard card recheck and context rules (bug 591)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
