import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, sampleMutants, type Mutant, type MutantResult, runControl, runGuardsInChild, type GuardSpec } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS, ROOT, SCRIPT_FILE } from "../unit/secret-scan.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The shared runMutant copies src/ only, so this run copies scripts/secret-scan.ts to a temp directory, changes one line and
// runs the guards against the import of that copy.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/secret-scan.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"scripts/secret-scan.ts#number-shift#0#let line = 0;": "the initial value is never read: a diff line is used only after a hunk header has set line",
	"scripts/secret-scan.ts#boolean-flip#0#let inHeader = false;": "git log -p prints 'diff --git' before every file section, and that line sets inHeader = true before any +++ or hunk line",
	"scripts/secret-scan.ts#boolean-flip#0#inHeader = false;": "the reset at a commit marker is overwritten by the 'diff --git' line that starts every file section of that commit",
};

async function runScriptMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-"));
	try {
		const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		for (const helper of ["scripts/secret-scan.ts", "scripts/secret-rules.ts", "scripts/private-strings.hashes.json", "scripts/secret-scan.rules.json",
			"scripts/secret-scan.allow.json", "src/security/repo-scan.ts", "src/security/dex-strings.ts", "src/security/terms.ts",
			"src/security/baseline.ts", "src/runtime/paths.ts", "src/security-allow.ts"]) {
			mkdirSync(join(dir, helper, ".."), { recursive: true });
			copyFileSync(join(ROOT, helper), join(dir, helper));
		}
		writeFileSync(join(dir, mutant.file.split("/").at(-1)!), lines.join("\n"));
		return { ...mutant, ...await runGuardsInChild(SPEC, dir) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("npm Todo 5 guard tests kill a seeded sample of code mutants of secret-scan.ts", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 240_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC, runScriptMutant);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runScriptMutant(mutant);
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
