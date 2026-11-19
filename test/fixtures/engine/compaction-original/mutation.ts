/**
 * 357 mutation runners (test/mutation/engine-compaction-original*.test.ts): one seeded sample of the MUTATION_REGIONS of one
 * guards file. Each mutant changes one added line of a 357 patch in a temp copy of the patch folder; the guards apply the
 * mutated patch through the lab loader and run the patched engine code. Local only (bun run test:mutation, before a dev
 * merge); ZGW_MUTATION_SEED replays a run and ZGW_MUTATION_COUNT sets the sample size.
 */
import { expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type GuardSpec, type MutantResult, type MutationRegion } from "../../mutation.ts";
import { MANIFEST } from "./lab.ts";

const ROOT = join(import.meta.dir, "../../../..");
export const COPY = ["src/engine/apply-patch.ts", MANIFEST, "host/omo-check/patches"] as const;

export interface OriginalMutationRun {
	/** Evidence file name part, for example "engine-compaction-original-summary". */
	readonly slug: string;
	readonly label: string;
	readonly module: string;
	readonly guards: readonly string[];
	readonly regions: readonly MutationRegion[];
	/** Mutant id to the reason no input can observe it. A surviving mutant not listed here fails the run. */
	readonly equivalent: Readonly<Record<string, string>>;
	readonly timeoutMs?: number;
}

export async function runOriginalMutation(run: OriginalMutationRun): Promise<void> {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const all = enumerateMutants(run.regions).filter((mutant) => !(mutant.id in run.equivalent));
	if (all.length === 0) throw new Error(`compaction_original_mutation_candidates_missing:${run.slug}`);
	const spec: GuardSpec = { module: run.module, guards: run.guards, copy: COPY, timeoutMs: run.timeoutMs ?? 60_000 };
	const sample = sampleMutants(all, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 40));
	console.log(`MUTATION_SEED ${run.slug} seed=${seed} sample=${sample.length} candidates=${all.length} excluded=${Object.keys(run.equivalent).length}`);
	const started = performance.now();
	await runControl(sample[0]!, spec);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > 230_000) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT ${run.slug} seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const evidence = join(dir, `${new Date().toISOString().replaceAll(":", "")}-${run.slug}-seed${seed}.json`);
	writeFileSync(evidence, `${JSON.stringify({ target: run.label, seed, guards: run.guards, candidates: all.map((mutant) => mutant.id),
		excluded: run.equivalent, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${evidence.replace(process.env.HOME ?? "\u0000", "~")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}
