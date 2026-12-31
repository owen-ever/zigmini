import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/engine-artifact-install.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/engine-artifact-install.guards.ts"), timeoutMs: 20_000 };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("engine artifact installer guards kill a fresh seeded sample of code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	if (!Number.isInteger(count) || count < 1 || count > 60) throw new Error("mutation_count_must_be_1_to_60");
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		RELATIONAL_FLIP,
		{ name: "content-check-deletion", pattern: /await assertInstalled\(folder, info, signal, hasRun\);/g, replace: () => "void 0;" },
		{ name: "launcher-check-deletion", pattern: /tools\.executable\(folder\);/g, replace: () => "void 0;" },
		{ name: "npm-check-deletion", pattern: /if \(damaged !== null\) throw mismatch\(damaged\);/g, replace: () => "void 0;" },
		{ name: "repair-from-the-shared-cache", pattern: /packages\(\{ BUN_INSTALL_CACHE_DIR: join\(partial, "cache"\) \}\)/g, replace: () => "packages()" },
		{ name: "damaged-files-stay-under-the-new-ones", pattern: /rmSync\(join\(folder, "node_modules"\), \{ recursive: true, force: true \}\);/g, replace: () => "void 0;" },
		{ name: "leftovers-stay", pattern: /await removeLeftovers\(request\.omoDir\)\.catch\(\(\) => \{\}\);/g, replace: () => "void 0;" },
		{ name: "old-engine-removed-under-a-program", pattern: /if \(!programRuns\(aside, tools\.platform\)\) /g, replace: () => "" },
		{ name: "engine-in-use-ignored", pattern: /throw inUse\(\);/g, replace: () => "void 0;" },
		{ name: "foreign-folder-replaced", pattern: /\[null, request\.source\.sha256\]\.includes\(receiptArtifact\(target\)\)/g, replace: () => "true" },
		{ name: "missing-rights-on-a-mac-read-as-busy", pattern: /isWindows\(platform\) && BUSY/g, replace: () => "BUSY" },
		{ name: "old-folder-not-put-back", pattern: /move\(aside, target\);/g, replace: () => "void 0;" },
		{ name: "another-first-line-accepted", pattern: /"#!\/bin\/sh\\n"/g, replace: () => '"#!/bin/bash\\n"' },
		{ name: "absolute-links-kept", pattern: /tools\.relocate\(folder, folder\);/g, replace: () => "void 0;" },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 240_000)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-engine-artifact-install-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "installer of the engine zigmini builds itself (src/engine/artifact-install.ts)", seed, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
