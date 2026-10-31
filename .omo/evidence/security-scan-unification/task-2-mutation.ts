import { readFileSync } from "node:fs";
import { sampleMutants, runControl, runMutant, type Mutant, type GuardSpec } from "../../../test/fixtures/mutation.ts";

// Bounded semantic mutants of the new contract; the existing supervisor owns process and temp-tree cleanup.
const file = "src/security/repo-scan.ts";
const lines = readFileSync(file, "utf8").split("\n");
const changes = [
	['const ids = [...names.keys()].filter((id) => !exceptions.has(id));', 'const ids = [...names.keys()].filter((id) => exceptions.has(id));'],
	["const inScope = SCOPE_REF.test(ref);", "const inScope = !SCOPE_REF.test(ref);"],
	['return scanPrivateFiles(root, files.filter((file) => existsSync(join(root, file)) && !lstatSync(join(root, file)).isSymbolicLink()), set);',
		'return scanPrivateFiles(root, files.filter((file) => existsSync(join(root, file)) && lstatSync(join(root, file)).isSymbolicLink()), set);'],
	['if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw new RepoScanError("private_scan_hashes_invalid");', ""],
	["return { hashes, terms: [...terms, ...automatic], hashCount, listTerms: terms.length };",
		"return { hashes, terms, hashCount, listTerms: terms.length };"],
	["return { hashes, terms: [...terms, ...automatic], hashCount, listTerms: terms.length };",
		"return { hashes, terms: [...new Set([...terms, ...automatic])], hashCount, listTerms: terms.length };"],
	["return { ...hit, occurrences: occurrences.map((occurrence) => ({ ...occurrence, start: occurrence.start + offset, end: occurrence.end + offset })) };",
		"return { ...hit, occurrences: occurrences.map((occurrence) => ({ ...occurrence, start: occurrence.start, end: occurrence.end + offset })) };"],
	["return { ...hit, occurrences: occurrences.map((occurrence) => ({ ...occurrence, start: occurrence.start + offset, end: occurrence.end + offset })) };",
		"return { ...hit, occurrences: occurrences.map((occurrence) => ({ ...occurrence, start: occurrence.start + offset, end: occurrence.end })) };"],
	["const start = mapped.starts[at], end = mapped.ends[at + hit.value.length - 1];",
		"const start = at, end = mapped.ends[at + hit.value.length - 1];"],
	['const tokenCharacter = (at: number) => /[A-Za-z0-9\\uac00-\\ud7a3._%+@-]/.test(text[at] ?? "")',
		'const tokenCharacter = (at: number) => /[A-Za-z0-9\\uac00-\\ud7a3._@-]/.test(text[at] ?? "")'],
	["remember(rule.id, value, { start, end, token: canonicalSecurityValue(body, rule.id, offset + start, offset + end) });",
		"remember(rule.id, value, { start, end, token: value });"],
	["const value = match[rule.group ?? 0], range = match.indices?.[rule.group ?? 0];",
		"const value = match[rule.group ?? 0], range = match.indices?.[0];"],
	["const start = lineOffset + range[0], end = lineOffset + range[1];",
		"const start = lineOffset + match.index + match[0].indexOf(value), end = start + value.length;"],
	["const found = locatedPrivate(text, set, true, file, body, offset)",
		"const found = locatedPrivate(text, set, true, file, body, 0)"],
	["hashCount = hashes.size;", 'hashCount = "absent";'],
	['case "missing": throw new RepoScanError("private_scan_baseline_missing", 3);', 'case "missing": terms = []; break;'],
] as const;
const candidates: Mutant[] = changes.map(([before, after], index) => {
	const line = lines.findIndex((value) => value.trim() === before);
	const original = lines[line];
	if (original === undefined) throw new Error(`task_2_mutation_anchor_missing:${index}`);
	return { id: `task-2-semantic-${index}`, file, line: line + 1, operator: "semantic-change", before: original, after };
});
const seed = Math.floor(Math.random() * 2 ** 31);
const sample = sampleMutants(candidates, seed, candidates.length);
const spec: GuardSpec = {
	module: `${process.cwd()}/test/unit/private-strings.guards.ts`,
	guards: ["ENGINE_GUARDS", "REPO_GUARDS"],
	copy: ["src/security", "src/security-allow.ts", "src/runtime/paths.ts", "scripts/secret-rules.ts", "scripts/secret-scan.rules.json", "scripts/secret-scan.allow.json"],
	timeoutMs: 10_000,
};
const first = sample[0];
if (!first) throw new Error("task_2_no_mutants");
console.log(`MUTATION_SEED seed=${seed} sample=${sample.length}`);
await runControl(first, spec);
const results = [];
for (const mutant of sample) {
	const result = await runMutant(mutant, spec);
	results.push(result);
	console.log(`MUTANT ${JSON.stringify(result)}`);
}
const survivors = results.filter((result) => result.killedBy === null || result.killedBy.startsWith("load:") || result.killedBy.startsWith("crash:"));
console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} survivors=${survivors.length}`);
if (survivors.length > 0) process.exit(1);
