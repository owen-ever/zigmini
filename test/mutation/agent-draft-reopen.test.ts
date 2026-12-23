import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-draft-reopen.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/agent-draft-reopen.guards.ts"),
	copy: ["web/agents.js", "web/app.js", "web/gc.js", "web/i18n.js", "web/i18n"],
};

test("draft reopen guards detect code mutations in persistence outcomes and local recovery", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS);
	const sample = sampleMutants(candidates, seed, Math.min(24, candidates.length));
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const first = sample[0];
	if (!first) throw new Error("draft reopen mutation regions produced no candidates");
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (overBudget(started, 150_000)) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-draft-reopen-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ seed, candidates: candidates.length, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 200_000);
