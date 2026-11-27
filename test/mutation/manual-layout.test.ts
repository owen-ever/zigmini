import { expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutationOperator, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/manual-layout.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/manual-layout.guards.ts"), copy: ["web/style.css"] };
const OPERATORS: readonly MutationOperator[] = [
	{ name: "implicit-column", pattern: /grid-template-columns: minmax\(0, 1fr\);/g, replace: () => "" },
	{ name: "auto-minimum", pattern: /minmax\(0, 1fr\)/g, replace: () => "1fr" },
];
const EQUIVALENT: Readonly<Record<string, string>> = {};

test("manual overlay guards kill seeded intrinsic-width regressions", async () => {
	const seed = Number(process.env.ZGW_MUTATION_SEED ?? Math.floor(Math.random() * 2 ** 31));
	const candidates = enumerateMutants(MUTATION_REGIONS, OPERATORS).filter(({ id }) => !(id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, 2);
	const [first] = sample;
	if (!first) throw new Error("No manual overlay mutants generated");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	await runControl(first, SPEC);
	const results = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter(({ killedBy }) => killedBy === null).map(({ id }) => id);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	await Bun.write(join(dir, `${new Date().toISOString().replaceAll(":", "")}-manual-layout-seed${seed}.json`),
		`${JSON.stringify({ seed, candidates: candidates.length, excluded: EQUIVALENT, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 30_000);
