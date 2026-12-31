import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/engine-npm-packages.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/engine-npm-packages.guards.ts"), timeoutMs: 20_000 };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("engine npm packages guards kill a fresh seeded sample of code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	if (!Number.isInteger(count) || count < 1 || count > 60) throw new Error("mutation_count_must_be_1_to_60");
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		RELATIONAL_FLIP,
		{ name: "names-not-in-the-content", pattern: /\$\{name\}\\0/g, replace: () => "" },
		{ name: "sizes-not-in-the-content", pattern: /\$\{bytes\.length\}\\0/g, replace: () => "" },
		{ name: "files-in-the-order-of-the-disk", pattern: /below\(""\)\.sort\(\)/g, replace: () => 'below("").reverse()' },
		{ name: "packages-below-counted", pattern: /entry\.name === "node_modules" \? \[\] : /g, replace: () => "" },
		{ name: "a-stop-goes-unseen", pattern: /signal\?\.throwIfAborted\(\);/g, replace: () => "void 0;" },
		{ name: "running-install-removed", pattern: /alive\(Number\(found\[1\]\)\)/g, replace: () => "false" },
		{ name: "running-program-not-looked-for", pattern: /if \(programRuns\(folder, platform\)\) continue;/g, replace: () => "" },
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-engine-npm-packages-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "the packages from npm in an engine and the folders of its installs (src/engine/npm-packages.ts, src/engine/install-folder.ts, src/runtime/pid-alive.ts)", seed, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
