import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { KERNEL_REGIONS, MUTATION_REGIONS } from "../unit/heavy-use.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/heavy-use.guards.ts") };

const EQUIVALENT: Readonly<Record<string, string>> = {
	"src/heavy-use.ts#relational-flip#0#return held >= HOLD_LIMIT_MS || held % (HOLD_MS + DRAIN_MS) >= HOLD_MS;":
		"`>=` and `>` differ only at held === HOLD_LIMIT_MS (60 min), where the second half already answers true: 60 min % 25 min is 10 min, which is HOLD_MS. The guard of the decided values fails when one of the three changes.",
	"src/runtime/tree-use.ts#statement-deletion#0#if (status !== 0) throw new Error(`host_statistics64_failed:${status}`);":
		"availableBytes takes no argument: the host port, the flavor, the buffer and its length are fixed in openDarwin and valid on every macOS, so the kernel answers 0 for each call a test or a user can make, and the line has nothing to act on.",
	"src/runtime/tree-use.ts#statement-deletion#0#if (status !== 0) throw new Error(`sysctl_failed:${key}`);":
		"host takes no argument: its three keys and the length of the buffer are fixed in openDarwin, every macOS has the keys and their answers fit, so the kernel answers 0 for each call a test or a user can make.",
	"src/heavy-use.ts#number-shift#0#private limitBytes = 0;":
		"sampledAt starts at -Infinity, so the first check is always due and sets limitBytes before anything reads it.",
	"src/heavy-use.ts#number-shift#0#const last = first ? -1 : runs.lastIndexOf(succeeded.at(-1)!);":
		"last is only compared with indexes of runs (i > last), and every index from 0 on is above -1 and above -2.",
	"src/heavy-use.ts#relational-flip#0#const used = [...succeeded, ...runs.filter((line, i) => line.exit !== 0 && telling(line) && (line.exit !== MEMORY_STATUS || i > last)).slice(-USE_RUNS)];":
		"`>` and `>=` differ only at i === last. That run is the last success, which `line.exit !== 0` has already left out, or last is -1, which is no index.",
};
/** Shifts decimals and numbers with separators too, which the shared NUMBER_SHIFT skips. */
const THRESHOLD_SHIFT: MutationOperator = {
	name: "number-shift", pattern: /(?<![\w.])\d+(?:_\d+)*(?:\.\d+)?(?![\w.])/g, replace: (value) => String(Number(value.replaceAll("_", "")) + 1),
};

test("improvement 741 use guards kill a seeded sample of code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = [...enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, THRESHOLD_SHIFT]), ...enumerateMutants(KERNEL_REGIONS)].filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 32));
	const budgetMs = 120_000;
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
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-heavy-use-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors).toEqual([]);
}, 150_000);
