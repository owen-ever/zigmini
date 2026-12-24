import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/omo-check-engine.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Each mutant is a copy of host/omo-check/check.ts and the files it imports (runMutant adds them).

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/omo-check-engine.guards.ts"), copy: ["host/omo-check/check.ts"], timeoutMs: 30_000 };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"host/omo-check/check.ts#boolean-flip#0#if (existsSync(CURRENT) || pinnedVersion()) rmSync(CURRENT, { force: true });": "the condition on the same line has just "
		+ "found omo/current, and force only matters for a path that is not there (bug 725)",
};

test("bug 725 guard tests kill a seeded sample of code mutants of the check's engine choice and pin", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 10);
	if (!Number.isInteger(count) || count < 1 || count > 60) throw new Error("mutation_count_must_be_1_to_60");
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		{ name: "pin-drops-fields", pattern: /\.\.\.JSON\.parse\(readFileSync\(COMPAT, "utf8"\)\), /g, replace: () => "" },
		{ name: "pin-keeps-old-schema", pattern: /threadSchema, (?=verifiedAt)/g, replace: () => "" },
		{ name: "pin-keeps-old-engine", pattern: /omo: versions\.omo, senpi: versions\.senpi, /g, replace: () => "" },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 240_000)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-omo-check-engine-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 725 compat.json pin (host/omo-check/check.ts versionOf, pin)", seed, count,
		candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
