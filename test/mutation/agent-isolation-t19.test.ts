import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-isolation-t19.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Mutants change one line of the todo 19 skill workspace rule and binding (agent-skill-workspace.ts), the skill launch of the restricted
// executor (agent-execution.ts), agent-control's wiring (package script graph and its import resolution, binding issue, write rule, prompt
// block, launch, PV-12 fingerprint, approved SDK roots), the derived skill requirement (src/agent/skill-requirements.ts) and the catalog's
// grant classes the F1-B1 per-skill flows grant from (src/agent/tool-catalog.ts); GUARDS import
// them from the mutant tree. No guard starts an engine; the engine side (QuickJS SDK gate, reviewer broker launch) is covered by
// agent-skill-workspace.contract.test.ts and the real-registry QA-S cases by agent-skill-registry.contract.test.ts.
const MODULE = join(import.meta.dir, "../unit/agent-isolation-t19.guards.ts");
const SPEC: GuardSpec = { module: MODULE, guards: ["GUARDS"], copy: ["src", "host/omo-bridge", "test/fixtures"], timeoutMs: 60_000 };
// Every candidate (about 70, a fraction of a second each); the seed orders them.
const COUNT = 120;
/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("agent isolation todo 19 guards kill a seeded sample of code mutants of the skill workspace, its launch and its wiring", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const budgetMs = 1_500_000;
	const started = performance.now();
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? COUNT));
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_isolation_t19_mutation_sample_empty");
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t19-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent isolation todo 19: agent-skill-workspace.ts resolveWorkspace, workspaceWriteDenial, makeWorkspace; agent-execution.ts prepareSkillLaunch, the skill profile and the launch's skill wiring; agent-control.ts scriptImports, the skill-root references and import graph of bindSkill, workspaceBlock, issueWorkspace, the write rule in pathDenial and the executor's workspace; tool-catalog.ts entry defaults and CATALOG grant classes (F1-B1 flows)",
		seed, candidates: candidates.length, sample: sample.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 1_800_000);
