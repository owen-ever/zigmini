import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationRegion, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { ENGINE_MUTATION_REGIONS, MUTATION_REGIONS } from "../unit/agent-isolation-t05.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Two suites, each with its own guards, control and budget. gateway: GUARDS drive the hooks and RPC handlers agentControl registers
// and the Hub's command menu against a mutated copy of src/ and host/omo-bridge/. engine: an engine mutant changes one '+' line of
// host/omo-check/patches/omo-5.1.79-agent-isolation-t05.patch; ENGINE_GUARDS clone the E2 engine (AGENT_TOOL_ENGINE_SOURCE, read
// only), apply the candidate patches from the mutated tree and drive the real MCP extension and real sessions. A surviving mutant
// fails the run.

const MODULE = join(import.meta.dir, "../unit/agent-isolation-t05.guards.ts");
const SUITES: readonly { readonly name: string; readonly regions: readonly MutationRegion[]; readonly spec: GuardSpec; readonly count: number; readonly budgetMs: number }[] = [
	{ name: "gateway", regions: MUTATION_REGIONS, spec: { module: MODULE, copy: ["src", "host/omo-bridge", "assets"], timeoutMs: 60_000 }, count: 12, budgetMs: 270_000 },
	{ name: "engine", regions: ENGINE_MUTATION_REGIONS, spec: { module: MODULE, guards: ["ENGINE_GUARDS"], copy: ["src", "host/omo-bridge", "assets", "host/omo-check/patches",
		"test/fixtures/agent-isolation-baseline.manifest.json", "test/fixtures/agent-isolation-candidate.manifest.json"], timeoutMs: 150_000 }, count: 8, budgetMs: 540_000 },
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"host/omo-bridge/agent-control.ts#statement-deletion#0#return undefined;":
		"The last statement of skillResource; a block-bodied arrow function that ends without a return statement also returns undefined.",
	"host/omo-bridge/agent-control.ts#boolean-flip#0#const queue: { readonly text: string; readonly dir: string; readonly script?: true }[] = [{ text: body.toString(\"utf8\"), dir: packageRoot }];":
		"Only the type annotation of bindSkill's queue changes (`script?: true` to `script?: false`); Bun erases type annotations, so the code that runs is byte-identical and the pushed `script: true` values are unchanged.",
};

for (const suite of SUITES) {
	test(`agent isolation todo 5 ${suite.name} guards kill a seeded sample of code mutants of the applied skill manifest`, async () => {
		const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
		const started = performance.now();
		const candidates = enumerateMutants(suite.regions).filter((mutant) => !(mutant.id in EQUIVALENT));
		const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? suite.count));
		console.log(`MUTATION_SEED seed=${seed} suite=${suite.name} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
		const first = sample[0];
		if (!first) throw new Error(`agent_isolation_t05_mutation_sample_empty:${suite.name}`);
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
		const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t05-${suite.name}-seed${seed}.json`);
		writeFileSync(file, `${JSON.stringify({ target: suite.name === "gateway"
			? "agent isolation todo 5: host/omo-bridge/agent-control.ts skill references, binding, manifest, state, engine binding, knowledge disclosure, snapshot reads and invocation check; src/hub.ts applied-skill menu"
			: "agent isolation todo 5: omo-5.1.79-agent-isolation-t05.patch binding intake (skill-access.js), bound MCP discovery (mcp/skills.js, mcp/skill-reveal.js, mcp/index.js) and bound invocation expansion (agent-session.js)",
		seed, suite: suite.name, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
		console.log(`MUTATION_EVIDENCE ${file}`);
		expect(survivors.map((survivor) => survivor.id)).toEqual([]);
	}, suite.budgetMs + 30_000);
}
