import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/forced-rotation.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/forced-rotation.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/store.ts#number-shift#0#`SELECT COUNT(*) AS n FROM (SELECT 1 FROM events AS e, json_each(e.data, '$.pending_input_seqs') AS carried":
		"The outer query counts the rows of the inner one; the constant those rows hold is never read.",
	"src/hub.ts#boolean-flip#0#return forced ? this.rotationBlockers(conv, false).some((blocker) => blocker.kind === \"main_turn\") : this.rotationBlocked(conv);":
		"The inbox flag only adds decision blockers; the forced check reads main_turn blockers alone.",
	"src/store.ts#relational-flip#0#WHERE e.conv = ? AND e.type = 'turn.completed' AND e.seq > ? AND carried.value = ? LIMIT ?)`,":
		"The input seq belongs to its main.input event, so no turn.completed event has that seq.",
	"src/store.ts#relational-flip#0#\"SELECT COUNT(*) AS n FROM events WHERE conv = ? AND seq > ? AND type = 'session.compaction' AND json_extract(data, '$.status') = 'completed'\",":
		"The boundary seq is a session.rotated event (or 0), never a session.compaction event.",
	"src/store.ts#number-shift#0#).get(conv, afterSeq)?.n ?? 0;": "COUNT(*) always returns one row, so the fallback never runs.",
	"src/store.ts#number-shift#0#).get(conv, inputSeq, inputSeq, turns)?.n ?? 0;": "COUNT(*) always returns one row, so the fallback never runs.",
};

test("bug 72 follow-up guard tests kill a seeded sample of code mutants of the input release and the forced rotation", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 150_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-forced-rotation-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 72 follow-up: unconsumed input release and forced rotation (src/hub.ts, src/store.ts, src/decisions.ts)", seed, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 210_000);
