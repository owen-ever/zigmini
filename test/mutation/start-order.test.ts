import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS, START_OPERATORS } from "../unit/start-order.guards.ts";

// Local only (bun run test:mutation, before a dev merge). ZGW_MUTATION_SEED replays a run. Every mutant of the order in which src/main.ts
// starts runs as real gateway processes.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/start-order.guards.ts"), copy: ["src"], timeoutMs: 120_000 };
/** Mutants with no input that can observe them; each entry needs the concrete reason. */
const EQUIVALENT: Record<string, string> = {};

test("start order guards kill a seeded sample of code mutants of the gateway's start", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, START_OPERATORS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 8));
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("mutation_sample_empty:start-order");
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-start-order-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "the order in which the gateway starts (src/main.ts)", seed, candidates: candidates.length, excluded: EQUIVALENT, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "\u0000", "~")}`);
	expect(survivors).toEqual([]);
}, 280_000);
