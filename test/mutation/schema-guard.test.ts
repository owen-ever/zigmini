import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { GUARD_FILE, GUARDS, MUTATION_REGIONS, type Modules } from "../unit/schema-guard.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	[`${GUARD_FILE}#boolean-flip#1#rmSync(dir, { recursive: true, force: true });`]:
		"dir was just created by mkdtempSync and nothing else removes it, so force never changes the result",
	[`${GUARD_FILE}#number-shift#0#const [coreA = "", preA] = a.split("-", 2);`]:
		"split with limit 3 only adds a third element that the two-element destructuring never reads",
	[`${GUARD_FILE}#number-shift#0#const [coreB = "", preB] = b.split("-", 2);`]:
		"split with limit 3 only adds a third element that the two-element destructuring never reads",
	[`${GUARD_FILE}#statement-deletion#0#if (preA === undefined) return 1;`]:
		"without it a release still returns 1: preB is then a string and undefined < string is false",
	[`${GUARD_FILE}#relational-flip#0#return preA < preB ? -1 : 1;`]:
		"equal prereleases already returned 0 above, so < and <= agree on every value that reaches this line",
};

test("plan Todo 12 guard tests kill a seeded sample of code mutants of the shared schema guard", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 240_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const load = async (src: string): Promise<Modules> => ({
		guard: await import(join(src, "engine", "schema-guard.ts")),
		launchd: await import(join(src, "cli", "launchd.ts")),
	}) as Modules;
	const started = performance.now();
	const control = await runMutant({ ...sample[0]!, id: "control", after: sample[0]!.before }, load, GUARDS);
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, load, GUARDS);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-schema-guard-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "plan Todo 12 shared schema guard (src/engine/schema-guard.ts, src/cli/launchd.ts start path)", seed, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
