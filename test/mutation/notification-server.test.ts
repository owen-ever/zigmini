import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/notification-server.guards.ts";
import { MUTATION_REGIONS as HISTORY_REGIONS } from "../unit/notification-history.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/notification-server.guards.ts") };
const HISTORY_SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/notification-history.guards.ts") };
const BASELINE_PROJECTION: MutationOperator = {
	name: "baseline-projection-inversion", pattern: /(?<=visit\()baseline(?= \?)/g, replace: () => "!baseline",
};

test("server notification guards kill a bounded fresh seeded code mutation sample", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants([...MUTATION_REGIONS, ...HISTORY_REGIONS], [BASELINE_PROJECTION]);
	const sample = sampleMutants(candidates, seed, 16);
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	const started = performance.now();
	await runControl(first, SPEC);
	await runControl(first, HISTORY_SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 90_000)) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		const history = mutant.file !== "src/reply-notifications.ts" && mutant.file !== "src/store.ts";
		const result = await runMutant(mutant, history ? HISTORY_SPEC : SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `notification-server-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "notification-server", seed, candidates: candidates.length, results, survivors: survivors.map((m) => m.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors.map((mutant) => mutant.id)).toEqual([]);
}, 120_000);
