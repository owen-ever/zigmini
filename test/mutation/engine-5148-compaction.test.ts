import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec } from "../fixtures/mutation.ts";
import { FIXTURE, PATCHES } from "../unit/engine-5148-provenance.guards.ts";
import { MUTATION_OPERATORS, MUTATION_REGIONS } from "../unit/engine-5148-compaction.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/engine-5148-compaction.guards.ts"),
	copy: ["src/engine/apply-patch.ts", FIXTURE, ...PATCHES, "host/omo-check/patches/omo-5.1.48-gateway-port.manifest.json"],
};
test("5148 preservation and idle guards kill real failure and blocking mutations", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS);
	const sample = MUTATION_REGIONS.flatMap((region, index) => sampleMutants(
		candidates.filter((mutant) => mutant.file === region.file && mutant.before.includes(region.anchor)), seed + index, 1));
	const first = sample[0];
	if (!first || sample.length !== 2) throw new Error("engine_5148_compaction_mutation_sample_incomplete");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const results = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `engine-5148-compaction-seed${seed}.json`), `${JSON.stringify({ seed, results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 150_000);
