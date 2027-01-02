import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, overBudget, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/search-path.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Bug 1085: real mutants of how the bridge finds the folders of programs that were installed after zigmini.
// The preload removes the launchd prefix. The mutant children inherit this one, so no mutant can name the installed services.
process.env.ZIGMINI_LAUNCHD_PREFIX = "test.zigmini.mutation";
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/search-path.guards.ts"), guards: ["GUARDS", "MAC_GUARDS"], copy: ["src", "host", "package.json"], timeoutMs: 120_000 };
const EQUIVALENT: Record<string, string> = {
	"src/runtime/search-path.ts#boolean-flip#0#{ cwd: home, env, stdin: \"ignore\", stdout: \"ignore\", stderr: \"ignore\", detached: !isWindows(), windowsHide: true, timeout: limitMs, killSignal: \"SIGKILL\" });":
		"windowsHide only keeps a console window from showing on Windows, where the PATH comes from the registry and no shell starts; a Mac ignores the option (test/unit/windows-hide.test.ts requires it at every site)",
};

test("search path guards kill a fresh seeded sample of mutants of the folders that are new on the user's PATH", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 24);
	if (count > 60) throw new Error("mutation_process_cap_exceeded:60");
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		{ name: "windows-check", pattern: /(?<!function )isWindows\([\w.]*\)/g, replace: (match) => `!${match}` },
		{ name: "no-look-at-the-start", pattern: /await addNewFolders\(\);/g, replace: () => "" },
		{ name: "only-the-shell-ends", pattern: /-child\.pid/g, replace: () => "child.pid" },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	const first = sample[0];
	if (first === undefined) throw new Error("mutation_sample_empty");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	await runControl(first, SPEC);
	const started = performance.now();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 1_200_000)) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-search-path-seed${seed}.json`),
		`${JSON.stringify({ target: "search-path", seed, count, candidates: candidates.length, results, survivors, excluded: EQUIVALENT }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 1_500_000);
