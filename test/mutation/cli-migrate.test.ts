import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, runMutant, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS, type Modules } from "../unit/cli-migrate.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

const MUTANT_TIMEOUT_MS = 30_000;

async function bounded(mutant: Mutant, load: (src: string) => Promise<Modules>): Promise<MutantResult> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<MutantResult>((resolve) => {
		timer = setTimeout(() => resolve({ ...mutant, killedBy: `timeout: no result in ${MUTANT_TIMEOUT_MS} ms` }), MUTANT_TIMEOUT_MS);
	});
	try {
		return await Promise.race([runMutant(mutant, load, GUARDS), timeout]);
	} finally {
		clearTimeout(timer);
	}
}

test("plan todo 30 guard tests kill a seeded sample of code mutants of zigmini migrate", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = Math.max(60_000, count * 5_000);
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const slice = /^(\d+)\/(\d+)$/.exec(process.env.ZGW_MUTATION_SLICE ?? "");
	const sample = slice
		? candidates.filter((_, index) => index % Number(slice[2]) === Number(slice[1]) - 1)
		: sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} slice=${slice?.[0] ?? "none"} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const load = async (src: string): Promise<Modules> => ({ migrate: await import(join(src, "cli", "migrate.ts")) as Modules["migrate"] });
	const started = performance.now();
	const control = await bounded({ ...sample[0]!, id: "control", after: sample[0]!.before }, load);
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await bounded(mutant, load);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-cli-migrate-${slice ? `slice${slice[1]}of${slice[2]}` : `seed${seed}`}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "plan todo 30 zigmini migrate (src/cli/migrate.ts)", seed, slice: slice?.[0] ?? null, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 1_200_000);
