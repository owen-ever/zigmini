import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type Mutant, type MutantResult, type MutationOperator, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { GUARD_SETS, MUTATION_REGIONS } from "../unit/scheduled-runs.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const MODULE = join(import.meta.dir, "../unit/scheduled-runs.guards.ts");
/** Script guards wait on real short processes (about 1 s per set); a mutant that hangs ends at this limit as a timeout kill. */
const TIMEOUT_MS = 30_000;

/** The SQL state filters of the scheduled-run queries; the default operators do not touch single-quoted SQL literals. */
const SQL_STATE_SWAP: MutationOperator = {
	name: "sql-state-swap", pattern: /'(?:timer|manual|running|started|skipped_overlap|skipped_empty)'/g,
	replace: (m) => ({ "'timer'": "'manual'", "'manual'": "'timer'", "'running'": "'started'", "'started'": "'running'",
		"'skipped_overlap'": "'skipped_empty'", "'skipped_empty'": "'skipped_overlap'" })[m]!,
};

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/schedule/run-time.ts#statement-deletion#0#if (!DATE.test(date)) return false;":
		"the next line accepts a date only when new Date(ms).toISOString().slice(0, 10) === date, and that string is always four digits, '-', two digits, '-', two digits, which is exactly DATE; so every date the shape check refuses is refused there too",
	"src/schedule/run-time.ts#logical-flip#2#if (typeof input !== \"object\" || input === null || !(\"kind\" in input) || !(\"time\" in input)) return invalid;":
		"an object without time reaches the time check with undefined and returns invalid; an object without kind reaches the switch default and returns invalid; so requiring both to be missing returns invalid for the same inputs",
	"src/schedule/script-runner.ts#statement-deletion#0#if (typeof first === \"string\") return { kind: \"failed\", reason: `script_kill:${first}` };":
		"groupAlive resolves only with the truthy signal error that ending.done resolved with, after end() set ending; without the line the result awaits that same ending.done and returns the same script_kill reason",
	"src/schedule/script-runner.ts#relational-flip#0#if (Date.now() >= deadline) return false;":
		"at most one more 10 ms poll at the deadline millisecond; the group check and the result are the same",
	"src/schedule/script-runner.ts#relational-flip#0#if (size < cap) {":
		"at size === cap the kept part is chunk.subarray(0, 0), empty, so nothing is added and size stays",
	"src/schedule/script-runner.ts#statement-deletion#0#return undefined;":
		"the try block's last statement; without it the function falls off the end and returns undefined too",
	"src/store.ts#statement-deletion#0#if (!this.insertOccurrence(occurrence)) throw new Error(`scheduled occurrence not written: ${occurrence.scheduleId}@${occurrence.dueAt}`);":
		"insertOccurrence returns false only on a primary key conflict, and the same immediate transaction checked the key has no row; CHECK and NOT NULL violations throw from SQLite, not here",
};

function specFor(file: string): GuardSpec {
	const set = GUARD_SETS[file];
	if (!set) throw new Error(`mutation_guard_set_missing:${file}`);
	return { module: MODULE, guards: [set], timeoutMs: TIMEOUT_MS };
}

test("improvement 477 guards kill a fresh seeded sample of scheduled-run code mutants (time math, script runner, store)", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 24);
	const all = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, SQL_STATE_SWAP]);
	const stale = Object.keys(EQUIVALENT).filter((id) => !all.some((mutant) => mutant.id === id));
	const candidates = all.filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	expect(stale).toEqual([]);
	const budgetMs = Math.max(120_000, sample.length * 8_000);
	const started = performance.now();
	const controlled = new Map<string, Mutant>();
	for (const mutant of sample) if (!controlled.has(mutant.file)) controlled.set(mutant.file, mutant);
	for (const [file, mutant] of controlled) await runControl(mutant, specFor(file));
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, specFor(mutant.file));
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), verdict: result.verdict, killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} survivors=${survivors.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/improvement-477/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-scheduled-runs-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "improvement 477 scheduled runs (src/schedule/run-time.ts, src/schedule/script-runner.ts, src/store.ts scheduled-run functions)",
		seed, count, candidates: candidates.length, excluded: EQUIVALENT, ms, killed: results.length - survivors.length, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "\u0000", "~")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 3_600_000);
