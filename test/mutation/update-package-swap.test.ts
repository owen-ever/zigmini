import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, overBudget, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/update-package-swap.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

// The preload removes the launchd prefix. The mutant children inherit this one, so no mutant can name the installed services.
process.env.ZIGMINI_LAUNCHD_PREFIX = "test.zigmini.mutation";
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/update-package-swap.guards.ts"), timeoutMs: 60_000 };
const EQUIVALENT: Record<string, string> = {};

test("bug 970 guards kill a seeded sample of code mutants of the update helper's Windows steps", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		{ name: "nothing-loaded", pattern: /await commands\(\);/g, replace: () => "" },
		{ name: "supervisor-not-renewed", pattern: /await \(await commands\(\)\)\.renewSupervisor\(launchd, ctx\)/g, replace: () => "null" },
		{ name: "platform-lost", pattern: /systemHelperDeps\(launchd, ctx, platform\)/g, replace: () => 'systemHelperDeps(launchd, ctx, "darwin")' },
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
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-update-package-swap-seed${seed}.json`),
		`${JSON.stringify({ target: "bug 970 the update helper's files after the package changed (src/update/cli.ts)", seed, count, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors }, null, 2)}\n`);
	expect(survivors).toEqual([]);
}, 300_000);
