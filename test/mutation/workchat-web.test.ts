import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, overBudget, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { EXTRA_OPERATORS, MUTATION_REGIONS } from "../unit/workchat-web.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The mutant tree holds the view with its texts and its style sheet, and what the guards read of the page around it.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/workchat-web.guards.ts"), copy: [
	"web/workchat.js", "web/follow.js", "web/workchat-state.js", "web/workchat.css", "web/i18n/workchat.js", "web/app.js", "web/index.html", "web/theme.css", "web/style.css",
	"web/chatorder.js", "web/decisions.js", "web/profile.js", "web/workid.js", "web/workstatus.js", "web/rows.js", "web/tidy.js", "web/worktodo.js", "web/i18n/worktodo.js",
] };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("the guards of a work's conversation kill a seeded sample of code mutants of web/workchat.js and of its turning mark", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 120_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, EXTRA_OPERATORS).filter((mutant) => !(mutant.id in EQUIVALENT));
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-workchat-web-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "the conversation of a work (web/workchat.js) and its turning mark (web/workchat.css)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 180_000);
