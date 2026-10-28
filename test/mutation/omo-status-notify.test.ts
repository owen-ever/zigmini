import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/omo-status-notify.guards.ts";

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/omo-status-notify.guards.ts"),
	copy: ["src/omo"], timeoutMs: 10_000,
};

test("notify event delivery sentinel kills a bounded seeded source mutant", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [{
		name: "event-suppression", pattern: /this\.handlers\.onEvent\(record as OmoEvent\);/g,
		replace: (call) => `if (false) ${call}`,
	}]);
	const sample = sampleMutants(candidates, seed, 1).slice(0, 1);
	const mutant = sample[0];
	if (!mutant) throw new Error("notify_mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	expect(candidates.length).toBe(2);
	const control = await runControl(mutant, SPEC);
	const result = await runMutant(mutant, SPEC);
	console.log(`MUTANT ${JSON.stringify(result)}`);
	const survivors = result.killedBy === null ? [result.id] : [];
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `omo-status-notify-seed${seed}.json`),
		JSON.stringify({ seed, candidates, excluded: {}, control, results: [result], survivors }, null, 2) + "\n");
	console.log(`MUTATION_RESULT seed=${seed} killed=${survivors.length === 0 ? 1 : 0}/1`);
	expect(survivors).toEqual([]);
}, 30_000);
