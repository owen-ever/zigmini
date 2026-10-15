import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS, ROOT, SCRIPT_FILE, type Schema } from "../unit/thread-gateway-schema.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Each mutant is one changed line in a temp copy that the guards import. The copy keeps its repo-relative place next to
// a link to src/, so its import of src/runtime/paths.ts resolves.

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	[`${SCRIPT_FILE}#relational-flip#0#for (let i = start + 1; i < text.length; i++) {`]:
		"i === text.length reads undefined, which is neither a backslash nor the quote, so the loop ends and the same error is thrown",
	[`${SCRIPT_FILE}#boolean-flip#1#rmSync(dir, { recursive: true, force: true });`]:
		"dir was just created by mkdtempSync and nothing else removes it, so force never changes the result",
};

const storeCopies = () => readdirSync(tmpdir()).filter((name) => name.startsWith("zgw-thread-gateway-"));

async function runScriptMutant(mutant: Mutant): Promise<MutantResult> {
	const before = new Set(storeCopies());
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-"));
	try {
		const lines = readFileSync(join(ROOT, SCRIPT_FILE), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		const script = join(dir, SCRIPT_FILE);
		mkdirSync(join(script, ".."), { recursive: true });
		symlinkSync(join(ROOT, "src"), join(dir, "src"));
		writeFileSync(script, lines.join("\n"));
		let module: Schema;
		try {
			module = await import(script) as Schema;
		} catch (error) {
			return { ...mutant, killedBy: `load: ${error instanceof Error ? error.message : String(error)}` };
		}
		for (const guard of GUARDS) {
			try {
				await guard.run(module);
			} catch (error) {
				return { ...mutant, killedBy: `${guard.name}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}` };
			}
		}
		return { ...mutant, killedBy: null };
	} finally {
		rmSync(dir, { recursive: true, force: true });
		// A mutant of the cleanup line (e.g. recursive: false) leaves its store copy behind; remove only copies made by this run.
		for (const name of storeCopies()) if (!before.has(name)) rmSync(join(tmpdir(), name), { recursive: true, force: true });
	}
}

test("bug 73 guard tests kill a seeded sample of code mutants of thread-gateway-schema.ts", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 12);
	const budgetMs = 120_000;
	const all = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]);
	for (const id of Object.keys(EQUIVALENT)) expect(all.some((mutant) => mutant.id === id)).toBe(true);
	const candidates = all.filter((mutant) => !(mutant.id in EQUIVALENT));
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-thread-gateway-schema-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 73 host/omo-check/thread-gateway-schema.ts", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 180_000);
