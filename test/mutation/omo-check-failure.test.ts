import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS, type Modules } from "../unit/omo-check-failure.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The shared runMutant copies src/ only; host/omo-check/failure-context.ts has no imports, so each mutant is that one
// file written to a temp dir and imported from there. The temp dir is always removed.

const FILE = "host/omo-check/failure-context.ts";
const ROOT = join(import.meta.dir, "../..");

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

async function runFileMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-"));
	try {
		const lines = readFileSync(join(ROOT, FILE), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		writeFileSync(join(dir, "failure-context.ts"), lines.join("\n"));
		let modules: Modules;
		try {
			modules = await import(join(dir, "failure-context.ts")) as Modules;
		} catch (error) {
			return { ...mutant, killedBy: `load: ${error instanceof Error ? error.message : String(error)}` };
		}
		for (const guard of GUARDS) {
			try {
				await guard.run(modules);
			} catch (error) {
				return { ...mutant, killedBy: `${guard.name}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}` };
			}
		}
		return { ...mutant, killedBy: null };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("bug 58 guard tests kill a seeded sample of code mutants of the check failure context", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
	const budgetMs = 60_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	const control = await runFileMutant({ ...sample[0]!, id: "control", after: sample[0]!.before });
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runFileMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-omo-check-failure-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 58 check failure context (host/omo-check/failure-context.ts)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 90_000);
