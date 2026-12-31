import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, sampleMutants, type Mutant, type MutantResult, runControl, runGuardsInChild, type GuardSpec, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/update-web.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// This run materializes the module, its i18n runtime, and its dictionary in a temporary tree.

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/update-web.guards.ts") };

const EQUIVALENT: Record<string, string> = {
	"web/update.js#number-shift#0#let newest = 0;":
		"newest is only counted up and compared for equality with a value that was read from it, so no caller can see where it started",
};
const ROOT = join(import.meta.dir, "../..");

async function runWebMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-update-web-"));
	try {
		const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		const target = join(dir, "update.js");
		writeFileSync(target, lines.join("\n"));
		mkdirSync(join(dir, "i18n"), { recursive: true });
		writeFileSync(join(dir, "i18n.js"), readFileSync(join(ROOT, "web/i18n.js")));
		writeFileSync(join(dir, "i18n/update.js"), readFileSync(join(ROOT, "web/i18n/update.js")));
		return { ...mutant, ...await runGuardsInChild(SPEC, dir) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("Todo 22 guard tests kill a seeded sample of code mutants of web/update.js", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	const budgetMs = 120_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		RELATIONAL_FLIP, NUMBER_SHIFT,
		{ name: "license-question-lost", pattern: /b\.code === "license_required"/g, replace: () => 'b.code === "consent_required"' },
		{ name: "license-text-not-checked", pattern: / && typeof license\.text === "string"/g, replace: () => "" },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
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
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-update-web-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "plan Todo 22 web/update.js", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 180_000);
