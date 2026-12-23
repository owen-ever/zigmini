import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-tool-continuation-action.guards.ts";

// Local only (bun run test:mutation agent-tool-continuation-action, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const STATE_FLIP: MutationOperator = {
	name: "continuation-literal-flip",
	pattern: /'queued'|'continued'|'started'|'outcome_unknown'|'superseded'|'agent_tool_action'|'pending'|'suspended'|"resumed"|"duplicate"|"outcome_unknown"|"zgw_aside"/g,
	replace: (m) => ({ "'queued'": "'continued'", "'continued'": "'queued'", "'started'": "'ready'", "'outcome_unknown'": "'failed'", "'superseded'": "'cancelled'",
		"'agent_tool_action'": "'agent_tool_grant'", "'pending'": "'granted'", "'suspended'": "'revoked'", "\"resumed\"": "\"stored\"", "\"duplicate\"": "\"stored\"",
		"\"outcome_unknown\"": "\"cancelled\"", "\"zgw_aside\"": "\"webfetch\"" })[m]!,
};
const CALL_DROP: MutationOperator = {
	name: "call-drop", pattern: /deps\.(?:ledger\.continued|review\?\.)\(|this\.toolPermissions\.markOutcomeUnknown\(/g,
	replace: () => "void (",
};

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-tool-continuation-action.guards.ts"), copy: ["src", "host/omo-bridge"] };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
// The two former entries (host/omo-bridge/agent-aside.ts prepareAction and the hub action route) named code that tool-unit
// permissions removed (work 72f919fe); they matched no candidate any more and were dropped with that code.
const EQUIVALENT: Record<string, string> = {};

test("294 B1 and tool-unit guard tests kill a seeded sample of code mutants (restart continuation delivery, outcome review, grant normalization)", async () => {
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-tool-continuation-action-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "294 gate B1 and tool-unit permissions (src/agent/tool-permissions.ts readyInvocations/staleStarted/continued/markOutcomeUnknown/normalizeToolUnit/grantOperations/answer, src/store.ts reviewAgentToolOutcome, src/agent/tool-delivery.ts deliverer continuation/review, src/hub.ts agentSessionPreset)",
		seed, count, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 260_000);
