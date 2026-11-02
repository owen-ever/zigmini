import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	enumerateMutants, RELATIONAL_FLIP, runControl, runMutant, sampleMutants,
	type GuardSpec, type MutantResult,
} from "../fixtures/mutation.ts";
import { MUTATION_REGIONS, ROOT } from "../unit/security-baseline.guards.ts";

const SPEC: GuardSpec = {
	module: join(ROOT, "test/unit/security-baseline.guards.ts"),
	guards: ["GUARDS", "STORE_GUARDS", "EXPORT_GUARDS"],
	copy: ["src", "scripts/secret-rules.ts", "scripts/secret-scan.rules.json", "scripts/secret-scan.allow.json"],
};

/** Every exclusion must explain why the mutation preserves observable behavior. */
const EQUIVALENT: Readonly<Record<string, string>> = {};

test("baseline guards kill a fresh seeded sample including schema and permission comparisons", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		RELATIONAL_FLIP,
		{ name: "permission-change", pattern: /0o600|0o700/g, replace: (value) => value === "0o600" ? "0o644" : "0o755" },
		{ name: "flush-removal", pattern: /fsyncSync\(fd\);/g, replace: () => "" },
		{ name: "rename-removal", pattern: /renameSync\(temporary, path\);/g, replace: () => "" },
		{ name: "cleanup-removal", pattern: /rmSync\(temporary, \{ force: true \}\);/g, replace: () => "" },
		{ name: "default-scopes-change", pattern: /\?\? \["transport"\]/g, replace: () => '?? ["repo"]' },
		{ name: "revision-step-change", pattern: /\brevision \+ 1|revision\+\+/g, replace: (value) => value === "revision++" ? "revision += 2" : "revision + 2" },
		{ name: "revision-copy-change", pattern: /revision: input\.revision/g, replace: () => "revision: input.revision + 1" },
		{ name: "f4-machine-term-masks-empty-export", pattern: /\[\.\.\.new Set\(input\.terms\)\]/g,
			replace: () => "[...new Set([...input.terms, ...automatic.terms])]" },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	// These acceptance-critical comparisons run on every seed; the remainder varies with the fresh seed.
	const critical = candidates.filter((mutant) => (mutant.operator === "equality-flip"
		&& (mutant.before.includes("input.schemaVersion !==") || mutant.before.includes("(entry.mode &")))
		|| mutant.operator === "default-scopes-change" || mutant.operator === "revision-step-change"
		|| mutant.file === "src/security-baseline.ts"
		|| (mutant.file === "src/store.ts" && mutant.operator === "statement-deletion"
			&& mutant.before.includes("UPDATE security_allow_revision")));
	expect(critical.length).toBeGreaterThan(0);
	expect(count).toBeGreaterThanOrEqual(critical.length);
	const ids = new Set(critical.map(({ id }) => id));
	const sample = [...critical, ...sampleMutants(candidates.filter(({ id }) => !ids.has(id)), seed, count - critical.length)];
	expect(sample.length).toBeGreaterThan(0);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("baseline_mutation_sample_empty");
	const started = performance.now();
	const control = await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > 240_000) throw new Error("baseline_mutation_budget_exceeded");
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter(({ killedBy }) => killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(directory, { recursive: true });
	const file = join(directory, `${new Date().toISOString().replaceAll(":", "")}-security-baseline-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({
		target: ["src/security/baseline.ts", "src/security-baseline.ts", "src/store.ts"], seed, count, candidates: candidates.length, excluded: EQUIVALENT,
		control, ms, results, survivors: survivors.map(({ id }) => id),
	}, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "\0", "~")}`);
	expect(survivors.map(({ id }) => id)).toEqual([]);
}, 300_000);
