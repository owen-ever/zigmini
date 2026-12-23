import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { COPY, MUTATION_OPERATORS, MUTATION_REGIONS, SOURCE } from "../unit/turn-stats-extension.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/turn-stats-extension.guards.ts"), copy: COPY, timeoutMs: 2000 };
const EQUIVALENT: Record<string, string> = {
	[`${SOURCE}#relational-flip#0#if (elapsed > 0) run.assistantMs += elapsed;`]:
		"elapsed >= 0 only adds an elapsed of exactly 0, and adding 0 leaves assistantMs unchanged; negative and NaN still stay out.",
};

test("gateway turn statistics guards kill a bounded fresh sample of extension source mutations", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	if (!Number.isInteger(seed) || !Number.isInteger(count) || count < 1 || count > 40) throw new Error("invalid_turn_stats_extension_mutation_bounds");
	const all = enumerateMutants(MUTATION_REGIONS, MUTATION_OPERATORS);
	const stale = Object.keys(EQUIVALENT).filter((id) => !all.some((mutant) => mutant.id === id));
	if (stale.length > 0) throw new Error(`equivalent_mutants_without_candidate:${stale.join(",")}`);
	const candidates = all.filter((mutant) => !(mutant.id in EQUIVALENT));
	const sourceSha256 = createHash("sha256").update(readFileSync(join(ROOT, SOURCE))).digest("hex");
	const sample = sampleMutants(candidates, seed, count);
	const first = sample[0];
	if (!first) throw new Error("turn_stats_extension_mutation_candidates_empty");
	await runControl(first, SPEC);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const results = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`turn_stats_extension_mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/bug457-turn-stats-e9b1f4d2/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `turn-stats-extension-seed${seed}.json`),
		`${JSON.stringify({ seed, count, sourceSha256, candidates: candidates.length, excluded: EQUIVALENT, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 150_000);
