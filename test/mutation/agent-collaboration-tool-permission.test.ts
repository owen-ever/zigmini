import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runControl, runMutant, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, TOOL_PERMISSION_MUTANTS } from "../unit/agent-collaboration-tool-permission.guards.ts";

// The two real-engine cases in test/contract/agent-collaboration-tool-permission.contract.test.ts are also new cases of this change.
const NEW_CASES = GUARDS.length + 2;

test("Q-07 guards kill fresh-seed regressions of the collaboration 294 permission path", async () => {
	// Given hand-written regressions of the bridge signature, the request route, the Store link and checks, and the continuation triggers.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	const candidates: Mutant[] = TOOL_PERMISSION_MUTANTS.map(item => {
		const lines = readFileSync(join(import.meta.dir, "../..", item.file), "utf8").split("\n");
		const anchor = lines.findIndex(line => line.includes(item.anchor));
		const index = anchor + item.offset, before = lines[index];
		if (anchor < 0 || before === undefined || !before.includes(item.remove)) throw new TypeError(`collab_tool_mutation_anchor_missing:${item.id}`);
		return { id: item.id, file: item.file, line: index + 1, operator: "q07-regression", before, after: before.replace(item.remove, item.replace) };
	});
	const sample = sampleMutants(candidates, seed, 6);
	const spec = { module: join(import.meta.dir, "../unit/agent-collaboration-tool-permission.guards.ts"), timeoutMs: 60_000,
		copy: ["src", "host/omo-bridge/agent-tool-permissions.ts"] };
	const first = sample[0];
	if (!first) throw new TypeError("collab_tool_mutation_sample_empty");
	console.log("MUTATION_SEED", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.map(mutant => mutant.id), excluded: [] }));
	await runControl(first, spec);
	// When each selected regression is applied to an isolated copy of src and the bridge file.
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, spec);
		console.log("COLLAB_TOOL_MUTANT", JSON.stringify({ id: result.id, verdict: result.verdict, killedBy: result.killedBy }));
		results.push(result);
	}
	// Then every regression is killed, and at least 20% of the new cases watch them.
	const survivors = results.filter(result => result.verdict !== "killed");
	const watchers = GUARDS.filter(guard => results.some(result => result.killedBy?.startsWith(`${guard.name}:`)));
	console.log("COLLAB_TOOL_MUTATION", JSON.stringify({ seed, kills: results.length - survivors.length, survivors: survivors.map(s => s.id), watchers: watchers.map(guard => guard.name), newCases: NEW_CASES }));
	expect(survivors).toEqual([]);
	expect(watchers.length / NEW_CASES).toBeGreaterThanOrEqual(0.2);
}, 300_000);
