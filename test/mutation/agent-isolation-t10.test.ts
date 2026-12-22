import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { CODE_REGIONS, EXPOSURE_REGIONS } from "../unit/agent-isolation-t10.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-isolation-t10.guards.ts"), copy: ["src", "host/omo-bridge"], timeoutMs: 20_000 };
// Valid JSON whose trimmed text ends with "}" is an object, so it starts with "{" (and "]" means an array starting with "["). Turning
// either "&&" into "||" only admits strings that JSON.parse rejects, and those fall back to the same text mapping.
const JSON_TEXT = 'if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {';
const EQUIVALENT: Record<string, string> = {
	[`host/omo-bridge/agent-tool-adapters.ts#logical-flip#0#${JSON_TEXT}`]: "an object-ending JSON text always starts with {",
	[`host/omo-bridge/agent-tool-adapters.ts#logical-flip#2#${JSON_TEXT}`]: "an array-ending JSON text always starts with [",
};

test("T10 mutation sentinels kill fresh-seed code launch and granted-tool exposure mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	// Each stratum is sampled with the same seed, so every run mutates both the code launch and the exposure of granted tools.
	const strata = [CODE_REGIONS, EXPOSURE_REGIONS].map(regions => enumerateMutants(regions).filter(mutant => !(mutant.id in EQUIVALENT)));
	const sample = strata.flatMap(candidates => sampleMutants(candidates, seed, 12));
	const first = sample[0];
	if (!first) throw new Error("t10_mutation_sample_empty");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${strata.map(candidates => candidates.length).join("+")}`);
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	const start = performance.now();
	for (const mutant of sample) {
		if (overBudget(start, 180_000)) throw new Error("t10_mutation_budget_exceeded");
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter(result => result.killedBy === null).map(result => result.id);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/agent-isolation/8a5b5044/task-10/mutation-runs");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `seed-${seed}.json`), JSON.stringify({ seed, results, survivors, equivalent: EQUIVALENT }, null, 1) + "\n");
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 240_000);
