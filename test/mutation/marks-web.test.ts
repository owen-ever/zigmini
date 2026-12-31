import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, overBudget, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { EXTRA_OPERATORS, MUTATION_REGIONS } from "../unit/marks-web.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The marks of an answer (web/marks.js), those that never close and bold words that touch Korean, Japanese or Chinese, and the line of
// web/diagram.js that gives Marked these rules.

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/marks-web.guards.ts"),
	copy: ["web/marks.js", "web/diagram.js", "web/blockcopy.js", "web/i18n.js", "web/i18n"],
};

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"web/marks.js#relational-flip#0#runs.set(found.index + found[0].length - size - 1, { size, opens: kind === 3 || kind === 4, both: kind > 4 });":
		"It differs only for group 4, a run that opens, and every reader asks for `opens` before `both`.",
	"web/marks.js#number-shift#0#const lowest = new Array(length + 1).fill(Infinity);":
		"One more Infinity behind the end: the place behind the last character is the last one that is read.",
	"web/marks.js#number-shift#1#for (let at = length - 1; at >= 0; at--) {":
		"It leaves out place 0. An opener ends behind its first mark and the loop looks behind `at`, so nobody reads that place.",
	"web/marks.js#relational-flip#0#for (let at = length - 1; at >= 0; at--) {": "It leaves out place 0, which nobody reads, as above.",
	"web/marks.js#number-shift#0#let closed = { score: 0 }, open;": "Every score starts from this one, so all of them move together and compare the same.",
	'web/marks.js#number-shift#0#let text = "", from = 0;':
		"It leaves out the first character. Places are counted from the end, and in front of the first mark there is no opener that looks at anything.",
};

test("the open marks guards kill a seeded sample of code mutants of the web files", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 90_000;
	const all = enumerateMutants(MUTATION_REGIONS, EXTRA_OPERATORS);
	// An exclusion that matches no candidate is reported, not kept.
	expect(Object.keys(EQUIVALENT).filter((id) => !all.some((mutant) => mutant.id === id))).toEqual([]);
	const candidates = all.filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	for (const file of new Set(sample.map((mutant) => mutant.file))) await runControl(sample.find((mutant) => mutant.file === file)!, SPEC);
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-marks-web-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "marks of an answer (web/marks.js, web/diagram.js)", seed, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 150_000);
