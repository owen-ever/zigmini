import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requireOperators, sampleMutants, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGION } from "../unit/android-build-lock.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// test/fixtures/mutation.ts mutates TypeScript under src/, so this run carries shell operators for android/build.sh.

const EQUIVALENT: Record<string, string> = {
	"statement-deletion#0#told=1": "only repeats the waiting message once per second; no lock behavior changes",
	"statement-deletion#0#sleep 1": "turns the bounded wait into a busy loop (CPU only); order, stale recovery and timeout are unchanged, and detecting it needs a timing assertion",
};
const ROOT = join(import.meta.dir, "../..");
const OPERATORS: readonly { name: string; pattern: RegExp; replace: (match: string) => string }[] = [
	{ name: "negation-removal", pattern: /! (?=mkdir|kill)/g, replace: () => "" },
	{ name: "test-flip", pattern: / -[nz] /g, replace: (m) => m === " -n " ? " -z " : " -n " },
	{ name: "equality-flip", pattern: / = /g, replace: () => " != " },
	{ name: "compare-flip", pattern: / -ge /g, replace: () => " -lt " },
	{ name: "exit-change", pattern: /exit 75/g, replace: () => "exit 0" },
	{ name: "status-change", pattern: /return "\$status"/g, replace: () => "return 0" },
	{ name: "filter-change", pattern: /volume=/g, replace: () => "name=" },
];
const DELETABLE = /^(?:rm -rf .*|rmdir .*|continue|told=1|acquire_lock|echo \$\$ .*|echo \$ids|sleep 1|exit 75)$/;

function enumerate(): Mutant[] {
	const lines = readFileSync(join(ROOT, MUTATION_REGION.file), "utf8").split("\n");
	const from = lines.findIndex((line) => line.startsWith(MUTATION_REGION.from));
	const to = lines.findIndex((line) => line.startsWith(MUTATION_REGION.to));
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
		if (DELETABLE.test(code)) add("statement-deletion", 0, before.replace(code, ":"));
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

test("bug 53/67 guard tests kill a seeded sample of shell mutants of the build.sh lock", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 10);
	const budgetMs = 240_000;
	const candidates = enumerate().filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	const control = await runShellMutant({ ...sample[0]!, id: "control", after: sample[0]!.before });
	expect(control.killedBy).toBeNull();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runShellMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-android-build-lock-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "bug 53/67 android/build.sh lock", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
