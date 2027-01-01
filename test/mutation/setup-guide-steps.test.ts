import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationOperator, NUMBER_SHIFT, overBudget, runControl, runMutant, sampleMutants } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS } from "../unit/setup-guide-steps.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Improvement 1033: real mutants of the list of states of /setup, of how the page's state is found, and of how the guide follows it.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/setup-guide-steps.guards.ts"), copy: ["web"], timeoutMs: 60_000 };
/** A state that is taken out of the list: a person in it would have no guide. */
const STATE_DROP: MutationOperator = { name: "state-drop", pattern: /^\t\tObject\.freeze\(\{ id: "[^"]+", when: .*\}\),$/g, replace: () => "" };
/** A state of the installer page, which names its state itself: setup-guide-web.test.ts has the mutants of those. */
const OTHER_PAGE = /^\t\tObject\.freeze\(\{ id: "[^"]+", kind: /;
const EQUIVALENT: Record<string, string> = {};

test("setup guide guards kill a fresh seeded sample of mutants of the states of /setup", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants(MUTATION_REGIONS, [NUMBER_SHIFT, STATE_DROP]).filter((mutant) => !(mutant.id in EQUIVALENT) && !OTHER_PAGE.test(mutant.before));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 24));
	if (sample.length === 0) throw new TypeError("setup_guide_steps_mutation_candidates_missing");
	console.log(`MUTATION_SEED bundle=setup-guide-steps seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	const control = await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 1_500_000)) throw new TypeError("setup_guide_steps_mutation_budget_exceeded");
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null).map((result) => result.id);
	const watched = GUARDS.filter((guard) => results.some((result) => result.killedBy?.startsWith(`${guard.name}:`))).map((guard) => guard.name);
	const ms = Math.round(performance.now() - started);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `${new Date().toISOString().replaceAll(":", "")}-setup-guide-steps-seed${seed}.json`), `${JSON.stringify({
		target: "setup-guide-steps", seed, count: sample.length, candidates: candidates.length, excluded: EQUIVALENT, control, ms, results, survivors, watched }, null, 2)}\n`);
	console.log(`MUTATION_RESULT bundle=setup-guide-steps seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	expect(survivors).toEqual([]);
}, 1_800_000);
