import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type Mutant, RELATIONAL_FLIP, runMutant, sampleMutants, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS, type Modules } from "../unit/update-helper.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
/** A mutant still running after this is killed: it made a bounded wait unbounded. Recorded as killedBy "timeout". */
const MUTANT_TIMEOUT_MS = 30_000;

async function bounded(run: Promise<MutantResult>, mutant: Mutant): Promise<MutantResult> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<MutantResult>((resolve) => {
		timer = setTimeout(() => resolve({ ...mutant, killedBy: `timeout (${MUTANT_TIMEOUT_MS / 1000} s)` }), MUTANT_TIMEOUT_MS);
	});
	try {
		return await Promise.race([run, timeout]);
	} finally {
		clearTimeout(timer);
	}
}

const EQUIVALENT: Record<string, string> = {
	"src/update/target.ts#statement-deletion#0#if (text === null) return null;": "without the line JSON.parse(null) parses the string \"null\" to null, reading .omo of null throws inside the try, and the catch returns null: the same result",
};

test("Todo 23 guard tests kill a seeded sample of code mutants of the update pre-check, helper and rollback", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 240_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const load = async (src: string): Promise<Modules> => ({
		request: await import(join(src, "update/request.ts")) as Modules["request"],
		helper: await import(join(src, "update/helper.ts")) as Modules["helper"],
		state: await import(join(src, "update/state.ts")) as Modules["state"],
		strategy: await import(join(src, "update/strategy.ts")) as Modules["strategy"],
		target: await import(join(src, "update/target.ts")) as Modules["target"],
		consent: await import(join(src, "consent/consent.ts")) as Modules["consent"],
	});
	const started = performance.now();
	const control = await runMutant({ ...sample[0]!, id: "control", after: sample[0]!.before }, load, GUARDS);
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await bounded(runMutant(mutant, load, GUARDS), mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-update-helper-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "plan Todo 23 update pre-check, helper, rollback, state events and target (src/update/*.ts)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
