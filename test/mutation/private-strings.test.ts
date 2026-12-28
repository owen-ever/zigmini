import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, importClosure, NUMBER_SHIFT, RELATIONAL_FLIP, sampleMutants, type Mutant, type MutantResult, runControl, runGuardsInChild, type GuardSpec, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS, ROOT } from "../unit/private-strings.guards.ts";

// Local only (bun run test:mutation, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.
// Copies the security engine into a matching temp tree, changes one line and runs the guards against that copy.

// Bug 603: the unmutated guard run takes about 1.1 s on this Mac (930 ms on 2026-12-07 with the same code): about 1000 ms of
// it is 80 git process starts of about 12 ms each, 66 from the scan code under test and 14 from the guards' git fixtures.
// The default 10 s mutant limit left that run at the edge of the one-tenth control rule, so it failed by machine state.
// A 20 s limit keeps the rule (the control must stay under 2 s) with the measured cost about 18 times inside the limit.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/private-strings.guards.ts"), guards: ["GUARDS", "REPO_GUARDS", "VERSION_GUARDS", "ENGINE_GUARDS", "MEMORY_GUARDS", "REPO_ALLOW_GUARDS"],
	timeoutMs: 20_000 };

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	"src/security/repo-scan.ts#boolean-flip#0#const files = execFileSync(\"git\", [\"-C\", root, \"ls-files\", \"-z\"], { maxBuffer: GIT_OUTPUT_LIMIT, windowsHide: true }).toString().split(\"\\0\").filter((file) => file !== \"\");":
		"windowsHide only keeps a console window from showing on Windows; the program that runs, its output and its exit code are the same, and a Mac ignores the option (test/unit/windows-hide.test.ts requires it at every site)",
	"src/security/repo-scan.ts#boolean-flip#0#const git = (args: string[], input?: string) => execFileSync(\"git\", [\"--git-dir\", gitDir, ...args], { input, maxBuffer: GIT_OUTPUT_LIMIT, windowsHide: true });":
		"windowsHide only keeps a console window from showing on Windows; the program that runs, its output and its exit code are the same, and a Mac ignores the option (test/unit/windows-hide.test.ts requires it at every site)",
	"src/security/repo-scan.ts#statement-deletion#0#if (hits.length === 0) return [];":
		"When findPrivate returns no hits, the remaining code only builds an unreturned local positions map and returns hits.map over an empty array. RULES and findPrivate's scanLine use the same patterns, captures, entropy and allow predicates, so no accepted RULES capture can call canonicalSecurityValue in this branch. Binary-only PATTERNS may populate the local map but cannot affect the returned empty array. matchAll does not mutate the shared regexes, and the other helpers are pure. Removing the shortcut changes only work and allocation, not findings, exceptions or external state for valid scanner inputs.",
	"src/security/repo-scan.ts#relational-flip#0#index < lines.indexOf(\"\") && /^(?:author|committer|tagger) /.test(line) ? \" \".repeat(line.length) : line).join(\"\\n\")) : body;":
		"At the first empty separator line, the identity-header regex cannot match. Changing < to <= therefore preserves that empty line; every other line has the same predicate.",
	"src/security/repo-scan.ts#number-shift#0#let end = -1;": "end is only compared with < 0 after the search; -1 and -2 both mean not found",
	"src/security/repo-scan.ts#relational-flip#0#for (let at = from; at < end; at += window) {":
		"at only equals end after a window whose at + window >= end made it the last one: that decode already flushed the decoder and handled the carried run, so the extra pass decodes an empty subarray to an empty string and yields nothing (bug 455).",
	"src/security/repo-scan.ts#statement-deletion#0#return false;": "isBinary is only used as an if condition; without the statement it returns undefined, which is falsy like false",
	"src/security/repo-scan.ts#number-shift#1#const body = out.subarray(end + 1, end + 1 + Number(size));": "the one extra byte is always the newline git cat-file --batch writes after each object, so the scanned text only gains an empty last line",
	"src/security/repo-scan.ts#statement-deletion#0#if (name !== id) throw new Error(`private_scan_git_batch:${id}`);": "a check that git cat-file answered in order; git always does, so removing it changes no result (it is what kills the off-by-one mutants of the parser)",
	"src/security/repo-scan.ts#logical-flip#0#if (typeof parsed !== \"object\" || parsed === null || !(\"salt\" in parsed) || parsed.salt !== HASH_SALT":
		"JSON primitives and null cannot be valid hash objects. The changed initial predicate either rejects them later or throws at the salt in check; the enclosing catch maps both paths to the same private_scan_hashes_invalid error. Valid objects take the unchanged salt/hash checks.",
	"src/security/repo-scan.ts#logical-flip#1#|| !(\"hashes\" in parsed) || !Array.isArray(parsed.hashes)":
		"With && a present non-array hashes value is no longer rejected here, but JSON.parse never gives a non-array value an every method, so the next check (parsed.hashes.every) throws a TypeError, which the enclosing catch maps to the same private_scan_hashes_invalid error; a missing hashes key still fails both parts. Same result for missing, string, number, object, null, boolean, empty, invalid and valid hashes (work 57c21371, seed 580128265).",
	"src/security/repo-scan.ts#logical-flip#1#if (!value || !range || (rule.minEntropy !== undefined && entropy(value) < rule.minEntropy) || isAllowed(rule.id, value, ALLOW, file)) continue;":
		"Nonempty d-flag captures have ranges. This only adds below-entropy occurrence keys, which findPrivate already rejects for the same rule/value; entropy depends only on the value, so those keys are never read.",
};

