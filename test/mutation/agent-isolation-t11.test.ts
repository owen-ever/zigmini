import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationRegion, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { ENGINE_MUTATION_REGIONS, MUTATION_REGIONS } from "../unit/agent-isolation-t11.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Two suites. gateway: the Hub's trusted memory root in the agent open_session context, killed by the agent-session guard that checks the
// exact context of a real open (a mutated copy of src/). engine: an engine mutant changes one '+' line of
// host/omo-check/patches/omo-5.1.79-agent-isolation-t11.patch; ENGINE_GUARDS clone the E2 engine (AGENT_TOOL_ENGINE_SOURCE, read only),
// apply the candidate patches from the mutated tree and drive the real memory and onboarding tools of a real RPC host. A surviving mutant
// fails the run.

const SUITES: readonly { readonly name: string; readonly regions: readonly MutationRegion[]; readonly spec: GuardSpec; readonly count: number; readonly budgetMs: number }[] = [
	{ name: "gateway", regions: MUTATION_REGIONS, spec: { module: join(import.meta.dir, "../unit/agent-session.guards.ts"), only: "merged-definition-controls-native-open",
		copy: ["src"], timeoutMs: 60_000 }, count: 3, budgetMs: 240_000 },
	{ name: "engine", regions: ENGINE_MUTATION_REGIONS, spec: { module: join(import.meta.dir, "../unit/agent-isolation-t11.guards.ts"), guards: ["ENGINE_GUARDS"],
		copy: ["src", "host/omo-check/patches", "test/fixtures/agent-isolation-baseline.manifest.json", "test/fixtures/agent-isolation-candidate.manifest.json"],
		timeoutMs: 240_000 }, count: 10, budgetMs: 2_400_000 },
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

for (const suite of SUITES) {
	test(`agent isolation todo 11 ${suite.name} guards kill a seeded sample of code mutants of the memory and onboarding identity binding`, async () => {
		const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
		const started = performance.now();
		const candidates = enumerateMutants(suite.regions).filter((mutant) => !(mutant.id in EQUIVALENT));
		const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? suite.count));
		console.log(`MUTATION_SEED seed=${seed} suite=${suite.name} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
		const first = sample[0];
		if (!first) throw new Error(`agent_isolation_t11_mutation_sample_empty:${suite.name}`);
		await runControl(first, suite.spec);
		const results: MutantResult[] = [];
		for (const mutant of sample) {
			if (overBudget(started, suite.budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
			const result = await runMutant(mutant, suite.spec);
			results.push(result);
			console.log(`MUTANT ${JSON.stringify({ suite: suite.name, file: result.file, line: result.line, operator: result.operator, before: result.before.trim().slice(0, 160),
				after: result.after.trim().slice(0, 160), killedBy: result.killedBy })}`);
		}
		const survivors = results.filter((result) => result.killedBy === null);
		const ms = Math.round(performance.now() - started);
		console.log(`MUTATION_RESULT seed=${seed} suite=${suite.name} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
		const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
		mkdirSync(dir, { recursive: true });
		const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t11-${suite.name}-seed${seed}.json`);
		writeFileSync(file, `${JSON.stringify({ target: suite.name === "gateway"
			? "agent isolation todo 11: src/hub.ts trusted memory root of the agent open_session context"
			: "agent isolation todo 11: omo-5.1.79-agent-isolation-t11.patch memory root and identity binding, onboarding scope (omo.js)",
		seed, suite: suite.name, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
		console.log(`MUTATION_EVIDENCE ${file}`);
		expect(survivors.map((survivor) => survivor.id)).toEqual([]);
	}, suite.budgetMs + 60_000);
}
