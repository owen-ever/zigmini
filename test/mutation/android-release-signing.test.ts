import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sampleMutants, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { GUARDS, MUTATION_REGIONS, REPO_FILES, type Files } from "../unit/android-release-signing.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// test/fixtures/mutation.ts mutates TypeScript under src/, so this run carries shell and Kotlin operators for
// android/build.sh and android/app/build.gradle.kts.

const EQUIVALENT: Record<string, string> = {
	"statement-deletion#0#android/build.sh:DOCKER_EXTRA=() # release 서명 마운트 등 추가 docker 인자": "the initial empty array is redundant: docker_run expands it with the unset-safe ${DOCKER_EXTRA[@]+...} form and the release case assigns it before use, so an unset array behaves the same",
};
const ROOT = join(import.meta.dir, "../..");
const FILE_PATHS = { script: "android/build.sh", gradle: "android/app/build.gradle.kts" } as const;

type Operator = { name: string; pattern: RegExp; replace: (match: string) => string };
const SHELL_OPERATORS: readonly Operator[] = [
	{ name: "negation-removal", pattern: /! (?=\[|mkdir)/g, replace: () => "" },
	{ name: "test-flip", pattern: / -[nzf] /g, replace: (m) => (m === " -n " ? " -z " : m === " -z " ? " -n " : " -d ") },
	{ name: "exit-change", pattern: /exit 1/g, replace: () => "exit 0" },
	{ name: "readonly-removal", pattern: /:ro/g, replace: () => "" },
	{ name: "mount-flip", pattern: /-v /g, replace: () => "-e " },
	{ name: "volume-pattern", pattern: /volume:\*\/\*/g, replace: () => "volume:*" },
	{ name: "path-change", pattern: /apk\/release\/app-release\.apk|dist\/zigmini\.apk|build-tools\/35\.0\.0/g, replace: (m) => `${m}x` },
	{ name: "variable-rename", pattern: /ZIGMINI_ANDROID_(?:KEY_ALIAS|KEY_PASSWORD_FILE|STORE_PASSWORD_FILE)/g, replace: (m) => `${m}_X` },
	{ name: "task-change", pattern: /:app:assembleRelease/g, replace: () => ":app:assembleDebug" },
	{ name: "arg-change", pattern: /verify --print-certs/g, replace: () => "verify" },
];
const GRADLE_OPERATORS: readonly Operator[] = [
	{ name: "empty-flip", pattern: /isEmpty\(\)/g, replace: () => "isNotEmpty()" },
	{ name: "not-empty-flip", pattern: /isNotEmpty\(\)/g, replace: () => "isEmpty()" },
	{ name: "and-or", pattern: / && /g, replace: () => " || " },
	{ name: "trim-removal", pattern: /\.trim\(\)/g, replace: () => "" },
	{ name: "release-to-debug", pattern: /getByName\("release"\)/g, replace: () => 'getByName("debug")' },
	{ name: "name-change", pattern: /"ZIGMINI_ANDROID_[A-Z_]+"/g, replace: (m) => `${m.slice(0, -1)}_X"` },
	{ name: "getenv-change", pattern: /\.orEmpty\(\)/g, replace: () => '.ifEmpty { "x" }' },
	{ name: "pattern-change", pattern: /\(assemble\|bundle\|package\|sign\)Release/g, replace: () => "(bundle|package|sign)Release" },
	{ name: "throw-removal", pattern: /throw GradleException\(/g, replace: () => "println(" },
	{ name: "project-filter", pattern: /it\.project == project && /g, replace: () => "" },
];
const SHELL_DELETABLE = /^(?:DOCKER_EXTRA=\(\)(?: #.*)?|mkdir -p .*|cp .*|shasum .*|run .*|echo .*|volume=.*|container_keystore=.*|keystore=.*|DOCKER_EXTRA=\(.*|DOCKER_EXTRA\+=\(.*|-e ZIGMINI.*|-v .*)$/;

function enumerate(): Mutant[] {
	const mutants: Mutant[] = [];
	for (const region of MUTATION_REGIONS) {
		const file = FILE_PATHS[region.file];
		const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
		const from = lines.findIndex((line) => line.startsWith(region.from));
		const to = lines.findIndex((line, i) => i > from && line.startsWith(region.to));
		if (from < 0 || to < from) throw new Error(`mutation_region_missing ${file} ${region.from}`);
		const operators = region.file === "script" ? SHELL_OPERATORS : GRADLE_OPERATORS;
		for (let i = from; i < to; i++) {
			const before = lines[i]!;
			const code = before.trim();
			if (!code || code.startsWith("#") || code.startsWith("//")) continue;
			const add = (operator: string, n: number, after: string) => {
				if (after !== before) mutants.push({ id: `${operator}#${n}#${file}:${code}`, file, line: i + 1, operator, before, after });
			};
			for (const { name, pattern, replace } of operators) {
				let n = 0;
				for (const m of before.matchAll(pattern)) add(name, n++, before.slice(0, m.index!) + replace(m[0]) + before.slice(m.index! + m[0].length));
			}
			if (region.file === "script" && SHELL_DELETABLE.test(code)) add("statement-deletion", 0, before.replace(code, ":"));
			if (region.file === "gradle" && /^(?:val |storeFile|keyAlias|storePassword|keyPassword|signingConfig = )/.test(code)) add("statement-deletion", 0, before.replace(code, ""));
		}
	}
	return mutants;
}

async function runMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-sign-"));
	try {
		const files: { -readonly [K in keyof Files]: string } = { ...REPO_FILES };
		const key = mutant.file === FILE_PATHS.script ? "script" : "gradle";
		const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
		lines[mutant.line - 1] = mutant.after;
		const copy = join(dir, key === "script" ? "build.sh" : "build.gradle.kts");
		writeFileSync(copy, lines.join("\n"));
		files[key] = copy;
		for (const guard of GUARDS) {
			try {
				await guard.run(files);
			} catch (error) {
				return { ...mutant, killedBy: `${guard.name}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}` };
			}
		}
		return { ...mutant, killedBy: null };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("Todo 21 guard tests kill a seeded sample of mutants of build.sh release and the Gradle release signing block", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 10);
	const budgetMs = 280_000;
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
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-android-release-signing-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "Todo 21 android release signing", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
