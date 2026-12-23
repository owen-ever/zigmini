import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, sampleMutants, type MutantResult, runControl, runMutant, type GuardSpec, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS, ROOT, SCRIPT_FILE } from "../unit/secret-scan.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The shared runner follows the script's imports. Only the data files read from disk need explicit entries.
const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/secret-scan.guards.ts"),
	copy: [SCRIPT_FILE, "scripts/private-strings.hashes.json", "src/security/secret-scan.rules.json", "src/security/secret-scan.allow.json"],
};

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"scripts/secret-scan.ts#number-shift#0#let line = 0;": "the initial value is never read: a diff line is used only after a hunk header has set line",
	"scripts/secret-scan.ts#boolean-flip#0#let inHeader = false;": "git log -p prints 'diff --git' before every file section, and that line sets inHeader = true before any +++ or hunk line",
	"scripts/secret-scan.ts#boolean-flip#0#inHeader = false;": "the reset at a commit marker is overwritten by the 'diff --git' line that starts every file section of that commit",
};

test("npm Todo 5 guard tests kill a seeded sample of code mutants of secret-scan.ts", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 240_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-secret-scan-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "npm distribution Todo 5 scripts/secret-scan.ts", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "\0", "~")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
