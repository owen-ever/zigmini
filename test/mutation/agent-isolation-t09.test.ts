import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS as LANE_REGIONS } from "../unit/agent-model-lanes.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The engine's t09 patch is mutated by its own guards (test/engine-source).
const COUNT = 10;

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
