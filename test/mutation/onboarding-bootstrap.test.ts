import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, type BootstrapCheck } from "../unit/onboarding-bootstrap.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// test/fixtures/mutation.ts copies src/ only, so this run mutates test/fixtures/onboarding.ts itself.

const EQUIVALENT: Record<string, string> = {
	"boundary-shift#0#if (major !== 5) return major < 5;": "inside major !== 5, major <= 5 equals major < 5",
	"constant-change#1#if (major !== 5) return major < 5;": "inside major !== 5, an integer major < 6 equals major < 5",
	"boundary-shift#0#if (minor !== 1) return minor < 1;": "inside minor !== 1, minor <= 1 equals minor < 1",
	"constant-change#1#if (minor !== 1) return minor < 1;": "inside minor !== 1, an integer minor < 2 equals minor < 1",
};
const FILE = "test/fixtures/onboarding.ts";
const ROOT = join(import.meta.dir, "../..");
const OPERATORS: readonly { name: string; pattern: RegExp; replace: (match: string) => string }[] = [
	{ name: "compare-flip", pattern: / < /g, replace: () => " >= " },
	{ name: "boundary-shift", pattern: / < /g, replace: () => " <= " },
	{ name: "equality-flip", pattern: / !== /g, replace: () => " === " },
	{ name: "constant-change", pattern: /\b(?:30|5|1)\b(?=[;)])/g, replace: (m) => String(Number(m) + 1) },
	{ name: "return-true", pattern: /return .*;$/g, replace: () => "return true;" },
	{ name: "return-false", pattern: /return .*;$/g, replace: () => "return false;" },
];

function enumerate(): Mutant[] {
	const lines = readFileSync(join(ROOT, FILE), "utf8").split("\n");
	const mutants: Mutant[] = [];
	lines.forEach((before, i) => {
		if (!/^\t(?:if|return)/.test(before)) return;
		for (const { name, pattern, replace } of OPERATORS) {
			let n = 0;
			for (const m of before.matchAll(pattern)) {
				const after = before.slice(0, m.index!) + replace(m[0]) + before.slice(m.index! + m[0].length);
				if (after !== before) mutants.push({ id: `${name}#${n++}#${before.trim()}`, file: FILE, line: i + 1, operator: name, before, after });
			}
		}
	});
	return mutants;
}

async function runMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-onboarding-"));
	try {
		const lines = readFileSync(join(ROOT, FILE), "utf8").split("\n");
		lines[mutant.line - 1] = mutant.after;
		const file = join(dir, "onboarding.ts");
		writeFileSync(file, lines.join("\n"));
		const check = (await import(file) as { hasStartupOnboardingBootstrap: BootstrapCheck }).hasStartupOnboardingBootstrap;
		for (const guard of GUARDS) {
			try {
				guard.run(check);
			} catch (error) {
				return { ...mutant, killedBy: `${guard.name}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}` };
			}
		}
		return { ...mutant, killedBy: null };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("OMO 5.1.30 onboarding guard tests kill a seeded sample of code mutants of the bootstrap version check", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 10);
	const budgetMs = 30_000;
	const candidates = enumerate().filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	const control = await runMutant({ ...sample[0]!, id: "control", after: sample[0]!.before });
	expect(control.killedBy).toBeNull();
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
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-onboarding-bootstrap-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "OMO 5.1.30 onboarding bootstrap version check", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 60_000);
