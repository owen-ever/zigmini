import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/work-check.guards.ts";

// Work 0f5a41be. Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/work-check.guards.ts"), copy: ["src", "host/omo-bridge", "assets"] };

const OPERATORS: readonly MutationOperator[] = [RELATIONAL_FLIP, NUMBER_SHIFT,
	{ name: "trim-removed", pattern: /\.trim\(\)/g, replace: () => "" },
	{ name: "wake-dropped", pattern: /if \(recorded\) this\.deps\.wake\(work\);/g, replace: () => "" },
	{ name: "check-kind-dropped", pattern: /kind: "progress",/g, replace: () => "" },
	{ name: "equality-flip", pattern: /(?<=[^=!])[=!]==(?!=)/g, replace: (found) => found === "===" ? "!==" : "===" },
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/work-check.ts#statement-deletion#0#if (stored.length === 0) return stored;":
		"the line only saves the query for the open works: with no stored booking the rest keeps none, saves nothing and returns an equal empty list",
	"src/work-check.ts#number-shift#1#if (CLOCK_TIME.test(text)) return occurrences({ kind: \"daily\", time: text }, now + 1, now + 2 * DAY_MS, timeZone)[0]!;":
		"a time of the clock comes at least once within two days and only the first one is taken, so a longer search finds the same one",
};

test("work check guard tests kill a seeded sample of work check mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 240_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, OPERATORS).filter((mutant) => !(mutant.id in EQUIVALENT));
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-work-check-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "work 0f5a41be: the check of a work that main books", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