async function runScriptMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-"));
	try {
		const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		const helpers = ["src/security/repo-scan.ts", "src/security/scan-cache.ts", "src/security/dex-strings.ts", "src/security/image-text.ts", "src/security/terms.ts", "src/security/baseline.ts",
			"src/runtime/paths.ts", "src/security-allow.ts", "src/security/secret-rules.ts", "src/security/secret-scan.rules.json", "src/security/secret-scan.allow.json"];
		for (const helper of [...helpers, ...importClosure(ROOT, helpers)]) {
			mkdirSync(join(dir, helper, ".."), { recursive: true });
			copyFileSync(join(ROOT, helper), join(dir, helper));
		}
		writeFileSync(join(dir, mutant.file), lines.join("\n"));
		return { ...mutant, ...await runGuardsInChild(SPEC, dir) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("privacy audit guard tests kill a seeded sample of security engine mutants", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 20);
	const budgetMs = 240_000;
	const candidates = enumerateMutants([...MUTATION_REGIONS,
		{ file: "src/security/repo-scan.ts", anchor: "function termOccurrences" },
		{ file: "src/security/repo-scan.ts", anchor: "function locatedPrivate" },
		{ file: "src/security/repo-scan.ts", anchor: "export function repoAllowable" },
	], [RELATIONAL_FLIP, NUMBER_SHIFT,
		{ name: "allow-substring", pattern: /values\.has\(normalizeTerm\(occurrence\.token\)\)/g,
			replace: () => "[...values].some((value) => normalizeTerm(occurrence.token).includes(value))" },
		{ name: "allow-hit-value", pattern: /normalizeTerm\(occurrence\.token\)/g, replace: () => "normalizeTerm(hit.value)" },
		{ name: "allow-any-occurrence", pattern: /hit\.occurrences!\.every/g, replace: () => "hit.occurrences!.some" },
		{ name: "allow-transport-scope", pattern: /entry\.scopes\.includes\("repo"\)/g, replace: () => 'entry.scopes.includes("transport")' },
		{ name: "allow-account-removal", pattern: /accounts\.has\(normalizeTerm\(entry\.value\)\)/g, replace: () => "false" },
		{ name: "allow-masking-offset", pattern: /const start = mapped\.starts\[at\], end = mapped\.ends\[at \+ hit\.value\.length - 1\];/g,
			replace: () => "const start = at, end = at + hit.value.length;" },
		{ name: "f2-archive-identity-removal", pattern: /file: `\$\{label\}\$\{hit\.file\.slice\(file\.length\)\}`/g,
			replace: () => "file: label" },
		{ name: "f2-allow-snapshot-removal", pattern: /allow = result\.file\.allow;/g, replace: () => "allow = [];" },
		{ name: "f2-empty-list-acceptance", pattern: /if \(terms\.length === 0\) throw new RepoScanError\("private_scan_baseline_empty", 3\);/g,
			replace: () => "" },
		{ name: "f2-empty-baseline-exit-change", pattern: /result\.error === "missing" \|\| result\.error === "empty"/g,
			replace: () => 'result.error === "missing"' },
		{ name: "f2-zip-error-entry-leak", pattern: /new RepoScanError\("private_scan_zip_method"\)/g,
			replace: () => "new RepoScanError(`private_scan_zip_method:${name}`)" },
		{ name: "archive-domain-bypass", pattern: /hit\.sourceId \?\? hit\.file/g, replace: () => "hit.file" },
		{ name: "archive-domain-name-cache", pattern: /const sourceId = Symbol\(\);/g,
			replace: () => "const sourceId = Symbol.for(entry.name);" },
		{ name: "archive-nested-domain-collapse", pattern: /sourceId: hit\.sourceId \?\? sourceId/g,
			replace: () => "sourceId" },
		{ name: "archive-per-hit-domain", pattern: /sourceId: hit\.sourceId \?\? sourceId/g,
			replace: () => "sourceId: Symbol()" },
	]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const critical = candidates.filter(({ operator, id, before }) => operator.startsWith("allow-") || operator.startsWith("f2-") || operator.startsWith("archive-")
		|| (operator === "relational-flip" && id.includes("#0#while (hit.value.length > 0"))
		|| (operator === "number-shift" && id.includes("#0#") && before.includes("while (from > 0")));
	expect(new Set(critical.filter(({ operator }) => operator.startsWith("allow-")).map(({ operator }) => operator)).size).toBe(6);
	expect(new Set(critical.filter(({ operator }) => operator.startsWith("f2-")).map(({ operator }) => operator)).size).toBe(5);
	expect(critical.filter(({ operator }) => operator.startsWith("archive-")).length).toBe(6);
	expect(count).toBeGreaterThanOrEqual(critical.length);
	const criticalIds = new Set(critical.map(({ id }) => id));
	const sample = [...critical, ...sampleMutants(candidates.filter(({ id }) => !criticalIds.has(id)), seed, count - critical.length)];
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC, runScriptMutant);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, budgetMs)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = await runScriptMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-private-strings-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "privacy audit src/security", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "\0", "~")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 300_000);
