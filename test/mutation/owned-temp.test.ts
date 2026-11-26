import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type MutantResult, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { COPY, REGIONS } from "../unit/owned-temp.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Bug 450: mutates the checks of test/fixtures/owned-temp.ts in a copy; the guards remove folders only inside their own
// sandbox and check that its fake Trash stays empty.

const GUARDS_MODULE = join(import.meta.dir, "../unit/owned-temp.guards.ts");
const EQUIVALENT: Record<string, string> = {};

test("bug 450 guards kill a seeded sample of mutants of the owned temp removal", async () => {
	const seed = Number(process.env.ZGW_MUTATION_SEED ?? crypto.getRandomValues(new Uint32Array(1))[0]);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const candidates = enumerateMutants(REGIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const spec = { module: GUARDS_MODULE, copy: COPY, timeoutMs: 10_000 };
	const started = performance.now();
	await runControl(sample[0]!, spec);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), verdict: result.verdict, killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-owned-temp-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 450 test/fixtures/owned-temp.ts", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors).toEqual([]);
}, 200_000);
