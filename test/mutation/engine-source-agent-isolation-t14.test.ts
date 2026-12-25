import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_OPERATORS, MUTATION_REGIONS } from "../engine-source/agent-isolation-t14.guards.ts";

// Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run. Each mutant rewrites one added line of the senpi part
// of the agent-isolation-t14 patch (the child authority); the guards replay the mutated patch on the upstream source and run it.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../engine-source/agent-isolation-t14.guards.ts"),
	guards: ["BEHAVIOR_GUARDS"],
	copy: ["src/engine/apply-patch.ts", "host/omo-check/source"],
	timeoutMs: 120_000,
};
const SENTINELS = 8;
/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"host/omo-check/source/senpi/agent-isolation-t14.patch#logical-flip#0#+\tif (isRecord(decision) && (decision.action === \"allow\" || decision.action === \"deny\"))":
		"authorityResource is only asked about link.held, which setLinkSnapshot always makes with createPolicyPermissionAuthority. The checkResource of that authority is " +
		"resourceDecision, which returns nothing but an allow or a deny record, so both sides of the changed && are true for every decision. An authority with other " +
		"answers never gets here: only a policy crosses the channel as data, and in the parent's process checkExternalToolResource asks it.",
};

const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
const all = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS);
const candidates = all.filter((mutant) => !(mutant.id in EQUIVALENT));
const sample = sampleMutants(candidates, seed, SENTINELS);
const results: Omit<MutantResult, "before" | "after">[] = [];

beforeAll(async () => {
	expect(Object.keys(EQUIVALENT).filter((id) => !all.some((mutant) => mutant.id === id))).toEqual([]);
	const first = sample[0];
	if (!first || sample.length < SENTINELS) throw new Error("engine_source_agent_isolation_t14_mutation_sample_incomplete");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
}, 180_000);

afterAll(() => {
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR;
	if (directory) {
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, `engine-source-agent-isolation-t14-seed${seed}.json`),
			`${JSON.stringify({ seed, candidates: candidates.map((mutant) => mutant.id), excluded: EQUIVALENT, results, survivors }, null, 2)}\n`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
});

// ZGW_MUTATION_SLICE=1/1 returns every candidate (a full sweep); each gets its own sentinel test.
const tests = Math.max(SENTINELS, sample.length);
for (let index = 0; index < tests; index++) {
	test(`engine source agent-isolation-t14 sentinel ${index + 1}/${tests} kills a seeded mutant of the child authority`, async () => {
		const mutant = sample[index];
		if (!mutant) throw new Error("engine_source_agent_isolation_t14_mutation_sample_empty");
		const { before: _before, after: _after, ...result } = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
		expect(result.killedBy).not.toBeNull();
	}, 600_000);
}
