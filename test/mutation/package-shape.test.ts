import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { enumerateMutants, importClosure, sampleMutants, type Mutant, type MutantResult, runControl, runGuardsInChild, type GuardSpec, overBudget } from "../fixtures/mutation.ts";
import { BIN_FILE, LAUNCHER_GUARDS, MUTATION_REGIONS, ROOT, SHAPE_FILE, SHAPE_GUARDS } from "../unit/package-shape.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Two targets: scripts/package-shape.ts (TypeScript, mutated by the shared enumerator) and bin/zigmini (shell, mutated here).

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/package-shape.guards.ts"), guards: ["SHAPE_GUARDS"] };

const EQUIVALENT: Record<string, string> = {};

const SHELL_OPERATORS: readonly { name: string; pattern: RegExp; replace: (match: string) => string }[] = [
	{ name: "negation-removal", pattern: /! (?=command)/g, replace: () => "" },
	{ name: "equality-flip", pattern: / != /g, replace: () => " = " },
	{ name: "or-flip", pattern: / \|\| /g, replace: () => " && " },
	{ name: "exit-change", pattern: /exit (?:2|127)/g, replace: () => "exit 0" },
	{ name: "link-test-flip", pattern: /\[ -L /g, replace: () => "[ ! -L " },
	{ name: "parent-change", pattern: /\/\.\./g, replace: () => "/." },
	{ name: "stderr-drop", pattern: / >&2/g, replace: () => "" },
];
const SHELL_DELETABLE = /^(?:self=.*|dir=.*|target=.*|root=.*|exec bun .*)$/;

function enumerateShell(): Mutant[] {
	const lines = readFileSync(join(ROOT, BIN_FILE), "utf8").split("\n");
	const mutants: Mutant[] = [];
	lines.forEach((before, i) => {
		const code = before.trim();
		if (!code || code.startsWith("#")) return;
		const add = (operator: string, n: number, after: string) => {
			if (after !== before) mutants.push({ id: `${BIN_FILE}#${operator}#${n}#${code}`, file: BIN_FILE, line: i + 1, operator, before, after });
		};
		for (const { name, pattern, replace } of SHELL_OPERATORS) {
			let n = 0;
			for (const m of before.matchAll(pattern)) add(name, n++, before.slice(0, m.index!) + replace(m[0]) + before.slice(m.index! + m[0].length));
		}
		if (SHELL_DELETABLE.test(code)) add("statement-deletion", 0, before.replace(code, ":"));
	});
	return mutants;
}

async function runMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-"));
	try {
		const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		if (mutant.file === BIN_FILE) {
			const script = join(dir, "zigmini");
			writeFileSync(script, lines.join("\n"));
			for (const guard of LAUNCHER_GUARDS) {
				try {
					await guard.run({ script });
				} catch (error) {
					return { ...mutant, killedBy: `${guard.name}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}` };
				}
			}
			return { ...mutant, killedBy: null };
		}
		for (const path of [SHAPE_FILE, ...importClosure(ROOT, [SHAPE_FILE])]) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			cpSync(join(ROOT, path), join(dir, path));
		}
		writeFileSync(join(dir, SHAPE_FILE), lines.join("\n"));
		return { ...mutant, ...await runGuardsInChild(SPEC, dir) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("package shape guard tests kill a seeded sample of mutants of package-shape.ts and bin/zigmini", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 240_000;
	const candidates = [...enumerateMutants(MUTATION_REGIONS), ...enumerateShell()].filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	for (const file of [SHAPE_FILE, BIN_FILE]) {
		const any = candidates.find((mutant) => mutant.file === file)!;
		await runControl(any, SPEC, runMutant);
	}
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-package-shape-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "npm-distribution Todo 4 scripts/package-shape.ts and bin/zigmini", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
