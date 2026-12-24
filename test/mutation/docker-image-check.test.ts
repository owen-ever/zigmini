import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireOperators, sampleMutants, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS } from "../unit/docker-image-check.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// test/fixtures/mutation.ts mutates TypeScript under src/, so this run carries shell operators for scripts/docker-image-check.sh.

const EQUIVALENT: Record<string, string> = {};
const ROOT = join(import.meta.dir, "../..");
const OPERATORS: readonly { name: string; pattern: RegExp; replace: (match: string) => string }[] = [
	{ name: "test-flip", pattern: /\[ -[nz] /g, replace: (m) => (m === "[ -n " ? "[ -z " : "[ -n ") },
	{ name: "or-to-and", pattern: / \|\| fail/g, replace: () => " && fail" },
	{ name: "equality-flip", pattern: / = /g, replace: () => " != " },
	{ name: "grep-invert", pattern: /grep -q/g, replace: () => "grep -qv" },
	{ name: "exit-change", pattern: /exit 1$/g, replace: () => "exit 0" },
	{ name: "rc-change", pattern: /rc=1$/g, replace: () => "rc=0" },
	{ name: "retry-change", pattern: /seq 1 40/g, replace: () => "seq 1 0" },
	{ name: "port-change", pattern: /1878([01])/g, replace: (m) => `1879${m.slice(-1)}` },
	{ name: "bind-change", pattern: /-p "127\.0\.0\.1:/g, replace: () => '-p "0.0.0.0:' },
	{ name: "preset-change", pattern: /full-access/g, replace: () => "read-only" },
	{ name: "tag-change", pattern: /zigmini-gateway:qa-/g, replace: () => "zigmini-gateway:dev-" },
	{ name: "name-change", pattern: /zigmini-qa-\$STAMP/g, replace: () => "zigmini-gw-$STAMP" },
	{ name: "pin-path-change", pattern: /COMPAT=src\/engine\/compat\.json$/g, replace: () => "COMPAT=src/engine/compat.jsonx" },
	{ name: "field-change", pattern: /'"ok"'/g, replace: () => "'\"okk\"'" },
];
const DELETABLE = /^(?:docker rm -f .*|docker rmi -f .*|rm -rf "\$DATA"|trap cleanup EXIT|docker info .*|mkdir -p .*|echo "\$report" \| grep .*|\[ -n "\$healthy" \] \|\| fail .*)$/;

function enumerate(): Mutant[] {
	const mutants: Mutant[] = [];
	for (const region of MUTATION_REGIONS) {
		const lines = readFileSync(join(ROOT, region.file), "utf8").split("\n");
		const from = lines.findIndex((line) => line.startsWith(region.from));
		const to = lines.findIndex((line) => line.startsWith(region.to));
		if (from < 0 || to < from) throw new Error("mutation_region_missing");
		for (let i = from; i < to; i++) {
			const before = lines[i]!;
			const code = before.trim();
			if (!code || code.startsWith("#")) continue;
			const add = (operator: string, n: number, after: string) => {
				if (after !== before) mutants.push({ id: `${operator}#${n}#${code}`, file: region.file, line: i + 1, operator, before, after });
			};
			for (const { name, pattern, replace } of OPERATORS) {
				let n = 0;
				for (const m of before.matchAll(pattern)) add(name, n++, before.slice(0, m.index!) + replace(m[0]) + before.slice(m.index! + m[0].length));
			}
			if (DELETABLE.test(code)) add("statement-deletion", 0, before.replace(code, ":"));
		}
	}
	// Bug 752: an operator whose code is gone fails here instead of dropping out of the candidates.
	requireOperators(OPERATORS, mutants);
	return mutants;
}

function runShellMutant(mutant: Mutant): MutantResult {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-sh-"));
	try {
		const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		const script = join(dir, "docker-image-check.sh");
		writeFileSync(script, lines.join("\n"));
		for (const guard of GUARDS) {
			try {
				guard.run(script);
			} catch (error) {
				return { ...mutant, killedBy: `${guard.name}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}` };
			}
		}
		return { ...mutant, killedBy: null };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("Todo 39 guard tests kill a seeded sample of shell mutants of scripts/docker-image-check.sh", () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 15);
	const budgetMs = 240_000;
	const candidates = enumerate().filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	const control = runShellMutant({ ...sample[0]!, id: "control", after: sample[0]!.before });
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = runShellMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-docker-image-check-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "Todo 39 scripts/docker-image-check.sh", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
