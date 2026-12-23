import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type Mutant, type MutantResult, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS as STATE_LINE_REGIONS } from "../unit/work-state-line-web.guards.ts";
import { MUTATION_REGIONS as TURN_STARTED_REGIONS } from "../unit/turn-started-web.guards.ts";

// Bugs 465 and 334 (work ad9fe476): the work card's state line fits its card, and the work-started line names the speaker.
// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const STATE_LINE: GuardSpec = { module: join(import.meta.dir, "../unit/work-state-line-web.guards.ts"), copy: ["web"] };
const TURN_STARTED: GuardSpec = { module: join(import.meta.dir, "../unit/turn-started-web.guards.ts"), copy: ["web"] };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	// Only U+AC00 (가) tells >= and > apart, and it has no final consonant: either branch gives 가.
	"web/i18n.js#relational-flip#0#const hangul = last >= 0xac00 && last <= 0xd7a3;":
		"가 is the only code point the two compare differently, and (0xac00 - 0xac00) % 28 === 0 picks 가 just like the non-Hangul branch",
	// Only units === 10.8 tells <= and < apart (e.g. ten Latin glyphs and five Hangul ones); the size branch then floors 100/10 to 10.
	"web/workstatus.js#relational-flip#0#if (units <= STATE_LINE.units) return { text, size: STATE_LINE.size, full: true };":
		"at units === STATE_LINE.units the next line computes size Math.floor(100) / 10 === 10 and returns the same { text, size: 10, full: true }",
};

test("web card line guards kill a seeded sample of state line and work-started line mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 270_000;
	const tagged = (mutants: Mutant[], spec: GuardSpec) => mutants.filter((mutant) => !(mutant.id in EQUIVALENT)).map((mutant) => ({ mutant, spec }));
	const candidates = [...tagged(enumerateMutants(STATE_LINE_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]), STATE_LINE), ...tagged(enumerateMutants(TURN_STARTED_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]), TURN_STARTED)];
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	for (const spec of [STATE_LINE, TURN_STARTED]) {
		const first = sample.find((item) => item.spec === spec);
		if (first) await runControl(first.mutant, spec);
	}
	const results: MutantResult[] = [];
	for (const { mutant, spec } of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, spec);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-web-card-lines-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bugs 465 and 334: work card state line and work-started line", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
