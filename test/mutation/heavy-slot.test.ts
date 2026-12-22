import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, sampleMutants, type Mutant, type MutantResult, runControl, runGuardsInChild, type GuardSpec, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS, ROOT, SCRIPT_FILE } from "../unit/heavy-slot.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The shared runMutant copies src/ only, so this run copies host/heavy-slot.ts and its dependencies to a temp
// tree, changes one line, and runs the guards against the import and the subprocess of that copy.

// Work 567c0b80: the guards now run real command groups (limit, grace kill, perl alarm, three signals), so the unmutated control takes
// about 4 s; the mutant limit stays ten times the control (runControl's rule) and the run stays inside the 300 s file limit.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/heavy-slot.guards.ts"), timeoutMs: 45_000 };

// Bug 520 replaced the four race-only `force: true` removals with discard(), whose final removal has no force flag.
const EQUIVALENT: Record<string, string> = {
	// Work 63902443 (bug 607 sweep).
	"host/heavy-slot.ts#statement-deletion#0#return false;#copy2":
		"isLeftover's catch (heavy-slot.ts:125): without it the function returns undefined, and both callers in reap() use the result only as a condition (`!isLeftover(...)` and `owner !== null || isLeftover(...)`), where undefined acts as false",
	// Work 567c0b80.
	"host/heavy-slot.ts#relational-flip#0#while (groupAlive(pgid) && Date.now() < until) await Bun.sleep(GROUP_POLL_MS);":
		"untilGone's wall-clock bound: `<=` instead of `<` differs only when Date.now() equals the bound to the millisecond, and then adds one more 50 ms poll of a group that is still alive; the signals sent and the result do not change",
};

async function runScriptMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-"));
	try {
		const lines = readFileSync(join(ROOT, SCRIPT_FILE), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		mkdirSync(join(dir, "host"));
		mkdirSync(join(dir, "src/runtime"), { recursive: true });
		copyFileSync(join(ROOT, "src/runtime/paths.ts"), join(dir, "src/runtime/paths.ts"));
		copyFileSync(join(ROOT, "src/heavy-slots.ts"), join(dir, "src/heavy-slots.ts"));
		const script = join(dir, SCRIPT_FILE);
		writeFileSync(script, lines.join("\n"));
		return { ...mutant, ...await runGuardsInChild(SPEC, dir) };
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
	await runControl(sample[0]!, SPEC, runScriptMutant);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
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
