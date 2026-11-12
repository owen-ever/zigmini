import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/agent-tool-aside-bind.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const LITERAL_FLIP: MutationOperator = {
	name: "aside-bind-literal-flip",
	pattern: /"borrowed"|"owned"|"write"|"edit"|"zgw_aside_tabs"|"ash_"/g,
	replace: (m) => ({ "\"borrowed\"": "\"owned\"", "\"owned\"": "\"borrowed\"", "\"write\"": "\"read\"", "\"edit\"": "\"read\"",
		"\"zgw_aside_tabs\"": "\"zgw_aside_list\"", "\"ash_\"": "\"x_\"" })[m]!,
};

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-tool-aside-bind.guards.ts"), copy: ["src", "host/omo-bridge", "assets"] };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("agent tool aside-bind guard tests kill a seeded sample of code mutants of the D4 carried target and the C1 filter", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 150_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [LITERAL_FLIP, RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("agent_tool_aside_bind_mutation_sample_empty");
	const started = performance.now();
	await runControl(first, SPEC);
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-tool-aside-bind-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "294 D4 carried Aside target and C1 write-instruction filter", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "\u0000", "~")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 240_000);
