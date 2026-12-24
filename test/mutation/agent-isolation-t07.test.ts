import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationRegion, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-isolation-t07.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The guards run the gateway's restricted executor (host/omo-bridge/agent-execution.ts). The engine's t07 patch is mutated by its own
// guards (test/engine-source).

const MODULE = join(import.meta.dir, "../unit/agent-isolation-t07.guards.ts");
const SUITES: readonly { readonly name: string; readonly regions: readonly MutationRegion[]; readonly spec: GuardSpec; readonly count: number }[] = [
	{ name: "gateway", regions: MUTATION_REGIONS, spec: { module: MODULE, guards: ["GUARDS"], copy: ["src", "host/omo-bridge"], timeoutMs: 30_000 }, count: 14 },
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("agent isolation todo 7 guards kill a seeded sample of code mutants of the restricted executor", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const budgetMs = 270_000;
	const started = performance.now();
	const results: (MutantResult & { suite: string })[] = [];
	const counts: Record<string, { candidates: number; sample: number }> = {};
	for (const suite of SUITES) {
		const candidates = enumerateMutants(suite.regions, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
		const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? suite.count));
		counts[suite.name] = { candidates: candidates.length, sample: sample.length };
		console.log(`MUTATION_SEED seed=${seed} suite=${suite.name} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
		const first = sample[0];
		if (!first) throw new Error(`agent_isolation_t07_mutation_sample_empty:${suite.name}`);
		await runControl(first, suite.spec);
		for (const mutant of sample) {
			if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
			const result = { ...await runMutant(mutant, suite.spec), suite: suite.name };
			results.push(result);
			console.log(`MUTANT ${JSON.stringify({ suite: suite.name, file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
		}
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t07-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent isolation todo 7: host/omo-bridge/agent-execution.ts restricted executor (GUARDS)",
		seed, counts, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
