import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationRegion, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { ENGINE_MUTATION_REGIONS } from "../unit/agent-isolation-t17.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// An engine mutant changes one '+' line of the dispatch.js section of host/omo-check/patches/omo-5.1.79-agent-isolation-t17.patch (wake
// admission, user stop and release, blocked audit, the owner-input release decision) and of its direct-input-lifecycle.js and runner.js wiring
// hunks; ENGINE_GUARDS import dispatch.js and direct-input-lifecycle.js with every candidate patch applied to the E2 file
// (AGENT_TOOL_ENGINE_SOURCE, read only) by the gateway's applier. No guard starts a process.

const MODULE = join(import.meta.dir, "../unit/agent-isolation-t17.guards.ts");
const SUITES: readonly { readonly name: string; readonly regions: readonly MutationRegion[]; readonly spec: GuardSpec; readonly count: number }[] = [
	{ name: "engine", regions: ENGINE_MUTATION_REGIONS, spec: { module: MODULE, guards: ["ENGINE_GUARDS"],
		copy: ["src", "host/omo-bridge", "host/omo-check/patches", "test/fixtures/agent-isolation-candidate.manifest.json"], timeoutMs: 30_000 }, count: 40 },
];
/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("agent isolation todo 17 guards kill a seeded sample of code mutants of wake admission, the user stop and release, and the blocked audit", async () => {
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
		if (!first) throw new Error(`agent_isolation_t17_mutation_sample_empty:${suite.name}`);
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t17-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent isolation todo 17: omo-5.1.79-agent-isolation-t17.patch dispatch.js agentGoverned, agentWakeStopped, agentWakeReleaseNeeded, agentWakeAdmission, agentBlockerKey, agentGoalBlockedTurns, agentGoalBlockedRefusal, agentOwnerInput; direct-input-lifecycle.js owner release wiring (input and command); runner.js originalOrigin event field; agent-session.js command_input event (ENGINE_GUARDS)",
		seed, counts, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
