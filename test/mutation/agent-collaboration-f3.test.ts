import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runControl, runMutant, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { F3_MUTANTS, GUARDS } from "../unit/agent-collaboration-f3.guards.ts";

// The other new cases of this change: the D3 DOM case in agent-tool-web.test.ts and the two real-engine cases of
// agent-collaboration-f3.contract.test.ts (live frames on the requester's socket; the three-level completion).
const NEW_CASES = GUARDS.length + 3;

test("F3 guards kill fresh-seed regressions of the live collaboration frames, the sent card's recipient, the owner-origin tool card and the inbox header", async () => {
	// Given: every hand-written regression of the Store outbox, the Hub publication and the web card/decision views, in a fresh seed order.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
	const candidates: Mutant[] = F3_MUTANTS.map(item => {
		const lines = readFileSync(join(import.meta.dir, "../..", item.file), "utf8").split("\n");
		const anchored = lines.findIndex(line => line.includes(item.anchor));
		const index = anchored < 0 ? -1 : anchored + (item.offset ?? 0), before = lines[index];
		if (index < 0 || before === undefined || !before.includes(item.remove)) throw new TypeError(`f3_mutation_anchor_missing:${item.id}`);
		return { id: item.id, file: item.file, line: index + 1, operator: "f3-regression", before, after: before.replace(item.remove, item.replace) };
	});
	const sample = sampleMutants(candidates, seed, candidates.length);
	const spec = { module: join(import.meta.dir, "../unit/agent-collaboration-f3.guards.ts"), timeoutMs: 60_000,
		copy: ["src", "web/app.js", "web/collaboration.js", "web/decisions.js", "web/i18n.js", "web/i18n/agents.js", "web/i18n/decisions.js"] };
	console.log("MUTATION_SEED", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.map(mutant => mutant.id), excluded: [] }));
	for (const file of new Set(sample.map(mutant => mutant.file))) await runControl(sample.find(mutant => mutant.file === file)!, spec);
	// When: each regression is applied to an isolated copy of src and the web files.
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, spec);
		console.log("F3_MUTANT", JSON.stringify({ id: result.id, file: result.file, line: result.line, after: result.after.trim(), verdict: result.verdict, killedBy: result.killedBy }));
		results.push(result);
	}
	// Then: every regression is killed, and at least 20% of the new cases watch them.
	const survivors = results.filter(result => result.verdict !== "killed");
	const watchers = GUARDS.filter(guard => results.some(result => result.killedBy?.startsWith(`${guard.name}:`)));
	console.log("F3_MUTATION", JSON.stringify({ seed, created: results.length, kills: results.length - survivors.length, survivors: survivors.map(s => s.id), watchers: watchers.map(guard => guard.name), newCases: NEW_CASES }));
	expect(survivors).toEqual([]);
	expect(watchers.length / NEW_CASES).toBeGreaterThanOrEqual(0.2);
}, 1_200_000);
