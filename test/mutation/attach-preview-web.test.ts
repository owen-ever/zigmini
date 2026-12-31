import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, overBudget, requireOperators, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { EXTRA_OPERATORS, MUTATION_REGIONS } from "../unit/attach-preview-web.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Bug 957: the lines that draw a picture before it is sent. The guards share the stand-ins of workchat-web, so the mutant tree is the same.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/attach-preview-web.guards.ts"), copy: [
	"web/workchat.js", "web/follow.js", "web/workchat-state.js", "web/workchat.css", "web/i18n/workchat.js", "web/app.js", "web/index.html", "web/theme.css", "web/style.css",
	"web/chatorder.js", "web/decisions.js", "web/profile.js", "web/workid.js", "web/workstatus.js", "web/rows.js", "web/worktodo.js", "web/i18n/worktodo.js",
] };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("the guards of the picture previews kill a seeded sample of code mutants of the page's style sheets and of the code that draws them", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
	const budgetMs = 120_000;
	const all = enumerateMutants(MUTATION_REGIONS, EXTRA_OPERATORS);
	requireOperators(EXTRA_OPERATORS, all);
	const candidates = all.filter((mutant) => !(mutant.id in EQUIVALENT));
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-attach-preview-web-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "the previews of pictures that wait to be sent (web/style.css, web/theme.css, web/app.js, web/workchat.js)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 180_000);
