import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/generation-snapshot-load.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// The guards copy the mutant tree into a generation snapshot, so the tree needs every snapshot entry. scripts/ is in the
// tree but never in a snapshot: an outside-import mutant points runtime code at scripts/secret-scan.ts, which loads
// from the tree (as from the repository checkout before the fix) and fails only from the snapshot, like bug 392.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/generation-snapshot-load.guards.ts"),
	copy: ["src", "host", "bin", "assets", "package.json", "scripts"], timeoutMs: 90_000 };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

/** Bug 392 decisions. createSnapshot's own code is test/mutation/runtime-generations.test.ts's region. */
const DECISIONS: readonly MutationOperator[] = [
	{ name: "snapshot-entry-drop", pattern: /"(?:package\.json|bin|src|host|assets)"(?:, )?/g, replace: () => "" },
	{ name: "outside-import", pattern: /"\.\/(?:security\/)?secret-rules\.ts"/g,
		replace: (m) => m.includes("security/") ? '"../scripts/secret-scan.ts"' : '"../../scripts/secret-scan.ts"' },
];

test("bug 392 guards kill a fresh seeded sample of generation snapshot mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, DECISIONS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, candidates.length);
	const first = sample[0];
	if (!first) throw new Error("mutation_candidates_missing");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 240_000)) throw new Error(`mutation_budget_exceeded seed=${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-generation-snapshot-load-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 392 generation snapshot load", seed, candidates: candidates.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((m) => m.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((mutant) => mutant.id)).toEqual([]);
}, 300_000);
