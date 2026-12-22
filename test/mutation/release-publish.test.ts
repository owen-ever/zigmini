import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS } from "../unit/release-publish.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

const SPEC: GuardSpec = {
	module: join(import.meta.dir, "../unit/release-publish.guards.ts"),
	guards: ["GUARDS", "INSTALL_GUARDS"],
	copy: ["scripts"],
	timeoutMs: 30_000,
};

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"scripts/release-publish.ts#number-shift#3#if (value === undefined || !/^\\d{6,8}$/.test(value)) return \"--otp 에는 6~8자리 숫자 코드가 필요합니다\";":
		"changes only the digits in the human-readable usage message; the regex and the returned error kind stay the same",
	"scripts/release-publish.ts#number-shift#2#if (value === undefined || !/^\\d{6,8}$/.test(value)) return \"--otp 에는 6~8자리 숫자 코드가 필요합니다\";":
		"changes only the digits in the human-readable usage message; the regex and the returned error kind stay the same",
	"scripts/release-publish.ts#number-shift#0#out(`release-publish: 발행 메타데이터 검사 통과(로컬 캡처, 위치 필드·개인 문자열 0건, 업로드 바이트 = 검사한 tarball)`);":
		"changes only a digit in the human-readable success line; no machine reads it",
	"scripts/release-publish.ts#number-shift#0#writeFileSync(join(evidenceDir, \"publish.json\"), tildeHome(`${JSON.stringify(report, null, 2)}\\n`));":
		"changes only the JSON indentation of publish.json; the parsed evidence is the same",
	"scripts/release-publish.ts#number-shift#0#writeFileSync(join(evidenceDir, \"verify.json\"), tildeHome(`${JSON.stringify({ package: PACKAGE_NAME, version, createdAt: deps.now().toISOString(), tarballSha256, registry: check }, null, 2)}\\n`));":
		"bug 444: changes only the JSON indentation of verify.json; the parsed evidence is the same",
	"scripts/release-publish.ts#boolean-flip#1#rmSync(scratch, { recursive: true, force: true });":
		"scratch is made by mkdtempSync just before and always exists, so force has no effect",
	"scripts/release-publish.ts#number-shift#0#if (Array.isArray(value)) value.forEach((item, index) => leaves.push(...stringLeaves(item, `${path}[${index}]`, depth + 1)));":
		"depth is only compared with 0 (account fields at the top); depth + 2 is still above 0 for every nested value",
	"scripts/release-publish.ts#number-shift#0#leaves.push({ path: `${path}.${key}`, text: key }, ...stringLeaves(item, `${path}.${key}`, depth + 1));":
		"depth is only compared with 0 (account fields at the top); depth + 2 is still above 0 for every nested value",
};

test("bug 222 release-publish guards kill a seeded sample of code mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 600_000;
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, count);
	const first = sample[0];
	if (!first) throw new Error("release_publish_mutation_sample_empty");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(directory, { recursive: true });
	writeFileSync(join(directory, `release-publish-seed${seed}.json`),
		`${JSON.stringify({ target: "scripts/release-publish.ts", seed, candidates: candidates.length, excluded: EQUIVALENT, results, survivors }, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
}, 900_000);
