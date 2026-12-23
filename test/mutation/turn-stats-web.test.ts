import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runControl, runGuardsInChild, sampleMutants, type GuardSpec, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/turn-stats-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/turn-stats-web.guards.ts") };

async function runWebMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-turn-stats-web-"));
	try {
		const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		mkdirSync(join(dir, "web"));
		writeFileSync(join(dir, "web/turn-stats.js"), lines.join("\n"));
		mkdirSync(join(dir, "web/i18n"));
		writeFileSync(join(dir, "web/i18n.js"), readFileSync(join(ROOT, "web/i18n.js")));
		writeFileSync(join(dir, "web/i18n/turn-stats.js"), readFileSync(join(ROOT, "web/i18n/turn-stats.js")));
		return { ...mutant, ...await runGuardsInChild(SPEC, dir) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("turn statistics web guards kill bounded random source mutations", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]);
	const count = Math.min(Number(process.env.ZGW_MUTATION_COUNT ?? 12), 64);
	const sample = sampleMutants(candidates, seed, count);
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_empty");
	await runControl(first, SPEC, runWebMutant);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const results: MutantResult[] = [];
	const start = performance.now();
	for (const mutant of sample) {
		if (overBudget(start, 120_000)) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runWebMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/turn-stats-183/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `web-seed${seed}.json`), `${JSON.stringify({ seed, candidates: candidates.length, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 150_000);
