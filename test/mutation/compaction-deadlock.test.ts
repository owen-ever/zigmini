import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/compaction-deadlock.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/compaction-deadlock.guards.ts") };

const EQUIVALENT: Record<string, string> = {};

test("bug 224 guards kill a fresh seeded sample of compaction deadlock mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		{ name: "prompt-admission-bypass", pattern: /rt\.admitting \+= 1;/g, replace: () => "rt.admitting += 0;" },
		{ name: "retired-admission-release-bypass", pattern: /for \(const release of rt\.promptAdmissions\) release\(\);/g, replace: () => "" },
		{ name: "refusal-command-change", pattern: /error\.command === "prompt"/g, replace: () => 'error.command !== "send_custom_message"' },
		{ name: "rotation-reason-change", pattern: /reason !== "manual"/g, replace: () => 'reason === "age"' },
		{ name: "status-change", pattern: /"completed"\) break/g, replace: () => '"cancelled") break' },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const admission = candidates.filter((mutant) => mutant.operator === "prompt-admission-bypass" || mutant.operator === "retired-admission-release-bypass"
		|| (mutant.operator === "logical-flip" && mutant.before.includes("!conv?.threadId || rt.rotating")));
	const sample = [...admission, ...sampleMutants(candidates.filter((mutant) => !admission.includes(mutant)), seed, 16 - admission.length)];
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 150_000)) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-compaction-deadlock-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 224 compaction deadlock", seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((m) => m.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((mutant) => mutant.id)).toEqual([]);
}, 200_000);
