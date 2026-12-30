import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS, PHONE_OPERATORS } from "../unit/work-chat-phones.guards.ts";

// Local only (bun run test:mutation, before a dev merge). ZGW_MUTATION_SEED replays a run. Every mutant of the app port's gate and of the
// removal of a phone (src/main.ts) runs as a real gateway process.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/work-chat-phones.guards.ts"), copy: ["src"], timeoutMs: 90_000 };
/** Mutants with no input that can observe them; each entry needs the concrete reason. */
const EQUIVALENT: Record<string, string> = {};

test("work chat phone guards kill a seeded sample of code mutants of the app port", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, PHONE_OPERATORS).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 6));
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("mutation_sample_empty:work-chat-phones");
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-work-chat-phones-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "the app port's gate and the removal of a phone (src/main.ts)", seed, candidates: candidates.length, excluded: EQUIVALENT, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "\u0000", "~")}`);
	expect(survivors).toEqual([]);
}, 280_000);
