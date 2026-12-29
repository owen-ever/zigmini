import { afterAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, type MutationRegion, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { ENTRY_WITHOUT_CHECK, MUTATION_REGIONS as ENTRY_REGIONS } from "../unit/page-origin-gateway.guards.ts";
import { MUTATION_REGIONS as PAGE_REGIONS } from "../unit/page-origin.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run. Two sources: the page check
// itself (src/page-origin.ts) and the entry of both listeners (src/main.ts), whose mutants run as a real gateway process.

const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
/** Mutants with no input that can observe them; each entry needs the concrete reason. */
const EQUIVALENT: Record<string, string> = {};
const record: Record<string, { candidates: number; results: MutantResult[] }> = {};
console.log(`MUTATION_SEED seed=${seed}`);

const BUNDLES: readonly { readonly name: string; readonly regions: readonly MutationRegion[]; readonly operators: readonly MutationOperator[]; readonly count: number; readonly spec: GuardSpec }[] = [
	{ name: "page", regions: PAGE_REGIONS, operators: [], count: 24, spec: { module: join(import.meta.dir, "../unit/page-origin.guards.ts"), copy: ["src"] } },
	// A mutant of the entry starts a gateway (about 2 s) before its guards run.
	{ name: "entry", regions: ENTRY_REGIONS, operators: [ENTRY_WITHOUT_CHECK], count: 6, spec: { module: join(import.meta.dir, "../unit/page-origin-gateway.guards.ts"), copy: ["src"], timeoutMs: 90_000 } },
];

for (const { name, regions, operators, count, spec } of BUNDLES) test(`page origin guards kill a seeded sample of code mutants: ${name}`, async () => {
	const candidates = enumerateMutants(regions, operators).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? count));
	console.log(`MUTATION_BUNDLE ${name} seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error(`mutation_sample_empty:${name}`);
	await runControl(first, spec);
	const results: MutantResult[] = [];
	record[name] = { candidates: candidates.length, results };
	for (const mutant of sample) {
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ bundle: name, file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	expect(results.filter((result) => result.killedBy === null).map((result) => result.id)).toEqual([]);
}, 280_000);

afterAll(() => {
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-page-origin-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "page check (src/page-origin.ts, the entry of src/main.ts)", seed, excluded: EQUIVALENT, bundles: record }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "\u0000", "~")}`);
});
