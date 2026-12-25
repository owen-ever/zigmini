import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, overBudget, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { COPY, MUTATION_REGIONS, NATIVE_SUPPORTED } from "../unit/document-native-build.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/document-native-build.guards.ts"), copy: COPY, timeoutMs: 60_000 };

/** Mutants no guard can observe, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Readonly<Record<string, string>> = {};

test.skipIf(!NATIVE_SUPPORTED)("bug 729 guards kill a seeded sample of code mutants of the shared document reader build", async () => {
	const seed = Number(process.env.ZGW_MUTATION_SEED ?? crypto.getRandomValues(new Uint32Array(1))[0]);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const candidates = enumerateMutants(MUTATION_REGIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 240_000)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-document-native-build-seed${seed}.json`), `${JSON.stringify({
		target: "bug 729 test/fixtures/attachments/documents/native-build.ts, native-harness.ts", seed, count, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors,
	}, null, 2)}\n`);
	expect(survivors).toEqual([]);
}, 300_000);
