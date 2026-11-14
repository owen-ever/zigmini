import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS as GUARD_REGIONS } from "../unit/agent-session.guards.ts";

const MUTATION_REGIONS = [
	...GUARD_REGIONS,
	{ file: "src/hub.ts", anchor: "const resumed = existsSync(sessionPath);", lines: 1 },
	{ file: "src/hub.ts", anchor: "hasSession(conv: string)", lines: 3 },
];

test("agent session guards kill a fresh seeded sample", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const all = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]);
	// These are different event types with globally unique sequences, so equality cannot occur.
	const equivalent = all.filter(mutant => mutant.operator === "relational-flip" && mutant.before.includes("applied.seq >"));
	const excluded = Object.fromEntries(equivalent.map(mutant => [mutant.id, "agent.applied and session.rotated cannot share an event sequence"]));
	const candidates = all.filter(mutant => !Object.hasOwn(excluded, mutant.id));
	const sample = sampleMutants(candidates, seed, 16);
	const spec = { module: join(import.meta.dir, "../unit/agent-session.guards.ts"), guards: ["LEGACY_GUARDS"] };
	const modelSpec = { module: spec.module, guards: ["MODEL_GUARDS"] };
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${equivalent.length}`);
	const first = sample[0];
	if (!first) throw new Error("mutation_sample_empty");
	await runControl(first, spec);
	await runControl(first, modelSpec);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (performance.now() - started > 120_000) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		const legacy = await runMutant(mutant, spec);
		// Preserve the full guard union without making one control child run both suites.
		results.push(legacy.killedBy === null ? await runMutant(mutant, modelSpec) : legacy);
	}
	const survivors = results.filter(result => result.killedBy === null);
	console.log(`AGENT_SESSION_MUTATION_JSON ${JSON.stringify({ seed, killed: results.length - survivors.length, survived: survivors.length, excluded, results })}`);
	expect(survivors.map(result => result.id)).toEqual([]);
}, 180_000);

test("model provenance guards kill source, boundary and latest-definition mutations", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const regions = [
		{ file: "src/hub.ts", anchor: 'if (conv !== "main" && rt.modelOrigin.source !== "global") continue;', lines: 1 },
		{ file: "src/hub.ts", anchor: "modelOrigin(applied.model)", lines: 1 },
		{ file: "src/hub.ts", anchor: "sessionActive: sessionId !== null,", lines: 1 },
		{ file: "src/hub.ts", anchor: 'if (existsSync(sessionPath)) origin = { source: "unknown"', lines: 1 },
	];
	const operators = [{
		name: "latest-definition-inference", pattern: /modelOrigin\(applied\.model\)/g,
		replace: () => "modelOrigin(agent.fields.model ?? null)",
	}];
	// Stratify so every run watches all four contract seams, with seeded mutations within each seam.
	const required = regions.map((region, index) => {
		const chosen = sampleMutants(enumerateMutants([region], operators), seed + index, 1)[0];
		if (!chosen) throw new Error(`model_mutation_region_empty:${region.anchor}`);
		return chosen;
	});
	const all = enumerateMutants(regions, operators);
	const sample = [...required, ...sampleMutants(all.filter(m => !required.some(r => r.id === m.id)), seed, 12 - required.length)];
	const spec = { module: join(import.meta.dir, "../unit/agent-session.guards.ts"), guards: ["MODEL_GUARDS"] };
	const first = sample[0];
	if (!first) throw new Error("model_mutation_sample_empty");
	await runControl(first, spec);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (performance.now() - started > 120_000) throw new Error(`model_mutation_budget_exceeded seed=${seed}`);
		results.push(await runMutant(mutant, spec));
	}
	const survivors = results.filter(result => result.killedBy === null);
	console.log(`MODEL_PROVENANCE_MUTATION_JSON ${JSON.stringify({ seed, candidates: all.length, count: sample.length,
		numerator: 4, denominator: 16, killed: results.length - survivors.length, survived: survivors.length, results })}`);
	expect(survivors.map(result => result.id)).toEqual([]);
}, 180_000);
