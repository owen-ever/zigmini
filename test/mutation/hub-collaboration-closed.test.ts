import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runControl, runMutant, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { CLOSED_MUTANTS, GUARDS } from "../unit/hub-collaboration-closed.guards.ts";

test("closed-Store guards kill fresh-seed regressions of the Hub's collaboration liveness checks", async () => {
	// Given hand-written regressions that let a disconnected Hub's dispatcher read its Store before checking liveness.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	const candidates: Mutant[] = CLOSED_MUTANTS.map(item => {
		const lines = readFileSync(join(import.meta.dir, "../..", item.file), "utf8").split("\n");
		const anchor = lines.findIndex(line => line.includes(item.anchor));
		const index = anchor + item.offset, before = lines[index];
		if (anchor < 0 || before === undefined || !before.includes(item.remove)) throw new TypeError(`hub_closed_mutation_anchor_missing:${item.id}`);
		return { id: item.id, file: item.file, line: index + 1, operator: "closed-store-regression", before, after: before.replace(item.remove, item.replace) };
	});
	const sample = sampleMutants(candidates, seed, 4);
	const spec = { module: join(import.meta.dir, "../unit/hub-collaboration-closed.guards.ts"), timeoutMs: 30_000 };
	const first = sample[0];
	if (!first) throw new TypeError("hub_closed_mutation_sample_empty");
	console.log("MUTATION_SEED", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.map(mutant => mutant.id), excluded: [] }));
	await runControl(first, spec);
	// When each selected regression is applied to an isolated copy of src.
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, spec);
		console.log("HUB_CLOSED_MUTANT", JSON.stringify({ id: result.id, verdict: result.verdict, killedBy: result.killedBy }));
		results.push(result);
	}
	// Then every regression is killed by a guard, and at least 20% of the new cases watch them.
	const survivors = results.filter(result => result.verdict !== "killed");
	const watchers = GUARDS.filter(guard => results.some(result => result.killedBy?.startsWith(`${guard.name}:`)));
	console.log("HUB_CLOSED_MUTATION", JSON.stringify({ seed, kills: results.length - survivors.length, survivors: survivors.map(s => s.id), watchers: watchers.map(guard => guard.name), newCases: GUARDS.length }));
	expect(survivors).toEqual([]);
	expect(watchers.length / GUARDS.length).toBeGreaterThanOrEqual(0.2);
}, 300_000);
