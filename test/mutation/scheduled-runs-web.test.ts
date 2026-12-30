import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MADE_ANEW } from "../fixtures/switch-page.ts";
import { MUTATION_REGIONS } from "../unit/scheduled-runs-web.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The mutant tree holds web/schedules.js and the files it imports (importClosure adds web/i18n.js, the dictionaries,
// web/accounts.js and web/workid.js).

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/scheduled-runs-web.guards.ts"), copy: ["web/schedules.js"] };
const OPERATORS = [RELATIONAL_FLIP, NUMBER_SHIFT, MADE_ANEW];

const EQUIVALENT: Record<string, string> = {};

test("improvement 477 todo 12c guard tests kill a seeded sample of code mutants of the Scheduled runs settings in web/schedules.js", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 24);
	const budgetMs = 240_000;
	const all = enumerateMutants(MUTATION_REGIONS, OPERATORS);
	const candidates = all.filter((mutant) => !(mutant.id in EQUIVALENT));
	expect(Object.keys(EQUIVALENT).filter((id) => !all.some((mutant) => mutant.id === id))).toEqual([]);
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-scheduled-runs-web-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "improvement 477 web/schedules.js Scheduled runs settings", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 280_000);
