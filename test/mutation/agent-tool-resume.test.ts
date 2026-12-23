import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-tool-resume.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const STATE_FLIP: MutationOperator = {
	name: "delivery-literal-flip",
	pattern: /"blocked"|"active"|"started"|"succeeded"|"cancelled"|"deny"|"hold"/g,
	replace: (m) => ({ "\"blocked\"": "\"open\"", "\"active\"": "\"revoked\"", "\"started\"": "\"ready\"", "\"succeeded\"": "\"failed\"",
		"\"cancelled\"": "\"started\"", "\"deny\"": "\"hold\"", "\"hold\"": "\"deny\"" })[m]!,
};

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-tool-resume.guards.ts"), copy: ["src", "host/omo-bridge"] };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	// agent_tool_session_policy.executor_generation is written by the ACK upsert but read by no code path (start reads applied_revision only).
	"src/agent/tool-permissions.ts#number-shift#0#VALUES (?, ?, ?, 0, ?, ?, 'applied') ON CONFLICT(durable_session_id) DO UPDATE SET agent_id = excluded.agent_id, incarnation = excluded.incarnation,": "write-only column value: executor_generation in agent_tool_session_policy is never read",
	// The removed "!" is a TypeScript non-null assertion, not a logical not: Bun strips it, so the whole file transpiles to the
	// same JavaScript bytes (Bun.Transpiler, checked in .omo/evidence/improvement-477/mutation/final-survivors.md).
	"src/agent/tool-delivery.ts#negation-removal#0#...(ledger.activatePolicy ? { policyActive: (ack: PolicyAck) => { ledger.activatePolicy!(target.durableSessionId, target.agentId,": "type-only: removes the non-null assertion of ledger.activatePolicy!(...); the emitted JavaScript is byte-identical",
};

test("agent tool resume guard tests kill a seeded sample of code mutants of granted operation delivery", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 120_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [STATE_FLIP, RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_tool_resume_mutation_sample_empty");
	const started = performance.now();
	await runControl(first, SPEC);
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-tool-resume-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "294 item 5 granted operation delivery (src/agent/tool-delivery.ts)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "\u0000", "~")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 200_000);
