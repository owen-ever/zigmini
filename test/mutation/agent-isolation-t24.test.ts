import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-isolation-t24.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Mutants change one line of todo 24: the knowledge lock's incarnation and kernel-lock evidence (agent-control.ts, file-core.ts), the
// Store's keep rule for collaboration files, the leftover classification and identity-checked move (artifacts.ts), and the collector.

const SPEC = { module: join(import.meta.dir, "../unit/agent-isolation-t24.guards.ts"), copy: ["src", "host/omo-bridge"], timeoutMs: 60_000 };
/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};
const BUDGET_MS = Number(process.env.ZGW_MUTATION_BUDGET_MS ?? 270_000);

test("agent isolation todo 24 guards kill a seeded sample of code mutants of the lock ownership and leftover cleanup", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const started = performance.now();
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 16));
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_isolation_t24_mutation_sample_empty");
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t24-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent isolation todo 24: agent-control.ts KnowledgeLock; file-core.ts kernel lock, publish exact check, identity-checked move; store.ts keep rule; artifacts.ts cleanup classification and move; housekeeping collector",
		seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, BUDGET_MS + 30_000);
