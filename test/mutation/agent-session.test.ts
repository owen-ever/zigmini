import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS as GUARD_REGIONS } from "../unit/agent-session.guards.ts";

const MUTATION_REGIONS = [
	...GUARD_REGIONS,
	{ file: "src/hub.ts", anchor: "const resumed = existsSync(sessionPath);", lines: 1 },
	{ file: "src/hub.ts", anchor: "hasSession(conv: string)", lines: 3 },
];

test("agent session guards kill a fresh seeded sample", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const all = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]);
	// These are different event types with globally unique sequences, so equality cannot occur.
	const equivalent = all.filter(mutant => mutant.operator === "relational-flip" && mutant.before.includes("applied.seq >"));
	const excluded = Object.fromEntries(equivalent.map(mutant => [mutant.id, "agent.applied and session.rotated cannot share an event sequence"]));
	const candidates = all.filter(mutant => !Object.hasOwn(excluded, mutant.id));
	const sample = sampleMutants(candidates, seed, 16);
	const spec = { module: join(import.meta.dir, "../unit/agent-session.guards.ts") };
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${equivalent.length}`);
	const first = sample[0];
	if (!first) throw new Error("mutation_sample_empty");
	await runControl(first, spec);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (performance.now() - started > 120_000) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		results.push(await runMutant(mutant, spec));
	}
	const survivors = results.filter(result => result.killedBy === null);
	console.log(`AGENT_SESSION_MUTATION_JSON ${JSON.stringify({ seed, killed: results.length - survivors.length, survived: survivors.length, excluded, results })}`);
	expect(survivors.map(result => result.id)).toEqual([]);
}, 180_000);
