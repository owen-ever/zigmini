import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { BIN_FILE, LAUNCHER_GUARDS, MUTATION_REGIONS, ROOT, SHAPE_FILE, SHAPE_GUARDS, type Shape } from "../unit/package-shape.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Two targets: scripts/package-shape.ts (TypeScript, mutated by the shared enumerator) and bin/zigmini (shell, mutated here).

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
		const file = join(dir, "package-shape.ts");
		writeFileSync(file, lines.join("\n"));
		let shape: Shape;
		try {
			shape = await import(file) as Shape;
		} catch (error) {
			return { ...mutant, killedBy: `load: ${error instanceof Error ? error.message : String(error)}` };
		}
		for (const guard of SHAPE_GUARDS) {
			try {
				await guard.run(shape);
			} catch (error) {
				return { ...mutant, killedBy: `${guard.name}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}` };
			}
		}
		return { ...mutant, killedBy: null };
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
		const control = await runMutant({ ...any, id: `control-${file}`, after: any.before });
		expect(control.killedBy).toBeNull();
	}
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (performance.now() - started > budgetMs) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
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
