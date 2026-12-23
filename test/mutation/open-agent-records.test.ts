import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/open-agent-records.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

/** SQL-level mutants of the lookups of the second part of bug 733; the shared operators only see TypeScript, and these lines are SQL. */
const SWAPS: Record<string, string> = {
	"requester_conv=?1 AND state": "target_conv=?1 AND state", "target_conv=?1 AND state IN": "requester_conv=?1 AND state IN", "AND state='queued' AND quiesced=0": "AND state='rejected' AND quiesced=0",
	"quiesced=0 AND state NOT IN": "quiesced=1 AND state NOT IN", "state<>'unknown' AND ": "", "(created_at,id)<(?2,?3)": "(created_at,id)<=(?2,?3)", "UNION SELECT": "UNION ALL SELECT",
	"ORDER BY created_at DESC,id DESC": "ORDER BY created_at,id", "'pending','processing','unconfirmed'": "'pending','processing'", "IN ('message','answer')": "IN ('message')",
	"ORDER BY seq DESC LIMIT ?4)": "ORDER BY seq LIMIT ?4)", "seq < ?3": "seq <= ?3", "r.collaboration_request_id IS NULL": "r.id IS NOT NULL", "IN ('ready','reserved','succeeded','failed')": "IN ('ready','reserved','succeeded')",
	"i.state = 'started' AND ": "", "ORDER BY i.rowid": "ORDER BY i.id", "id>? AND": "id>=? AND", "error_code IS NULL": "error_code IS NOT NULL", "NOT EXISTS (SELECT 1 FROM attachment_tombstones": "EXISTS (SELECT 1 FROM attachment_tombstones",
	"t.trashed_at IS NULL": "t.id IS NULL", "ORDER BY a.rowid": "ORDER BY a.id",
};
const SQL_LOOKUP: MutationOperator = {
	name: "sql-lookup",
	pattern: new RegExp(Object.keys(SWAPS).sort((a, b) => b.length - a.length).map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g"),
	replace: (m) => SWAPS[m]!,
};

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/open-agent-records.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("bug 733 guard tests kill a seeded sample of code mutants of the lookups of open agent, attachment and held records", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
	const budgetMs = 200_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [SQL_LOOKUP]).filter((mutant) => !(mutant.id in EQUIVALENT));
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-open-agent-records-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 733 lookups of open agent, attachment and held records", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(candidates.length).toBeGreaterThanOrEqual(12);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 260_000);
