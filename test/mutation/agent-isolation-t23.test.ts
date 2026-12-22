import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-isolation-t23.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Mutants change one line of todo 23's dispatcher binding: the 294 outcome re-read (D1), the final publish authority check (D3), Q1's
// park-then-resume and its definite refusals, and Q2's stage continuation (Store dispatcher, owner-turn queue, admission and keep rule).

const SPEC = { module: join(import.meta.dir, "../unit/agent-isolation-t23.guards.ts"), guards: ["GUARDS", "Q1_GUARDS", "Q2_GUARDS"], copy: ["src", "host/omo-bridge"], timeoutMs: 60_000 };
/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};
const BUDGET_MS = Number(process.env.ZGW_MUTATION_BUDGET_MS ?? 270_000);

test("agent isolation todo 23 guards kill a seeded sample of code mutants of the dispatcher binding", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const started = performance.now();
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 16));
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_isolation_t23_mutation_sample_empty");
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, BUDGET_MS)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t23-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent isolation todo 23: src/store.ts 294 outcome re-read, final publish authority, Q1 park/resume, Q2 stage continuation; collaboration-admission.ts; hub.ts definite refusals",
		seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, BUDGET_MS + 30_000);
