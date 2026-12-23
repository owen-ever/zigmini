import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-tool-permissions.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const TOOL_FLIP: MutationOperator = {
	name: "tool-literal-flip",
	pattern: /"allowed"|"allow"|"blocked"|'pending'|'active'|"started"|"pending"/g,
	replace: (m) => ({ "\"allowed\"": "\"denied\"", "\"allow\"": "\"deny\"", "\"blocked\"": "\"open\"", "'pending'": "'granted'", "'active'": "'revoked'", "\"started\"": "\"cancelled\"", "\"pending\"": "\"closed\"" })[m]!,
};

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-tool-permissions.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	// The literal sits in the declared return type of start(); types are erased at runtime, so no input observes it.
	"src/agent/tool-permissions.ts#tool-literal-flip#0#start(invocationId: string, executorGeneration: number, ack?: { readonly durableSessionId: string }): { readonly state: \"started\" } | { readonly state: \"cancelled\"; readonly reason: string } {": "type-only literal in a return type annotation (erased at runtime)",
	// The literal sits in a TypeScript type argument of tx.query<...>; types are erased at runtime, so no input observes it.
	"src/agent/tool-permissions.ts#tool-literal-flip#0#const row = tx.query<{ policy_revision: number; authority_epoch: number; access_state: \"open\" | \"blocked\" }, [string]>(": "type-only literal in a generic type argument (erased at runtime)",
};

test("294 item 4 guard tests kill a seeded sample of code mutants of the tool grant ledger", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 200_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [TOOL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-tool-permissions-ledger-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "294 item 4 tool grant ledger (src/agent/tool-permissions.ts, src/store.ts answerAgentToolDecision, src/decisions.ts answerToolGrant)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 260_000);
