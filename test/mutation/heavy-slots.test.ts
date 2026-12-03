import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/heavy-slots.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/heavy-slots.guards.ts"), copy: ["src/heavy-slots.ts"] };

test("improvement 371 guards kill a bounded seeded sample of heavy slot boundary mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	// Sample boundary decisions, rather than generated type-invalid mutations of nullable return values.
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]).filter(({ operator, before }) =>
		(operator === "relational-flip" && before.includes("chars.length > 80")) ||
		(operator === "equality-flip" && /flag === "--"|v !== 1|time\.toISOString\(\) !== startedAt|basename\(session\) !== session|info\?\.kind === kind|key === this\.key/.test(before)) ||
		(operator === "negation-removal" && /!alive\(pid\)|!waiting\.has\(exclusive\)/.test(before)) ||
		(operator === "logical-flip" && before.includes("|| a.pid - b.pid")));
	const sample = sampleMutants(candidates, seed, 8);
	const first = sample[0];
	if (!first) throw new Error("heavy_slots_mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > 60_000) throw new Error(`heavy_slots_mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `heavy-slots-seed${seed}.json`), JSON.stringify({ seed, ms, results, survivors }, null, 2) + "\n");
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	expect(survivors).toEqual([]);
}, 90_000);
