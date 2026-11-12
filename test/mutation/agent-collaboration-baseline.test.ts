import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runControl, runMutant, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { BASELINE_MUTANTS, GUARDS } from "../unit/agent-collaboration-baseline.guards.ts";

// Local only (bun run test:mutation, before a dev merge); ZGW_MUTATION_SEED replays a run.
// The real-engine case in test/contract/agent-collaboration-baseline.contract.test.ts is also a new case of this change.
const NEW_CASES = GUARDS.length + 1;
const FILE = "src/agent/tool-delivery.ts";

test("F3-D2 guards kill fresh-seed regressions of the collaboration session baseline", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	const lines = readFileSync(join(import.meta.dir, "../..", FILE), "utf8").split("\n");
	const candidates: Mutant[] = BASELINE_MUTANTS.map(item => {
		const index = lines.findIndex(line => line.includes(item.anchor)), before = lines[index];
		if (index < 0 || before === undefined || !before.includes(item.remove)) throw new TypeError(`baseline_mutation_anchor_missing:${item.id}`);
		return { id: item.id, file: FILE, line: index + 1, operator: "d2-regression", before, after: before.replace(item.remove, item.replace) };
	});
	const sample = sampleMutants(candidates, seed, 6);
	const spec = { module: join(import.meta.dir, "../unit/agent-collaboration-baseline.guards.ts"), timeoutMs: 60_000, copy: ["src"] };
	const first = sample[0];
	if (!first) throw new TypeError("baseline_mutation_sample_empty");
	console.log("MUTATION_SEED", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.map(mutant => mutant.id), excluded: [] }));
	await runControl(first, spec);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, spec);
		console.log("BASELINE_MUTANT", JSON.stringify({ id: result.id, before: result.before.trim(), after: result.after.trim(), verdict: result.verdict, killedBy: result.killedBy }));
		results.push(result);
	}
	const survivors = results.filter(result => result.verdict !== "killed");
	const watchers = GUARDS.filter(guard => results.some(result => result.killedBy?.startsWith(`${guard.name}:`)));
	console.log("BASELINE_MUTATION", JSON.stringify({ seed, kills: results.length - survivors.length, survivors: survivors.map(s => s.id), watchers: watchers.length, newCases: NEW_CASES }));
	expect(survivors).toEqual([]);
	expect(watchers.length / NEW_CASES).toBeGreaterThanOrEqual(0.2);
}, 300_000);
