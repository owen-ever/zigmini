import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/heavy-order.guards.ts";

// Improvement 514 todo 22. Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/heavy-order.guards.ts"), copy: ["src", "host/omo-bridge", "assets"] };

const OPERATORS: readonly MutationOperator[] = [RELATIONAL_FLIP, NUMBER_SHIFT,
	{ name: "operator-origin-swap", pattern: /"user"/g, replace: () => '"work_update"' },
	{ name: "heavy-order-tool-dropped", pattern: /, HEAVY_ORDER_TOOL(?=\])/g, replace: () => "" },
	{ name: "trim-removed", pattern: /\.trim\(\)/g, replace: () => "" },
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Readonly<Record<string, string>> = {
	"src/heavy-order.ts#logical-flip#0#if (!value || typeof value !== \"object\") return false;":
		"isEntry's only caller is parse(), which catches every throw and returns []: for null the mutant throws at the destructuring and parse() gives [], as the original's false does; for a primitive both reach the type checks below, which are false.",
	"src/heavy-order.ts#statement-deletion#0#if (!value || typeof value !== \"object\") return false;":
		"Without the line, null or undefined throws at the destructuring, which parse() (the only caller) catches and turns into [], the same result as the original's false; a primitive destructures to undefined fields and fails the checks below.",
	"src/work.ts#relational-flip#0#return this.store.mainTurn(conv)?.inputs.filter((input) => input.seq > completed || this.store.mainInputConsumed(input)) ?? [];":
		"`completed` is the seq of a turn.completed event (or 0) and `input.seq` the seq of a main.input event; events.seq is one AUTOINCREMENT key over all events (src/store.ts), so they are never equal and `>` and `>=` agree.",
	"src/work.ts#operator-origin-swap#0#.filter((input): input is Extract<MainInput, { origin: \"user\" }> => input.origin === \"user\").at(-1);":
		"The swap changes only the type predicate's annotation, which TypeScript erases; the runtime test `input.origin === \"user\"` is unchanged.",
};

test("improvement 514 heavy order guards kill a seeded sample of code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 24);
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-heavy-order-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "improvement 514 todo 22: main-only heavy-slot order tool", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
