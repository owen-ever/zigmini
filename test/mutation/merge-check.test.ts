import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The guards build real temporary git repos. With the version-value guards of improvement 605 all guards take about
// 7.5 s in a mutant child (control 7531 ms, seed 1782717756), so the per-mutant limit is 100 s: the unmutated control
// must still finish within a tenth of it. With the guards of bug 774 the control takes about 16 s on a busy Mac (seed 2460436554);
// runControl then raises the limit to ten times the control.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/merge-check.guards.ts"), timeoutMs: 100_000 };

// Improvement 605 (withoutVersion, changedLines): an exhaustive run with seed 1 left these; no input can observe them.
const NOT_AN_OBJECT = "src/merge/classify.ts#%s#0#if (value === null || typeof value !== \"object\" || Array.isArray(value)) return null;";
const ONLY_LISTS = "withoutVersion runs only when every changed line is a `\"version\": \"...\"` line, and valid JSON with such a line is an object or " +
	"an array (null, a string or a number is one line, which would then be the changed line). For an array the mutant drops only a " +
	"missing top-level version, so both sides keep the changed nested version, differ, and versionOnly is false as with null.";
const DIFF_FAILS = "git diff -U0 between two tree-ishes fails only when one is missing; then blob() is null for it too and versionOnly " +
	"returns false before it reads the lines.";
const EQUIVALENT: Readonly<Record<string, string>> = {
	"src/merge/classify.ts#boolean-flip#0#env: { ...process.env, GIT_TERMINAL_PROMPT: \"0\" }, windowsHide: true });":
		"windowsHide only keeps a console window from showing on Windows; the program that runs, its output and its exit code are the same, and a Mac ignores the option (test/unit/windows-hide.test.ts requires it at every site)",
	[NOT_AN_OBJECT.replace("%s", "statement-deletion")]: ONLY_LISTS,
	[NOT_AN_OBJECT.replace("%s", "logical-flip")]: ONLY_LISTS,
	[NOT_AN_OBJECT.replace("%s#0", "logical-flip#1")]: ONLY_LISTS,
	"src/merge/classify.ts#statement-deletion#0#return null;": "in the JSON.parse catch: value stays undefined, and the next line returns null for it",
	"src/merge/classify.ts#statement-deletion#0#if (result.code !== 0) return null;": `${DIFF_FAILS} A failed diff prints no hunk, so the lines are [] and versionOnly is false as well.`,
	"src/merge/classify.ts#return-change#0#if (result.code !== 0) return null;": DIFF_FAILS,
};

test("merge-check guards kill seeded source mutants of the classifier and CLI", async () => {
	const seed = Number(process.env.ZGW_MUTATION_SEED ?? crypto.getRandomValues(new Uint32Array(1))[0]);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 32);
	const budgetMs = 240_000;
	const regions = [
		...["isDocPath", "pathList", "parseOutside", "parseDocTests", "untestedDoc", "namesFile", "usersOf", "testsOf", "commandsFor", "outsideRun", "changedLines", "blob", "withoutVersion", "versionOnly", "classifyChanges",
			"verdictExit", "gitLines", "holds", "carries", "targetName", "knownTarget", "resolveTarget", "branchChanges", "mergeCheck", "summaryLine"].map((name) => ({
			file: "src/merge/classify.ts", anchor: `function ${name}(`,
		})),
		{ file: "src/merge/classify.ts", anchor: "async function git(" },
		{ file: "src/cli/merge-check.ts", anchor: "export function parseMergeCheckArgs(" },
		{ file: "src/cli/merge-check.ts", anchor: "export async function runMergeCheck(" },
	];
	const candidates = enumerateMutants(regions, [RELATIONAL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	console.log(`MUTATION_EQUIVALENT ${JSON.stringify(EQUIVALENT)}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-merge-check-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "work 3680071a src/merge/classify.ts src/cli/merge-check.ts", seed, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
