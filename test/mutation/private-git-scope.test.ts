import { expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runControl, runGuardsInChild, sampleMutants, type GuardSpec, type Mutant, type MutantResult } from "../fixtures/mutation.ts";
import { ROOT, SCRIPT_FILE } from "../unit/private-strings.guards.ts";

// These four regressions each execute a different normal guard on a real changed source copy.
const CHANGES = [
	{ guard: "scope-old-only-head-and-merge", operator: "retain-historical",
		match: "const historical =", replacement: "\t\tconst historical = false;" },
	{ guard: "scope-detached-integrated-head", operator: "omit-head",
		match: "const roots =", replacement: "\tconst roots = [...new Set(included.map(({ oid }) => oid))];" },
	{ guard: "scope-annotated-tag-message", operator: "omit-tags",
		match: "const roots =", replacement: '\tconst roots = [...new Set([...included.filter(({ ref }) => !ref.startsWith("refs/tags/")).map(({ oid }) => oid), ...(sourceSha ? [sourceSha] : [])])];' },
	{ guard: "scope-shared-history-and-blob", operator: "subtract-shared-history",
		match: 'for (const line of git(["rev-list",',
		replacement: '\tfor (const line of git(["rev-list", "--objects", "--stdin"], `${[...scope.roots, ...scope.excluded.map(({ oid }) => `^${oid}`)].join("\\n")}\\n`).toString().split("\\n")) {' },
] as const;

test("private Git scope guards kill four fresh-seed source regressions", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const lines = readFileSync(join(ROOT, SCRIPT_FILE), "utf8").split("\n");
	const candidates: Mutant[] = CHANGES.map((change) => {
		const index = lines.findIndex((line) => line.includes(change.match));
		const before = lines[index];
		if (before === undefined) throw new Error(`scope_mutation_anchor_missing:${change.operator}`);
		return { id: change.guard, file: SCRIPT_FILE, line: index + 1, operator: change.operator, before, after: change.replacement };
	});
	const sample = sampleMutants(candidates, seed, candidates.length);
	expect(sample.length).toBe(4);
	console.log(`SCOPE_MUTATION_SEED seed=${seed} candidates=4 sample=${sample.length} normalGuards=14 selectedGuards=4`);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (performance.now() - started > 60_000) throw new Error("scope_mutation_budget_exceeded");
		// The existing child stops at its first failed guard. Selecting exactly one proves this guard actually runs.
		const spec: GuardSpec = { module: join(ROOT, "test/unit/private-git-scope.guards.ts"), only: mutant.id, timeoutMs: 5_000 };
		const run = async (candidate: Mutant): Promise<MutantResult> => {
			const dir = mkdtempSync(join(tmpdir(), "zgw-private-git-mutant-"));
			try {
				const changed = [...lines];
				changed[candidate.line - 1] = candidate.after;
				writeFileSync(join(dir, "private-strings.ts"), changed.join("\n"));
				for (const helper of ["dex-strings.ts", "secret-rules.ts", "secret-scan.rules.json", "secret-scan.allow.json"])
					copyFileSync(join(ROOT, "scripts", helper), join(dir, helper));
				return { ...candidate, ...await runGuardsInChild(spec, dir) };
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		};
		await runControl(mutant, spec, run);
		const result = await run(mutant);
		console.log(`SCOPE_MUTANT ${JSON.stringify(result)}`);
		expect(result.verdict).toBe("killed");
		expect(result.killedBy?.startsWith(`${mutant.id}: `)).toBe(true);
		results.push(result);
	}
	expect(new Set(results.map(({ killedBy }) => killedBy)).size).toBe(4);
	console.log(`SCOPE_MUTATION_RESULT seed=${seed} killed=${results.length}/4 survivors=0 actualNormalGuards=4/14`);
}, 90_000);
