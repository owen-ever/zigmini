import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { ENGINE_MUTATION_REGIONS } from "../unit/agent-isolation-t09.guards.ts";
import { MUTATION_REGIONS as LANE_REGIONS } from "../unit/agent-model-lanes.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// An engine mutant changes one '+' line of host/omo-check/patches/omo-5.1.79-agent-isolation-t09.patch; ENGINE_GUARDS clone the E2
// engine (AGENT_TOOL_ENGINE_SOURCE, read only), apply the candidate patches from the mutated tree and drive the provider request check,
// the builtin request hooks, the per-session image bypass and the owner-routed image saving. A surviving mutant fails the run.

const MODULE = join(import.meta.dir, "../unit/agent-isolation-t09.guards.ts");
const SPEC: GuardSpec = { module: MODULE, guards: ["ENGINE_GUARDS"], copy: ["src", "web", "host/omo-bridge", "host/omo-check/patches",
	"test/fixtures/agent-isolation-baseline.manifest.json", "test/fixtures/agent-isolation-candidate.manifest.json"], timeoutMs: 150_000 };
const COUNT = 10;
const BUDGET_MS = 600_000;

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("agent isolation todo 9 engine guards kill a seeded sample of code mutants of the provider-native request fence", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const started = performance.now();
	const candidates = enumerateMutants(ENGINE_MUTATION_REGIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const patch = "host/omo-check/patches/omo-5.1.79-agent-isolation-t09.patch";
	const callSites = enumerateMutants([
		{ file: patch, anchor: "+    const modelRuntime = scopeAgentModelRuntime(", lines: 1 },
		{ file: patch, anchor: "+            transformPayload: async (payload, model)", lines: 1 },
		{ file: patch, anchor: "+                    onPayload: async (payload, providerModel, request) => agentProviderRequestAfterHooks(", lines: 1 },
	], [
		{ name: "runtime-scope-removal", pattern: /scopeAgentModelRuntime\(/g, replace: () => "((runtime) => runtime)(" },
		{ name: "foreground-model-substitution", pattern: /this\.sessionManager, model,/g, replace: () => "this.sessionManager, this.getModel()," },
		// V9-3b: a call site that checks the hooked payload without what the engine built before the hooks.
		{ name: "baseline-dropped", pattern: /agentProviderRequestAfterHooks\(/g,
			replace: () => "((session, model, payload, hooks) => agentProviderRequestAfterHooks(session, model, undefined, async () => hooks(payload)))(" },
	]).filter(mutant => ["runtime-scope-removal", "foreground-model-substitution", "baseline-dropped"].includes(mutant.operator));
	// Every call-site escape (runtime scope, foreground model, dropped baseline) runs every time; the rest is a fresh seeded sample.
	const sample = [...sampleMutants(callSites, seed, callSites.length), ...sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? COUNT))];
	console.log(`MUTATION_SEED seed=${seed} suite=engine sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_isolation_t09_mutation_sample_empty");
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, BUDGET_MS)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} suite=engine killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t09-engine-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent isolation todo 9: omo-5.1.79-agent-isolation-t09.patch provider request check (dispatch.js), builtin request hooks, image bypass and owner-routed saving",
		seed, suite: "engine", candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, BUDGET_MS + 30_000);

test("agent isolation todo 9 lane guards kill a fresh seeded sample of model admission mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const spec: GuardSpec = { module: join(import.meta.dir, "../unit/agent-model-lanes.guards.ts"),
		copy: ["src", "web", "host/omo-bridge"], timeoutMs: 60_000 };
	const sample = sampleMutants(enumerateMutants(LANE_REGIONS), seed, COUNT);
	const first = sample[0];
	if (!first) throw new Error("agent_model_lane_mutation_sample_empty");
	console.log(`MUTATION_SEED seed=${seed} suite=lanes sample=${sample.length}`);
	await runControl(first, spec);
	const results: MutantResult[] = [];
	for (const mutant of sample) results.push(await runMutant(mutant, spec));
	const survivors = results.filter(result => result.killedBy === null);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t09-lanes-seed${seed}.json`),
		`${JSON.stringify({ seed, suite: "lanes", results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} suite=lanes killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 600_000);
