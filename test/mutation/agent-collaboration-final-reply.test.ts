import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runControl, runMutant, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, FINAL_REPLY_MUTANTS } from "../unit/agent-collaboration-final-reply.guards.ts";

test("final-reply guards kill fresh-seed regressions of the reply for a request that ended without a result", async () => {
	// Given hand-written source regressions of every final transition's reply, its parent rule, payload and delivery.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	const candidates: Mutant[] = FINAL_REPLY_MUTANTS.map(item => {
		const lines = readFileSync(join(import.meta.dir, "../..", item.file), "utf8").split("\n");
		const index = lines.findIndex(line => line.includes(item.anchor));
		const before = lines[index];
		if (before === undefined || !before.includes(item.remove)) throw new TypeError(`final_reply_mutation_anchor_missing:${item.id}`);
		return { id: item.id, file: item.file, line: index + 1, operator: "final-reply-regression", before, after: before.replace(item.remove, item.replace) };
	});
	const sample = sampleMutants(candidates, seed, 8);
	const spec = { module: join(import.meta.dir, "../unit/agent-collaboration-final-reply.guards.ts"), timeoutMs: 20_000 };
	const first = sample[0];
	if (!first) throw new TypeError("final_reply_mutation_sample_empty");
	console.log("MUTATION_SEED", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.map(mutant => mutant.id), excluded: [] }));
	await runControl(first, spec);
	// When each selected regression is applied to an isolated copy of src.
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, spec);
		console.log("FINAL_REPLY_MUTANT", JSON.stringify({ id: result.id, verdict: result.verdict, killedBy: result.killedBy }));
		results.push(result);
	}
	// Then every regression is killed by a behavior assertion, and at least 20% of the new cases watch them.
	const survivors = results.filter(result => result.verdict !== "killed");
	const watchers = GUARDS.filter(guard => results.some(result => result.killedBy?.startsWith(`${guard.name}:`)));
	console.log("FINAL_REPLY_MUTATION", JSON.stringify({ seed, kills: results.length - survivors.length, survivors: survivors.map(s => s.id), watchers: watchers.map(guard => guard.name), newCases: GUARDS.length }));
	expect(survivors).toEqual([]);
	expect(watchers.length / GUARDS.length).toBeGreaterThanOrEqual(0.2);
}, 300_000);
