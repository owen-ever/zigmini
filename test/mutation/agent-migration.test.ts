import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-migration.guards.ts";

const EQUIVALENT: Readonly<Record<string, string>> = {
	["src/store.ts#statement-deletion#0#if (!conv) throw new Error(`conversation_create_failed:${id}`);"]:
		"After INSERT OR IGNORE succeeds for a non-null id, getConversation must find that id. Removing this unreachable check cannot change any supported input's behavior.",
};

test("bug 261 guards kill a fresh seeded sample of migration mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const all = enumerateMutants(MUTATION_REGIONS, [
		{ name: "sql-null-flip", pattern: /agent_id IS NULL|persona_id IS NOT NULL/g,
			replace: (match) => match === "agent_id IS NULL" ? "agent_id IS NOT NULL" : "persona_id IS NULL" },
		{ name: "sql-owner-flip", pattern: /WHERE agent_id = \?/g, replace: () => "WHERE agent_id != ?" },
		{ name: "hook-deletion", pattern: /migrateLegacyAgentFiles\(this.root\);/g, replace: () => "" },
	]);
	const candidates = all.filter((mutant) => !(mutant.id in EQUIVALENT));
	expect(Object.keys(EQUIVALENT).filter((id) => !all.some((mutant) => mutant.id === id))).toEqual([]);
	const focused = candidates.filter((mutant) => mutant.operator.startsWith("sql-") || mutant.operator === "hook-deletion");
	const sample = [...focused, ...sampleMutants(candidates.filter((mutant) => !focused.includes(mutant)), seed, 16)];
	const spec = { module: join(import.meta.dir, "../unit/agent-migration.guards.ts") };
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const first = sample[0];
	if (!first) throw new Error("migration_mutation_candidates_missing");
	await runControl(first, spec);
	const results: MutantResult[] = [];
	for (const mutant of sample) results.push(await runMutant(mutant, spec));
	const survivors = results.filter((result) => result.killedBy === null);
	console.log(`AGENT_MIGRATION_MUTATION_JSON ${JSON.stringify({ seed, killed: results.length - survivors.length, total: results.length, equivalent: EQUIVALENT, survivors, results })}`);
	expect(survivors.map((result) => result.id)).toEqual([]);
}, 180_000);
