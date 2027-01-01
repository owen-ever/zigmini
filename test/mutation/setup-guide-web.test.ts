import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/setup-guide-web.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The guide of the first setup (work 47ca2c5d): real mutants of its list and its runner (web/setup-guide.js) and of the bubble's
// place beside the hole (web/spotlight.js). The guards load the mutated module with its texts and with the installer page's files,
// whose script names the states the list must hold.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/setup-guide-web.guards.ts"), copy: ["web/setup-guide.js", "web/spotlight.js", "web/i18n/setup-guide.js", "web/onboarding-bootstrap", "web/theme.css", "web/icons.css"] };

/** A state that is taken out of the list: the page still names it, so the list is no longer whole. */
const STATE_DROP: MutationOperator = { name: "state-drop", pattern: /^\t\tObject\.freeze\(\{ id: "[^"]+", kind: .*\}\),$/g, replace: () => "" };
const OPERATORS = [RELATIONAL_FLIP, NUMBER_SHIFT, STATE_DROP];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("the guards of the setup guide kill a seeded sample of code mutants of its list, its runner and the bubble's place", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 24);
	const budgetMs = 240_000;
	// A state of /setup says when the page is in it. setup-guide-steps.test.ts has the mutants of those, with the guards that go through that page.
	const all = enumerateMutants(MUTATION_REGIONS, OPERATORS).filter((mutant) => !mutant.before.includes(", when: "));
	expect(Object.keys(EQUIVALENT).filter((id) => !all.some((mutant) => mutant.id === id))).toEqual([]);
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-setup-guide-web-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "the guide of the first setup (web/setup-guide.js, web/spotlight.js placeBeside)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
