import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, sampleMutants, type Mutant, type MutantResult, runControl, runGuardsInChild, type GuardSpec, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/tour-web.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// This run materializes the module, the spotlight it draws (web/spotlight.js), its i18n runtime, its dictionary and
// web/tooltip.js (the tour marks the page quiet through TIP_QUIET_ATTR, F3 V2) in a temporary tree.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/tour-web.guards.ts") };

// Empty on purpose: the Hangul particle check moved to web/i18n.js (bug 334 work), outside the regions mutated here.
const EQUIVALENT: Record<string, string> = {};
const ROOT = join(import.meta.dir, "../..");
/** The two files whose lines are mutated: one holds the mutant, the other is copied as it is. */
const MUTATED = ["web/tour.js", "web/spotlight.js"];

async function runWebMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-tour-web-"));
	try {
		for (const file of MUTATED) {
			const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
			if (file === mutant.file) {
				if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
				lines[mutant.line - 1] = mutant.after;
			}
			writeFileSync(join(dir, basename(file)), lines.join("\n"));
		}
		mkdirSync(join(dir, "i18n"), { recursive: true });
		writeFileSync(join(dir, "i18n.js"), readFileSync(join(ROOT, "web/i18n.js")));
		writeFileSync(join(dir, "i18n/tour.js"), readFileSync(join(ROOT, "web/i18n/tour.js")));
		writeFileSync(join(dir, "tooltip.js"), readFileSync(join(ROOT, "web/tooltip.js")));
		return { ...mutant, ...await runGuardsInChild(SPEC, dir) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("agent-ux todo 23 guard tests kill a seeded sample of code mutants of the first-run tour decisions in web/tour.js", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 120_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const stale = Object.keys(EQUIVALENT).filter((id) => !enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).some((mutant) => mutant.id === id));
	expect(stale).toEqual([]);
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC, runWebMutant);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runWebMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-tour-web-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "agent-ux todo 23 web/tour.js first-run tour", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 180_000);
