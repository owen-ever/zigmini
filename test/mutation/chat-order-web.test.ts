import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS, type Modules } from "../unit/chat-order-web.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// runMutant copies src/ only, so this run materializes the single web module itself.

const EQUIVALENT: Record<string, string> = {};
const ROOT = join(import.meta.dir, "../..");

async function runWebMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-web-"));
	try {
		const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		const target = join(dir, "chatorder.js");
		writeFileSync(target, lines.join("\n"));
		let modules: Modules;
		try {
			modules = await import(target) as Modules;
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

test("bug 82 guard tests kill a seeded sample of code mutants of web/chatorder.js", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
	const budgetMs = 60_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	const control = await runWebMutant({ ...sample[0]!, id: "control", after: sample[0]!.before });
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runWebMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-chat-order-web-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 82 web/chatorder.js", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 90_000);
