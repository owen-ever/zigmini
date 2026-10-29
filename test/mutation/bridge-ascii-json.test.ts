import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/bridge-ascii-json.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/bridge-ascii-json.guards.ts"),
	copy: ["host/omo-bridge/ascii-json.ts"],
	timeoutMs: 10_000,
};

test("bridge ASCII guards detect a fresh bounded sample of real code mutations", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		{ name: "wrong-code-unit", pattern: /charCodeAt\(0\)/g, replace: () => "charCodeAt(1)" },
		{ name: "decimal-escape", pattern: /toString\(16\)/g, replace: () => "toString(10)" },
		{ name: "short-escape", pattern: /padStart\(4, "0"\)/g, replace: () => 'padStart(1, "0")' },
	]);
	const sample = sampleMutants(candidates, seed, 6);
	const first = sample[0];
	if (!first) throw new Error("ascii_json_mutation_sample_empty");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	await runControl(first, SPEC);
	const results = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(directory, { recursive: true });
	writeFileSync(join(directory, `bridge-ascii-json-seed${seed}.json`), `${JSON.stringify({ seed, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 90_000);
