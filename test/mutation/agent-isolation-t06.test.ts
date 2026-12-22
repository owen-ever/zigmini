import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-isolation-t06.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The mutated sources are the registered-path failure fixture (test/fixtures/agent-tool-engine.ts: its clone refusals, capability
// check, network guard, teardown receipt, production-home sandbox apply and publication release route) and its abort reaper
// (test/fixtures/agent-tool-engine-reaper.ts). The guards read the E1 source (AGENT_TOOL_ENGINE_SOURCE, read only) and open no engine;
// the home guard's sandbox is applied only in child processes.

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/agent-isolation-t06.guards.ts"),
	copy: ["src", "test/fixtures/agent-tool-engine.ts", "test/fixtures/agent-tool-engine-reaper.ts", "test/fixtures/attachments/api/world.ts",
		"test/fixtures/agent-isolation-baseline.manifest.json", "test/fixtures/agent-isolation-candidate.manifest.json", "test/fixtures/owned-processes.py", "host/omo-check/patches"],
	timeoutMs: 60_000,
};

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("agent isolation todo 6 guards kill a seeded sample of code mutants of the registered-path failure fixture", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const budgetMs = 270_000;
	const started = performance.now();
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 12));
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_isolation_t06_mutation_sample_empty");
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t06-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent isolation todo 6: test/fixtures/agent-tool-engine.ts (buildEngineClone missing-patch and copy refusals, requireEngineCapabilities, guardedFetch, assertReleased, applySandbox, releaseRoute) and test/fixtures/agent-tool-engine-reaper.ts (reapable, readOrders, the reap loop)",
		seed, candidates: candidates.length, sample: sample.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
