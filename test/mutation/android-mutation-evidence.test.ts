import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireOperators, sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGION } from "../unit/android-mutation-evidence.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// test/fixtures/mutation.ts mutates TypeScript under src/, so this run carries shell operators for the bug 610 evidence copy
// in the mutation branch of android/build.sh.

const EQUIVALENT: Record<string, string> = {};
const ROOT = join(import.meta.dir, "../..");
const OPERATORS: readonly { name: string; pattern: RegExp; replace: (match: string) => string }[] = [
	{ name: "negation-drop", pattern: /\[\[ ! /g, replace: () => "[[ " },
	{ name: "end-anchor-drop", pattern: /\+\$ \]\]/g, replace: () => "+ ]]" },
	{ name: "start-anchor-drop", pattern: /=~ \^/g, replace: () => "=~ " },
	{ name: "status-test-flip", pattern: /-ne 0/g, replace: () => "-eq 0" },
	{ name: "status-value-change", pattern: /status=1/g, replace: () => "status=0" },
	{ name: "continue-drop", pattern: /\bcontinue\b/g, replace: () => ":" },
	{ name: "stderr-drop", pattern: / >&2/g, replace: () => "" },
];

function enumerate(): Mutant[] {
	const lines = readFileSync(join(ROOT, MUTATION_REGION.file), "utf8").split("\n");
	const from = lines.findIndex((line) => line.startsWith(MUTATION_REGION.from));
	const to = lines.findIndex((line, i) => i > from && line.startsWith(MUTATION_REGION.to));
	if (from < 0 || to < from) throw new Error("mutation_region_missing");
	const mutants: Mutant[] = [];
	for (let i = from; i < to; i++) {
		const before = lines[i]!;
		const code = before.trim();
		if (!code || code.startsWith("#")) continue;
		const add = (operator: string, n: number, after: string) => {
			if (after !== before) mutants.push({ id: `${operator}#${n}#${code}`, file: MUTATION_REGION.file, line: i + 1, operator, before, after });
		};
		for (const { name, pattern, replace } of OPERATORS) {
			let n = 0;
			for (const m of before.matchAll(pattern)) add(name, n++, before.slice(0, m.index!) + replace(m[0]) + before.slice(m.index! + m[0].length));
		}
		add("line-deletion", 0, ":");
	}
	// Bug 752: an operator whose code is gone fails here instead of dropping out of the candidates.
	requireOperators(OPERATORS, mutants);
	return mutants;
}

async function runShellMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-sh-"));
	try {
		const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
		lines[mutant.line - 1] = mutant.after;
		const script = join(dir, "build.sh");
		writeFileSync(script, lines.join("\n"));
		for (const guard of GUARDS) {
			try {
				await guard.run(script);
			} catch (error) {
				return { ...mutant, killedBy: `${guard.name}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}` };
			}
		}
		return { ...mutant, killedBy: null };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("bug 610 guard tests kill a seeded sample of shell mutants of the build.sh mutation evidence copy", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 10);
	const candidates = enumerate().filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	const control = await runShellMutant({ ...sample[0]!, id: "control", after: sample[0]!.before });
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		const result = await runShellMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-android-mutation-evidence-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 610 android/build.sh mutation evidence copy", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
