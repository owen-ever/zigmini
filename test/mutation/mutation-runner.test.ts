import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationRegion, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { CONTROL_REGIONS, COPY, SCRIPT_REGIONS, VERDICT_REGIONS } from "../unit/mutation-runner.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Bug 121: mutates the mutation runners themselves (test/fixtures/mutation.ts, scripts/mutation-run.ts); each mutant tree
// holds copies of both, and its guards drive the copy against throwaway fake suites and fake source trees.

const GUARDS_MODULE = join(import.meta.dir, "../unit/mutation-runner.guards.ts");

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

async function sweep(name: string, regions: readonly MutationRegion[], spec: GuardSpec): Promise<void> {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 4);
	const candidates = enumerateMutants(regions, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, spec);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), verdict: result.verdict, killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-mutation-runner-${name}-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: `bug 121 mutation runner (${name})`, seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}

test("bug 121 verdict guards kill a seeded sample of mutants of the child-process verdict", () =>
	sweep("verdict", VERDICT_REGIONS, { module: GUARDS_MODULE, guards: ["VERDICT_GUARDS"], copy: COPY, timeoutMs: 40_000 }), 200_000);

test("bug 121 control guards kill a seeded sample of mutants of the control check and limit", () =>
	sweep("control", CONTROL_REGIONS, { module: GUARDS_MODULE, guards: ["CONTROL_GUARDS"], copy: COPY, timeoutMs: 15_000 }), 100_000);

test("bug 121 script guards kill a seeded sample of mutants of the test:mutation run script", () =>
	sweep("script", SCRIPT_REGIONS, { module: GUARDS_MODULE, guards: ["SCRIPT_GUARDS"], copy: COPY, timeoutMs: 75_000 }), 300_000);
