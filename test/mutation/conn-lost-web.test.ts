import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { EXTRA_OPERATORS, MUTATION_REGIONS } from "../unit/conn-lost-web.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Improvement 827: the lines of web/app.js that tell a lost connection, and the rules of web/style.css that say where.

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/conn-lost-web.guards.ts"),
	copy: ["web/app.js", "web/style.css", "web/index.html", "web/activity.js", "web/follow.js"],
};

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"web/style.css#width-shift#0#@media (max-width: 640px) {": "A page 641px wide always has the class rail (web/pages.js: not a phone and at most 900px), and the rules for .app.rail above it say the same.",
};

test("the lost connection's guards kill a seeded sample of code mutants of web/app.js and web/style.css", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
	const budgetMs = 120_000;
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-conn-lost-web-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "the notice of a lost connection (web/app.js, web/style.css)", seed, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 180_000);
