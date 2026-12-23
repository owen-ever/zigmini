import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult, overBudget } from "../fixtures/mutation.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/empty-main-model.guards.ts") };

test("bug 412 and 631 guards kill fresh code mutations in cold reopen, model ownership and thinking level restore", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants([
		{ file: "src/hub.ts", anchor: 'conv.id === "main" && resumed && data.attached !== true && state?.messageCount === 0', lines: 2 },
		{ file: "src/hub.ts", anchor: "wanted?.provider === state.model?.provider", lines: 1 },
		{ file: "src/hub.ts", anchor: "latest?.provider === wanted.provider", lines: 1 },
		{ file: "src/hub.ts", anchor: 'name: "zgw.set_model", data: wanted });', lines: 1 },
		{ file: "src/hub.ts", anchor: 'const fileLevel = conv.id === "main" ? sessionFileThinkingLevel(sessionPath) : null;', lines: 1 },
		{ file: "src/hub.ts", anchor: "if (fileLevel !== null) {", lines: 1 },
		{ file: "src/hub.ts", anchor: '>("get_state", { sessionId: data.sessionId });', lines: 1 },
		{ file: "src/hub.ts", anchor: "if (requestedThinkingLevel(live) !== fileLevel) {", lines: 2 },
	], [
		{ name: "remove-restore-wait", pattern: /await this\.requireOmo\(\)\.command/g, replace: () => "void this.requireOmo().command" },
	]).filter(m => m.operator !== "statement-deletion" && m.operator !== "negation-removal");
	const sample = sampleMutants(candidates, seed, 12);
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 60_000)) throw new Error("mutation_budget_exceeded");
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter(m => m.killedBy === null).map(m => m.id);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(directory, { recursive: true });
	await Bun.write(join(directory, `empty-main-model-seed${seed}.json`), JSON.stringify({ seed, candidates: candidates.length, results, survivors }, null, 2));
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 90_000);
