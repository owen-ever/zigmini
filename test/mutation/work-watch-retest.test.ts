import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/work-watch-retest.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Bugs 668 to 676: mutants change one line of the watcher's windows, wait ends, record steps and blocked commands, the store's end of an
// input wait after an expired git guard card, or the router's disconnect marking; the guards run the mutant tree's store, watcher and router.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/work-watch-retest.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/work-watch.ts#relational-flip#0#const blocker = command.kind === \"cancel\" ? undefined : commands.find((candidate) => candidate.seq < command.seq && candidate.delivery === \"unknown\");":
		"The command itself is pending or sending here, never unknown, so also looking at its own seq finds no other blocker.",
	"src/work-watch.ts#relational-flip#0#if (steppedAt > (live.lastStepAt ?? -Infinity)) live.lastStepAt = steppedAt;":
		"An equal time assigns the value lastStepAt already holds.",
};

test("bugs 668 to 676 guards kill a fresh seeded sample of the work watcher's retest mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const all = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]);
	const stale = Object.keys(EQUIVALENT).filter((id) => !all.some((mutant) => mutant.id === id));
	expect(stale).toEqual([]);
	const candidates = all.filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 16));
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > 200_000) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-work-watch-retest-seed${seed}.json`);
	await Bun.write(file, `${JSON.stringify({ target: "bugs 668 to 676 work watcher retest (src/work-watch.ts, src/store.ts, src/work.ts)", seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((m) => m.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((mutant) => mutant.id)).toEqual([]);
}, 240_000);
