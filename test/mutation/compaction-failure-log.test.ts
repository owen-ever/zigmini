import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/compaction-failure-log.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/compaction-failure-log.guards.ts"),
	copy: ["src", "scripts/secret-rules.ts", "scripts/secret-scan.rules.json", "scripts/secret-scan.allow.json"] };

const EQUIVALENT: Record<string, string> = {};

test("bug 223 guards kill a fresh seeded sample of compaction failure log mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		{ name: "private-key-block-bypass", pattern: /const withoutPrivateKeys = .*;/g, replace: () => "const withoutPrivateKeys = text;" },
		{ name: "diagnostic-change", pattern: /"estimate" \|\| fields\.inputTokensSource === "provider"/g, replace: () => '"estimate" || fields.inputTokensSource !== "provider"' },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const privateKey = candidates.filter((mutant) => mutant.operator === "private-key-block-bypass");
	const sample = [...privateKey, ...sampleMutants(candidates.filter((mutant) => mutant.operator !== "private-key-block-bypass"), seed, 16 - privateKey.length)];
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > 150_000) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-compaction-failure-log-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 223 compaction failure log", seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((m) => m.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((mutant) => mutant.id)).toEqual([]);
}, 200_000);
