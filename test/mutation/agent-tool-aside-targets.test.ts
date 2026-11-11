import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-tool-aside-targets.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-tool-aside-targets.guards.ts") };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/agent/aside-target-routes.ts#return-change#0#if (Number(req.headers.get(\"content-length\") ?? 0) > BODY_LIMIT) return null;": "body()'s only caller refuses every non-record result the same way: a string has no candidateId, so the POST is the same 400 invalid_request as for null",
	"src/agent/aside-target-routes.ts#return-change#0#if (Buffer.byteLength(text) > BODY_LIMIT) return null;": "same as above: the string result has no candidateId and gives the same 400 invalid_request as null",
	"src/agent/aside-target-routes.ts#return-change#0#return null;": "the JSON parse failure path: a string result gives the same 400 invalid_request as null (no candidateId)",
	"src/agent/aside-target-routes.ts#statement-deletion#0#return null;": "deleting the catch's return makes body() return undefined, which `!input` refuses with the same 400 invalid_request as null",
};

test("294 D4 guard tests kill a seeded sample of code mutants of the aside tab picker routes", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 230_000;
	const all = enumerateMutants(MUTATION_REGIONS);
	const stale = Object.keys(EQUIVALENT).filter((id) => !all.some((mutant) => mutant.id === id));
	expect(stale).toEqual([]);
	const candidates = all.filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-tool-aside-targets-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "294 D4 aside tab picker routes (src/agent/aside-target-routes.ts)", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 280_000);
