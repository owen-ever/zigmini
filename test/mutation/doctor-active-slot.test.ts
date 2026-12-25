import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutationOperator, NUMBER_SHIFT, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/doctor-active-slot.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/doctor-active-slot.guards.ts") };

/** Bug 735: the ways the bridge port can come from the wrong place. */
const OPERATORS: readonly MutationOperator[] = [
	{ name: "slot-record-ignored", pattern: /bridgeAgents\(deps, ctx\)\[0\]\?\.record\?\.port \?\? /g, replace: () => "" },
	{ name: "last-slot-record", pattern: /\[0\]/g, replace: () => ".at(-1)" },
	{ name: "nullish-to-and", pattern: / \?\? /g, replace: () => " && " },
	{ name: "fallback-port-lost", pattern: /ctx\.paths\.ports\.bridge/g, replace: () => "0" },
	NUMBER_SHIFT,
];

test("bug 735 guard tests kill every code mutant of the bridge port zigmini doctor checks", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, OPERATORS);
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? candidates.length));
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	await runControl(sample[0]!, SPEC);
	const survivors: string[] = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, SPEC);
		if (result.killedBy === null) survivors.push(result.id);
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	console.log(`MUTATION_RESULT seed=${seed} killed=${sample.length - survivors.length}/${sample.length}`);
	expect(survivors).toEqual([]);
}, 300_000);
