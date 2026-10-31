import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, sampleMutants, type Mutant, type MutantResult, runControl, runGuardsInChild, type GuardSpec } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS, ROOT, SCRIPT_FILE } from "../unit/private-strings.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Copies scripts/private-strings.ts to a temp directory, changes one line and runs the guards against the import of that copy.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/private-strings.guards.ts"), guards: ["GUARDS", "REPO_GUARDS"] };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"scripts/private-strings.ts#relational-flip#0#index < lines.indexOf(\"\") && /^(?:author|committer|tagger) /.test(line) ? \"\" : line).join(\"\\n\")) : body;":
		"At the first empty separator line, the identity-header regex cannot match. Changing < to <= therefore preserves that empty line; every other line has the same predicate.",
	"scripts/private-strings.ts#number-shift#0#let end = -1;": "end is only compared with < 0 after the search; -1 and -2 both mean not found",
	"scripts/private-strings.ts#statement-deletion#0#return false;": "isBinary is only used as an if condition; without the statement it returns undefined, which is falsy like false",
	"scripts/private-strings.ts#number-shift#1#const body = out.subarray(end + 1, end + 1 + Number(size));": "the one extra byte is always the newline git cat-file --batch writes after each object, so the scanned text only gains an empty last line",
	"scripts/private-strings.ts#statement-deletion#0#if (name !== id) throw new Error(`private_scan_git_batch:${id}`);": "a check that git cat-file answered in order; git always does, so removing it changes no result (it is what kills the off-by-one mutants of the parser)",
};

async function runScriptMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-"));
	try {
		const lines = readFileSync(join(ROOT, SCRIPT_FILE), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		const script = join(dir, "private-strings.ts");
		writeFileSync(script, lines.join("\n"));
		for (const helper of ["src/security/repo-scan.ts", "src/security/dex-strings.ts", "src/security/terms.ts", "src/security/baseline.ts",
			"src/runtime/paths.ts", "src/security-allow.ts", "scripts/secret-rules.ts", "scripts/secret-scan.rules.json", "scripts/secret-scan.allow.json"]) {
			mkdirSync(join(dir, helper, ".."), { recursive: true });
			copyFileSync(join(ROOT, helper), join(dir, helper));
		}
		return { ...mutant, ...await runGuardsInChild(SPEC, dir) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("privacy audit guard tests kill a seeded sample of code mutants of private-strings.ts", async () => {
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-private-strings-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "privacy audit scripts/private-strings.ts", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "\0", "~")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
