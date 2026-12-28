import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_OPERATORS, MUTATION_REGIONS } from "../engine-source/agent-isolation-t13.guards.ts";

// Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run. Each mutant rewrites one added line of the
// agent-isolation-t13 patch (terminal handle ownership, agent isolation todo 13) in dispatch.ts; the guards replay the mutated patch
// on the upstream source and run it.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../engine-source/agent-isolation-t13.guards.ts"),
	guards: ["BEHAVIOR_GUARDS"],
	copy: ["src/engine/apply-patch.ts", "host/omo-check/source"],
	timeoutMs: 30_000,
};
const SENTINELS = 4;
/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"host/omo-check/source/senpi/agent-isolation-t13.patch#boolean-flip#0#+\t\tsignal?.addEventListener(\"abort\", onAbort, { once: true });":
		"An AbortSignal fires abort once. A second call of onAbort would do nothing either: its waiter is already deleted and its promise already rejected.",
	"host/omo-check/source/senpi/agent-isolation-t13.patch#logical-flip#0#+\tif (target.kind === \"id\" && target.id !== undefined) {":
		"Both callers (createRpcMonitor and restoreRefusal) pass what parseRpcTarget made. Its \"id\" target always has an id, and its children, all, task and remote " +
		"targets have no id field, so both sides of the changed && are true together or false together for every target.",
};

const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
const all = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS);
const candidates = all.filter((mutant) => !(mutant.id in EQUIVALENT));
const sample = sampleMutants(candidates, seed, SENTINELS);
const results: Omit<MutantResult, "before" | "after">[] = [];

beforeAll(async () => {
	expect(Object.keys(EQUIVALENT).filter((id) => !all.some((mutant) => mutant.id === id))).toEqual([]);
	const first = sample[0];
	if (!first || sample.length < SENTINELS) throw new Error("engine_source_agent_isolation_t13_mutation_sample_incomplete");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
}, 60_000);

afterAll(() => {
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `engine-source-agent-isolation-t13-seed${seed}.json`),
			`${JSON.stringify({ seed, candidates: candidates.map((mutant) => mutant.id), excluded: EQUIVALENT, results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
});

// ZGW_MUTATION_SLICE=1/1 returns every candidate (a full sweep); each gets its own sentinel test.
const tests = Math.max(SENTINELS, sample.length);
for (let index = 0; index < tests; index++) {
	test(`engine source agent-isolation-t13 sentinel ${index + 1}/${tests} kills a seeded mutant of the terminal handle ownership`, async () => {
		const mutant = sample[index];
		if (!mutant) throw new Error("engine_source_agent_isolation_t13_mutation_sample_empty");
		const { before: _before, after: _after, ...result } = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
		expect(result.killedBy).not.toBeNull();
	}, 60_000);
}
