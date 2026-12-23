import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-authority-guard.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const GUARD_FLIP: MutationOperator = {
	name: "authority-guard-flip",
	pattern: /=== "agent"|=== "interactive"|=== "managed"|retired === false|return null|return AUTHORITY_MISSING|reason = GUARD_FAILED|block: true|&& Boolean\(context\.zgw_agent\)|return undefined;/g,
	replace: (m) => ({
		"=== \"agent\"": "!== \"agent\"", "=== \"interactive\"": "!== \"interactive\"", "=== \"managed\"": "!== \"managed\"",
		"retired === false": "retired !== true", "return null": "return AUTHORITY_MISSING", "return AUTHORITY_MISSING": "return null",
		"reason = GUARD_FAILED": "reason = null", "block: true": "block: false", "&& Boolean(context.zgw_agent)": "",
		"return undefined;": "return { block: true, reason: \"mutant\" };",
	})[m]!,
};

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-authority-guard.guards.ts"), copy: ["src", "host/omo-bridge"] };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("agent authority guard tests kill a seeded sample of code mutants of the session scope, registry check and hook", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 120_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [GUARD_FLIP, RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_authority_guard_mutation_sample_empty");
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-authority-guard-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "improvement 474 agent authority guard (host/omo-bridge/agent-authority-guard.ts)", seed, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "\u0000", "~")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 200_000);
