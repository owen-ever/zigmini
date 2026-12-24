import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationRegion, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-isolation-t08.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// GUARDS drive the gateway's own protected targets (credential pages) and the MCP grant shape enginePolicy pushes, against a mutated
// copy of src/. The engine's t08 patch is mutated by its own guards (test/engine-source). A surviving mutant fails the run.

const MODULE = join(import.meta.dir, "../unit/agent-isolation-t08.guards.ts");
const SUITES: readonly { readonly name: string; readonly regions: readonly MutationRegion[]; readonly spec: GuardSpec; readonly count: number; readonly budgetMs: number }[] = [
	{ name: "gateway", regions: MUTATION_REGIONS, spec: { module: MODULE, guards: ["GUARDS"], copy: ["src", "host/omo-bridge"], timeoutMs: 60_000 }, count: 10, budgetMs: 240_000 },
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

for (const suite of SUITES) {
	test(`agent isolation todo 8 ${suite.name} guards kill a seeded sample of code mutants of the web and MCP send fence`, async () => {
		const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
		const started = performance.now();
		const candidates = enumerateMutants(suite.regions).filter((mutant) => !(mutant.id in EQUIVALENT));
		const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? suite.count));
		console.log(`MUTATION_SEED seed=${seed} suite=${suite.name} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
		const first = sample[0];
		if (!first) throw new Error(`agent_isolation_t08_mutation_sample_empty:${suite.name}`);
		await runControl(first, suite.spec);
		const results: MutantResult[] = [];
		for (const mutant of sample) {
			if (overBudget(started, suite.budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
			const result = await runMutant(mutant, suite.spec);
			results.push(result);
			console.log(`MUTANT ${JSON.stringify({ suite: suite.name, file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
		}
		const survivors = results.filter((result) => result.killedBy === null);
		const ms = Math.round(performance.now() - started);
		console.log(`MUTATION_RESULT seed=${seed} suite=${suite.name} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
		const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
		mkdirSync(dir, { recursive: true });
		const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t08-${suite.name}-seed${seed}.json`);
		writeFileSync(file, `${JSON.stringify({ target: "agent isolation todo 8: src/agent/aside-targets.ts credentialPath, src/agent/tool-delivery.ts enginePolicy MCP grant shape",
		seed, suite: suite.name, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
		console.log(`MUTATION_EVIDENCE ${file}`);
		expect(survivors.map((survivor) => survivor.id)).toEqual([]);
	}, suite.budgetMs + 30_000);
}
