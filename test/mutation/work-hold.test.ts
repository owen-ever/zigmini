import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, overBudget, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/work-hold.guards.ts";

// Bug 931 (work 12e92956). Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/work-hold.guards.ts"), copy: ["src", "host/omo-bridge", "assets"] };

const OPERATORS: readonly MutationOperator[] = [RELATIONAL_FLIP, NUMBER_SHIFT,
	{ name: "reason-swap", pattern: /"(?:wait|handover)"/g, replace: (match) => match === '"wait"' ? '"handover"' : '"wait"' },
	{ name: "wait-dropped", pattern: /p\.wait === true/g, replace: () => "false" },
	{ name: "ended-late", pattern: /holdEnded > record/g, replace: () => "false" },
];

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/work-watch.ts#relational-flip#0#...(holdEnded > record ? { occurrence: iso(holdEnded) } : {}) } });":
		"They differ when main takes its reason back in the very millisecond of the work's last word. Main was told nothing of a quiet period that begins then, so the alert is new under either key.",
	'src/work-watch.ts#return-change#0#if (acted.state !== "waiting" && !acted.stop) return null;':
		"The router reads closeAt and stallMs of the rule only. A string has neither, so it takes the same defaults as for null.",
};

test("work hold guard tests kill a seeded sample of the mutants of bug 931", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 60);
	const budgetMs = 270_000;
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-work-hold-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 931: why a work stands still", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
