import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS, type Modules } from "../unit/forced-rotation.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/hub.ts#boolean-flip#0#return forced ? this.rotationBlockers(conv, false).some((blocker) => blocker.kind === \"main_turn\") : this.rotationBlocked(conv);":
		"The inbox flag only adds decision blockers; the forced check reads main_turn blockers alone.",
	"src/store.ts#relational-flip#0#WHERE e.conv = ? AND e.type = 'turn.completed' AND e.seq > ? AND carried.value = ?`,":
		"The input seq belongs to its main.input event, so no turn.completed event has that seq.",
	"src/store.ts#relational-flip#0#\"SELECT COUNT(*) AS n FROM events WHERE conv = ? AND seq > ? AND type = 'session.compaction' AND json_extract(data, '$.status') = 'completed'\",":
		"The boundary seq is a session.rotated event (or 0), never a session.compaction event.",
	"src/store.ts#number-shift#0#).get(conv, afterSeq)?.n ?? 0;": "COUNT(*) always returns one row, so the fallback never runs.",
	"src/store.ts#number-shift#0#).get(conv, inputSeq, inputSeq)?.n ?? 0;": "COUNT(*) always returns one row, so the fallback never runs.",
};

test("bug 72 follow-up guard tests kill a seeded sample of code mutants of the input release and the forced rotation", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 150_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const load = async (src: string): Promise<Modules> => ({
		store: await import(join(src, "store.ts")),
		hub: await import(join(src, "hub.ts")),
		approvals: await import(join(src, "approvals.ts")),
		decisions: await import(join(src, "decisions.ts")),
	}) as Modules;
	const started = performance.now();
	const control = await runMutant({ ...sample[0]!, id: "control", after: sample[0]!.before }, load, GUARDS);
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, load, GUARDS);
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
