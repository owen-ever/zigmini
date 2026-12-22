import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-request-rules.guards.ts";

const EQUIVALENT = {
	"src/agent-request-rules.ts#statement-deletion#0#return payload;":
		"The final Claude case return falls through to the default branch, which returns the same payload without side effects.",
};

test("request rules guards kill bounded seeded code mutations", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const spec: GuardSpec = { module: join(import.meta.dir, "../unit/agent-request-rules.guards.ts") };
	const candidates = enumerateMutants(MUTATION_REGIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, 16);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const first = sample[0];
	if (!first) throw new Error("request_rules_mutations_missing");
	await runControl(first, spec);
	const started = performance.now();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 60_000)) throw new Error("request_rules_mutation_budget_exceeded");
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/shared-writing-181/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `agent-request-rules-${seed}.json`), `${JSON.stringify({ seed, candidates: candidates.length, results, survivors, excluded: EQUIVALENT }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 90_000);
