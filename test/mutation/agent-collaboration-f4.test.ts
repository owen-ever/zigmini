import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runControl, runMutant, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { F4_MUTANTS, GUARDS } from "../unit/agent-collaboration-f4.guards.ts";

// The real-engine cases of this change: F4-1 in agent-collaboration-tool-permission.contract.test.ts and F4-2 in
// agent-collaboration-notice.contract.test.ts.
const NEW_CASES = GUARDS.length + 2;

test("F4 guards kill fresh-seed regressions of the root reply owner card and the final reply notice", async () => {
	// Given: every hand-written regression of the bridge card choice, the notice mapping, the wake and the Store outbox, in a fresh seed order.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	const candidates: Mutant[] = F4_MUTANTS.map(item => {
		const lines = readFileSync(join(import.meta.dir, "../..", item.file), "utf8").split("\n");
		const index = lines.findIndex(line => line.includes(item.anchor)), before = lines[index];
		if (index < 0 || before === undefined || !before.includes(item.remove)) throw new TypeError(`f4_mutation_anchor_missing:${item.id}`);
		return { id: item.id, file: item.file, line: index + 1, operator: "f4-regression", before, after: before.replace(item.remove, item.replace) };
	});
	const sample = sampleMutants(candidates, seed, candidates.length);
	const spec = { module: join(import.meta.dir, "../unit/agent-collaboration-f4.guards.ts"), timeoutMs: 60_000,
		copy: ["src", "host/omo-bridge/agent-control.ts"] };
	console.log("MUTATION_SEED", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.map(mutant => mutant.id), excluded: [] }));
	for (const file of new Set(sample.map(mutant => mutant.file))) await runControl(sample.find(mutant => mutant.file === file)!, spec);
	// When: each regression is applied to an isolated copy of src and the bridge file.
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, spec);
		console.log("F4_MUTANT", JSON.stringify({ id: result.id, file: result.file, line: result.line, after: result.after.trim(), verdict: result.verdict, killedBy: result.killedBy }));
		results.push(result);
	}
	// Then: every regression is killed, and at least 20% of the new cases watch them.
	const survivors = results.filter(result => result.verdict !== "killed");
	const watchers = GUARDS.filter(guard => results.some(result => result.killedBy?.startsWith(`${guard.name}:`)));
	console.log("F4_MUTATION", JSON.stringify({ seed, created: results.length, kills: results.length - survivors.length, survivors: survivors.map(s => s.id), watchers: watchers.map(guard => guard.name), newCases: NEW_CASES }));
	expect(survivors).toEqual([]);
	expect(watchers.length / NEW_CASES).toBeGreaterThanOrEqual(0.2);
}, 600_000);
