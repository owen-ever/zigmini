import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-tool-continuation-action.guards.ts";

// Local only (bun run test:mutation agent-tool-continuation-action, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const STATE_FLIP: MutationOperator = {
	name: "continuation-literal-flip",
	pattern: /'queued'|'continued'|'unused'|'consumed'|'started'|'outcome_unknown'|"resumed"|"duplicate"|"outcome_unknown"|"agent_tool_action"|"click"|"fill"/g,
	replace: (m) => ({ "'queued'": "'continued'", "'continued'": "'queued'", "'unused'": "'consumed'", "'consumed'": "'unused'", "'started'": "'ready'",
		"'outcome_unknown'": "'failed'", "\"resumed\"": "\"stored\"", "\"duplicate\"": "\"stored\"", "\"outcome_unknown\"": "\"cancelled\"",
		"\"agent_tool_action\"": "\"agent_tool_grant\"", "\"click\"": "\"read\"", "\"fill\"": "\"read\"" })[m]!,
};
const CALL_DROP: MutationOperator = {
	name: "call-drop", pattern: /deps\.(?:ledger\.continued|review\?\.)\(|this\.toolPermissions\.markOutcomeUnknown\(/g,
	replace: () => "void (",
};

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-tool-continuation-action.guards.ts"), copy: ["src", "host/omo-bridge"] };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	// parseAsideRequest refuses only with invalid_input; without this line the refused shape has no operation, so the next line returns the same { ok: false, refused: "invalid_input" }.
	"host/omo-bridge/agent-aside.ts#statement-deletion#0#if (\"refused\" in request) return { ok: false, refused: request.refused };": "same result: the operation check that follows returns the identical invalid_input refusal",
	// Without a user message lastSeq is not a positive integer; proposal() refuses the same input with tool_request_invalid before any write.
	"src/hub.ts#statement-deletion#0#if (!agentToolInt(originInputSeq)) throw new AgentToolPermissionError(\"tool_request_invalid\");": "same 400 tool_request_invalid and no row: proposal() validates originInputSeq >= 1 in the same transaction",
};

test("294 B1/B2 guard tests kill a seeded sample of code mutants (restart continuation delivery, outcome review, action tickets)", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 200_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [STATE_FLIP, CALL_DROP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_tool_continuation_action_mutation_sample_empty");
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-tool-continuation-action-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "294 gate B1/B2 (src/agent/tool-permissions.ts readyInvocations/staleStarted/continued/markOutcomeUnknown/action tickets, src/store.ts createAgentToolAction/reviewAgentToolOutcome, src/agent/tool-delivery.ts deliverer continuation/review/action carry, src/hub.ts action route, host/omo-bridge/agent-aside.ts prepareAction)",
		seed, count, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 260_000);
