import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-isolation-t03.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// One suite: the todo 3 fail-closed binding and continuation steps of src/agent/tool-delivery.ts, the origin, target and admission
// records of src/agent/tool-permissions.ts, the request route's origin in src/hub.ts and the bridge's signed input in
// host/omo-bridge/agent-tool-request.ts, killed by GUARDS of agent-isolation-t03.guards.ts.
// The t03 engine patch (agent-session.js, connection-handler.js) needs a full engine clone per mutant; its contract is
// test/contract/agent-tool-origin.contract.inproc.ts.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-isolation-t03.guards.ts"), guards: ["GUARDS"], copy: ["src", "host/omo-bridge"], timeoutMs: 30_000 };
const COUNT = 16;

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("agent isolation todo 3 guards kill a seeded sample of code mutants of the input binding, the continuation admission and the request origin", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const budgetMs = 270_000;
	const started = performance.now();
	const candidates = enumerateMutants(MUTATION_REGIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? COUNT));
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_isolation_t03_mutation_sample_empty");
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-isolation-t03-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent isolation todo 3: src/agent/tool-delivery.ts (fail-closed binding, continuation, resume answer), src/agent/tool-permissions.ts (request key, delivery target binding, origin binding, admission record), src/hub.ts (request origin), host/omo-bridge/agent-tool-request.ts (signed native input)",
		seed, candidates: candidates.length, sample: sample.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
