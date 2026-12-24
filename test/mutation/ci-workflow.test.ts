import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireOperators, sampleMutants, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS, ROOT } from "../unit/ci-workflow.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all. ZGW_MUTATION_SEED replays a run.
// test/fixtures/mutation.ts mutates TypeScript under src/, so this run carries YAML/shell operators for ci.yml.

const EQUIVALENT: Record<string, string> = {};
const OPERATORS: readonly { name: string; pattern: RegExp; replace: (match: string) => string }[] = [
	{ name: "branch-swap", pattern: /\[main\]/g, replace: () => "[dev]" },
	{ name: "event-swap", pattern: /'workflow_dispatch'/g, replace: () => "'push'" },
	{ name: "logic-flip", pattern: /&&/g, replace: () => "||" },
	{ name: "equality-flip", pattern: / == /g, replace: () => " != " },
	{ name: "boolean-flip", pattern: /\b(?:true|false)\b/g, replace: (m) => m === "true" ? "false" : "true" },
	{ name: "number-shift", pattern: /timeout-minutes: \d+/g, replace: (m) => `timeout-minutes: ${Number(m.slice(17)) + 1}` },
	{ name: "type-change", pattern: /type: boolean/g, replace: () => "type: string" },
	{ name: "sha-slice", pattern: /0:8/g, replace: () => "0:7" },
	{ name: "radix-change", pattern: /16#/g, replace: () => "10#" },
	{ name: "flag-removal", pattern: / --frozen-lockfile| --all$/g, replace: () => "" },
	{ name: "command-change", pattern: /test:mutation --all$|test\/unit\/package-shape\.test\.ts$/g, replace: (m) => m === "test:mutation --all" ? "test:all" : "test/unit" },
];
const DELETABLE = /^(?:- run:|- uses:|- name:|run:|if:|timeout-minutes:|runs-on:|push:|pull_request:|workflow_dispatch:|branches:|inputs:|mutation:|type:|default:|description:)/;

function enumerate(): Mutant[] {
	const mutants: Mutant[] = [];
	for (const region of MUTATION_REGIONS) {
		const lines = readFileSync(join(ROOT, region.file), "utf8").split("\n");
		const from = lines.findIndex((line) => line.startsWith(region.from));
		const to = region.to === undefined ? lines.length : lines.findIndex((line, i) => i > from && line.startsWith(region.to!));
		if (from < 0 || to <= from) throw new Error(`mutation_region_missing: ${region.from}`);
		for (let i = from; i < to; i++) {
			const before = lines[i]!;
			const code = before.trim();
			if (!code || code.startsWith("#")) continue;
			const add = (operator: string, n: number, after: string) => {
				if (after !== before) mutants.push({ id: `${operator}#${n}#${i + 1}#${code}`, file: region.file, line: i + 1, operator, before, after });
			};
			for (const { name, pattern, replace } of OPERATORS) {
				let n = 0;
				for (const m of before.matchAll(pattern)) add(name, n++, before.slice(0, m.index!) + replace(m[0]) + before.slice(m.index! + m[0].length));
			}
			if (DELETABLE.test(code)) add("statement-deletion", 0, "");
		}
	}
	// Bug 752: an operator whose code is gone fails here instead of dropping out of the candidates.
	requireOperators(OPERATORS, mutants);
	return mutants;
}

async function runWorkflowMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-ci-"));
	try {
		const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
		lines[mutant.line - 1] = mutant.after;
		const path = join(dir, "ci.yml");
		writeFileSync(path, lines.join("\n"));
		for (const guard of GUARDS) {
			try {
				await guard.run(path);
			} catch (error) {
				return { ...mutant, killedBy: `${guard.name}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}` };
			}
		}
		return { ...mutant, killedBy: null };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("Todo 29 guard tests kill a seeded sample of mutants of the CI workflow", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 120_000;
	const candidates = enumerate().filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	const control = await runWorkflowMutant({ ...sample[0]!, id: "control", after: sample[0]!.before });
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runWorkflowMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-ci-workflow-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "Todo 29 .github/workflows/ci.yml", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 180_000);
