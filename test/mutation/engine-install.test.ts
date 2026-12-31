import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/engine-install.guards.ts";

const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/engine-install.guards.ts") };

const EQUIVALENT: Record<string, string> = {
	"src/engine/install.ts#boolean-flip#0#const proc = Bun.spawn(args, { cwd, env: childEnv(process.env, env), stdin: \"ignore\", stdout: \"pipe\", stderr: \"pipe\", signal, windowsHide: true });":
		"windowsHide only keeps a console window from showing on Windows; the program that runs, its output and its exit code are the same, and a Mac ignores the option (test/unit/windows-hide.test.ts requires it at every site)",
};

test("engine installer guards kill a fresh seeded sample of code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 16);
	if (!Number.isInteger(count) || count < 1 || count > 60) throw new Error("mutation_count_must_be_1_to_60");
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		RELATIONAL_FLIP,
		{ name: "final-executable-check-deletion", pattern: /candidateExecutable\(candidate\);/g, replace: () => "void 0;" },
		// Bug 983: which consent counts, and that it is recorded once.
		{ name: "license-comparison-flip", pattern: / (?:===|!==) (?=OMO_LICENSE_SHA256|NEXT_LICENSE_RECEIPT|LICENSE\)|before;)/g, replace: (m) => m === " === " ? " !== " : " === " },
		{ name: "license-and-or", pattern: / && (?=!engineLicenseAccepted|!options\.acceptLicense|options\.confirmLicense === undefined|acceptedText\()/g, replace: () => " || " },
		{ name: "first-consent-called-a-change", pattern: /return existsSync\(join\(home, LICENSE_RECEIPT\)\);/g, replace: () => "return true;" },
		{ name: "license-record-deletion", pattern: /writeLicenseReceipt\(home, [A-Z_]+, \{[^}]*\}\);/g, replace: () => "void 0;" },
		{ name: "schema-support-check-deletion", pattern: /assertStoreCompatible\(options\.agentDir, candidate\);/g, replace: () => "void 0;" },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error(`mutation_budget_exceeded:${seed}`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-engine-install-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "engine installer", seed, count, candidates: candidates.length, excluded: EQUIVALENT, results, survivors: survivors.map((result) => result.id) }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((result) => result.id)).toEqual([]);
}, 150_000);
