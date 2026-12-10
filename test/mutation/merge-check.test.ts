import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The guards build real temporary git repos. With the version-value guards of improvement 605 all guards take about
// 7.5 s in a mutant child (control 7531 ms, seed 1782717756), so the per-mutant limit is 100 s: the unmutated control
// must still finish within a tenth of it.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/merge-check.guards.ts"), timeoutMs: 100_000 };

const EQUIVALENT: Readonly<Record<string, string>> = {};

test("merge-check guards kill seeded source mutants of the classifier and CLI", async () => {
	const seed = Number(process.env.ZGW_MUTATION_SEED ?? crypto.getRandomValues(new Uint32Array(1))[0]);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 32);
	const budgetMs = 240_000;
	const regions = [
		...["isDocPath", "changedLines", "blob", "withoutVersion", "versionOnly", "classifyChanges", "verdictExit", "gitLines", "resolveTarget",
			"branchChanges", "mergeCheck", "summaryLine"].map((name) => ({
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
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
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
