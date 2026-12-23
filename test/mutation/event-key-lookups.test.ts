import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/event-key-lookups.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

/** SQL-level mutants of the bug 702 lookups and their indexes; the shared operators only see TypeScript, and these lines are SQL. */
const SWAPS: Record<string, string> = {
	"CROSS JOIN": "JOIN", "=+g.message_seq": "=g.message_seq", "=+e.seq": "=e.seq", "e.conv=g.conv_id": "e.conv=e.conv",
	"settled.conv=e.conv": "settled.conv=settled.conv", "NOT EXISTS (SELECT 1 FROM events settled": "EXISTS (SELECT 1 FROM events settled",
	"('main.input.ack','main.input.handled')": "('main.input.ack')", "'$.input_ref.message_seq'": "'$.input_ref.messageSeq'", "'$.input_seq'": "'$.inputSeq'",
	"'$.artifactId'": "'$.artifact'", "cancelled = 0": "cancelled = 1", "a.device_id = ?": "a.device_id <> ?", "ORDER BY n.rowid": "ORDER BY n.id",
	"ORDER BY seq DESC": "ORDER BY seq", "(cancelled, id) WHERE data IS NOT NULL": "(cancelled, id) WHERE data IS NULL",
};
const SQL_LOOKUP: MutationOperator = {
	name: "sql-lookup",
	pattern: new RegExp(Object.keys(SWAPS).sort((a, b) => b.length - a.length).map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g"),
	replace: (m) => SWAPS[m]!,
};
const SQL_DROP: MutationOperator = {
	name: "sql-index-drop", pattern: /^\t*CREATE INDEX IF NOT EXISTS (?:main_input_message|main_input_settled|reply_notifications_real) .*$/g, replace: () => "",
};

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/event-key-lookups.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("bug 702 guard tests kill a seeded sample of code mutants of the keyed lookups", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
	const budgetMs = 200_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [SQL_LOOKUP, SQL_DROP]).filter((mutant) => !(mutant.id in EQUIVALENT));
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-event-key-lookups-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 702 keyed lookups (src/attachments/store.ts busy, src/store.ts indexes and lookups, attachment-cleanup judge)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(candidates.length).toBeGreaterThanOrEqual(12);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 260_000);
