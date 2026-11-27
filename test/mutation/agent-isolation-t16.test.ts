import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationRegion, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { ENGINE_MUTATION_REGIONS, HUB_MUTATION_REGIONS, MUTATION_REGIONS } from "../unit/agent-isolation-t16.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Three suites: the gateway's thread, model and relocation adapters and catalog readiness (GUARDS), the Hub's identity check of a registered
// agent's opened file (HUB_GUARDS, src/hub.ts), and the t16 engine patch. An engine mutant
// changes one '+' line of host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch (dispatch.js, the omo.js helper and wiring lines,
// omo-thread-client.js, relocate-session/index.js); ENGINE_GUARDS apply the candidate's dispatch.js sections to the E2 dispatch.js
// (AGENT_TOOL_ENGINE_SOURCE, read only) with the gateway's applier and evaluate the omo.js lines from the patch. No guard starts a process.

const MODULE = join(import.meta.dir, "../unit/agent-isolation-t16.guards.ts");
const SUITES: readonly { readonly name: string; readonly regions: readonly MutationRegion[]; readonly spec: GuardSpec; readonly count: number }[] = [
	{ name: "gateway", regions: MUTATION_REGIONS, spec: { module: MODULE, guards: ["GUARDS"], copy: ["src", "host/omo-bridge"], timeoutMs: 30_000 }, count: 10 },
	{ name: "hub", regions: HUB_MUTATION_REGIONS, spec: { module: MODULE, guards: ["HUB_GUARDS"], copy: ["src", "host/omo-bridge"], timeoutMs: 30_000 }, count: 8 },
	{ name: "engine", regions: ENGINE_MUTATION_REGIONS, spec: { module: MODULE, guards: ["ENGINE_GUARDS"],
		copy: ["src", "host/omo-bridge", "host/omo-check/patches", "test/fixtures/agent-isolation-candidate.manifest.json"], timeoutMs: 30_000 }, count: 20 },
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("agent isolation todo 16 guards kill a seeded sample of code mutants of thread ownership, the thread model ceiling, binding ownership and relocation", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const budgetMs = 270_000;
	const started = performance.now();
	const results: (MutantResult & { suite: string })[] = [];
	const counts: Record<string, { candidates: number; sample: number }> = {};
	for (const suite of SUITES) {
		const candidates = enumerateMutants(suite.regions, [RELATIONAL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
		const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? suite.count));
		counts[suite.name] = { candidates: candidates.length, sample: sample.length };
		console.log(`MUTATION_SEED seed=${seed} suite=${suite.name} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
		const first = sample[0];
		if (!first) throw new Error(`agent_isolation_t16_mutation_sample_empty:${suite.name}`);
		await runControl(first, suite.spec);
		for (const mutant of sample) {
			if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t16-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent isolation todo 16: host/omo-bridge/agent-tool-adapters.ts owned session/thread, model ceiling, relocation and unnamed covers, src/agent/tool-catalog.ts adapterReadyOf/policyExclusion (GUARDS); src/hub.ts admitAgentSessionIdentity and its ensureSession call (HUB_GUARDS); omo-5.1.79-agent-isolation-t16.patch dispatch.js thread ownership, self close/archive refusal, model ceiling, binding ownership, list filter and relocation destination, omo.js helper and wiring, omo-thread-client.js hand-over context, relocate-session tools (ENGINE_GUARDS)",
		seed, counts, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
