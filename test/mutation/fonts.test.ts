import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/fonts.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/fonts.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/fonts.ts#number-shift#0#if (file.byteLength < 12) return null;":
		"A 12-byte file has no room for a table record: it is refused here, by the directory size check, or for its missing tables.",
	"src/fonts.ts#relational-flip#0#if (file.byteLength < 12) return null;":
		"A 12-byte file has no room for a table record: it is refused here, by the directory size check, or for its missing tables.",
	"src/fonts.ts#number-shift#0#if (table.byteLength < 6) return null;":
		"A 6-byte name table has no room for a record, so the loop finds no name and the answer is null as well.",
	"src/fonts.ts#relational-flip#0#if (table.byteLength < 6) return null;":
		"A 6-byte name table has no room for a record, so the loop finds no name and the answer is null as well.",
	"src/fonts.ts#number-shift#0#if (fvar.byteLength < 12) return null;":
		"A 12-byte fvar table cannot hold the 16 bytes of an axis, so the check of the first axis, or no axis at all, answers null as well.",
	"src/fonts.ts#relational-flip#0#if (fvar.byteLength < 12) return null;":
		"A 12-byte fvar table cannot hold the 16 bytes of an axis, so the check of the first axis, or no axis at all, answers null as well.",
	"src/fonts.ts#return-change#0#try { return readFileSync(join(this.dir, SELECTED_FILE), \"utf8\").trim(); } catch { return null; }":
		"The saved selection is only compared with ids of 32 hex digits; the mutant's text is none, so it selects nothing, like null.",
};

test("user fonts guard tests kill a seeded sample of code mutants of the font rules", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 60_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-fonts-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "user font rules (src/fonts.ts)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 90_000);
