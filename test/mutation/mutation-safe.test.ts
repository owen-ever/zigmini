import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type MutantResult, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { COPY, REGIONS } from "../unit/mutation-safe.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Bug 136: mutates the signal target checks of test/fixtures/mutation-safe.ts in a copy; the guards use a fake process
// table and a fake signal function only.

const GUARDS_MODULE = join(import.meta.dir, "../unit/mutation-safe.guards.ts");
const EQUIVALENT: Record<string, string> = {};

test("bug 136 guards kill a seeded sample of mutants of the signal target checks", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 6);
	const candidates = enumerateMutants(REGIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const spec = { module: GUARDS_MODULE, copy: COPY, timeoutMs: 10_000 };
	await runControl(sample[0]!, spec);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), verdict: result.verdict, killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-mutation-safe-seed${seed}.json`),
		`${JSON.stringify({ target: "bug 136 signal targets", seed, count, candidates: candidates.length, excluded: EQUIVALENT, results, survivors }, null, 2)}\n`);
	expect(survivors).toEqual([]);
}, 200_000);
