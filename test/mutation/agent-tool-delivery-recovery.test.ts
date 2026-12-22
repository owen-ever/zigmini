import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-tool-delivery-recovery.guards.ts";

// Local only (bun run test:mutation agent-tool-delivery-recovery, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const STATE_FLIP: MutationOperator = {
	name: "recovery-literal-flip",
	pattern: /"cancelled"|"reserved"|"ready"|"started"|'ready'|'reserved'/g,
	replace: (m) => ({ "\"cancelled\"": "\"ready\"", "\"reserved\"": "\"ready\"", "\"ready\"": "\"reserved\"", "\"started\"": "\"reserved\"",
		"'ready'": "'reserved'", "'reserved'": "'started'" })[m]!,
};
const SET_FLIP: MutationOperator = {
	name: "live-set-flip", pattern: /\.liveGenerations\.(?:has|add)\(/g,
	replace: (m) => (m.endsWith("has(") ? ".liveGenerations.delete(" : ".liveGenerations.has("),
};
const PUBLISH_DROP: MutationOperator = { name: "publish-drop", pattern: /deps\.policyChanged\?\.\(/g, replace: () => "void (" };

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-tool-delivery-recovery.guards.ts"), copy: ["src", "host/omo-bridge"] };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("294 delivery recovery guard tests kill a seeded sample of code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 200_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [STATE_FLIP, SET_FLIP, PUBLISH_DROP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_tool_delivery_recovery_mutation_sample_empty");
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-tool-delivery-recovery-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "294 delivery fixes (src/agent/tool-permissions.ts reserve/readyInvocations/start cancelled-first/revoke route events, src/agent/tool-delivery.ts deliverGrantedOperation ACK race)",
		seed, count, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 260_000);
