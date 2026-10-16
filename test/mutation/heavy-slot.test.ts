import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS, ROOT, SCRIPT_FILE, type Modules } from "../unit/heavy-slot.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The shared runMutant copies src/ only, so this run copies host/heavy-slot.ts and the paths module it imports to a temp
// tree, changes one line, and runs the guards against the import and the subprocess of that copy.

const RACE_ONLY = "force only matters when another process removes the path between the check just before and this rmSync; the path was "
	+ "just listed, read or claimed by this process, so no deterministic single-process guard can tell the two apart";
const EQUIVALENT: Record<string, string> = Object.fromEntries([
	"rmSync(path, { recursive: true, force: true });",
	"rmSync(join(dir, guard), { recursive: true, force: true });",
	"for (const slot of names) if (ownerOf(join(dir, slot)) === pid) rmSync(join(dir, slot), { recursive: true, force: true });",
	"rmSync(join(dir, total), { recursive: true, force: true });",
].map((code) => [`host/heavy-slot.ts#boolean-flip#1#${code}`, RACE_ONLY]));

async function runScriptMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-"));
	try {
		const lines = readFileSync(join(ROOT, SCRIPT_FILE), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		mkdirSync(join(dir, "host"));
		mkdirSync(join(dir, "src/runtime"), { recursive: true });
		copyFileSync(join(ROOT, "src/runtime/paths.ts"), join(dir, "src/runtime/paths.ts"));
		const script = join(dir, SCRIPT_FILE);
		writeFileSync(script, lines.join("\n"));
		let modules: Modules;
		try {
			modules = { hs: await import(script) as Modules["hs"], script };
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

test("improvement 40 guard tests kill a seeded sample of code mutants of heavy-slot.ts", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 240_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	const control = await runScriptMutant({ ...sample[0]!, id: "control", after: sample[0]!.before });
	expect(control.killedBy).toBeNull();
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
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-heavy-slot-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "improvement 40 host/heavy-slot.ts", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
