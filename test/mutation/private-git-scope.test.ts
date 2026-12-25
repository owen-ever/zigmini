import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importClosure, runControl, runGuardsInChild, sampleMutants, type GuardSpec, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { ROOT, SCRIPT_FILE } from "../unit/private-strings.guards.ts";

// Each regression executes a different normal guard on a real changed source copy.
const CHANGES = [
	{ guard: "scope-skips-other-branches", operator: "retain-every-ref",
		match: "const inScope =", replacement: "\t\tconst inScope = true;" },
	{ guard: "scope-skips-other-branches", operator: "unanchored-dev",
		match: "export const SCOPE_REF =", replacement: "export const SCOPE_REF = /^refs\\/(?:heads\\/dev|remotes\\/origin\\/dev|tags\\/.+)/;" },
	{ guard: "scope-skips-other-branches", operator: "any-remote-dev",
		match: "export const SCOPE_REF =", replacement: "export const SCOPE_REF = /^refs\\/(?:heads\\/dev|remotes\\/[^/]+\\/dev|tags\\/.+)$/;" },
	{ guard: "scope-retains-refs/heads/dev", operator: "omit-local-dev",
		match: "export const SCOPE_REF =", replacement: "export const SCOPE_REF = /^refs\\/(?:remotes\\/origin\\/dev|tags\\/.+)$/;" },
	{ guard: "scope-retains-refs/remotes/origin/dev", operator: "omit-origin-dev",
		match: "export const SCOPE_REF =", replacement: "export const SCOPE_REF = /^refs\\/(?:heads\\/dev|tags\\/.+)$/;" },
	{ guard: "scope-work-branch-and-dev-only", operator: "omit-work-head",
		match: "const roots =", replacement: "\tconst roots = [...new Set(included.map(({ oid }) => oid))];" },
	{ guard: "scope-detached-integrated-head", operator: "omit-head",
		match: "const roots =", replacement: "\tconst roots = [...new Set(included.map(({ oid }) => oid))];" },
	{ guard: "scope-annotated-tag-message", operator: "omit-tags",
		match: "const roots =", replacement: '\tconst roots = [...new Set([...included.filter(({ ref }) => !ref.startsWith("refs/tags/")).map(({ oid }) => oid), ...(sourceSha ? [sourceSha] : [])])];' },
	{ guard: "scope-shared-history-and-blob", operator: "subtract-shared-history",
		match: 'for (const line of git(["rev-list",',
		replacement: '\tfor (const line of git(["rev-list", "--objects", "--stdin"], `${[...scope.roots, ...scope.excluded.map(({ oid }) => `^${oid}`)].join("\\n")}\\n`).toString().split("\\n")) {' },
	{ guard: "scope-batches-read-every-object", operator: "drop-last-batch",
		match: "if (batch.length > 0) batches.push(batch);", replacement: "" },
	{ guard: "scope-batches-read-every-object", operator: "budget-exclusive",
		match: "if (batch.length > 0 && bytes + size > budget) {", replacement: "\t\tif (batch.length > 0 && bytes + size >= budget) {" },
	{ guard: "scope-batches-read-every-object", operator: "keep-batch-bytes",
		match: "\t\t\tbytes = 0;", replacement: "" },
	{ guard: "scope-batches-read-every-object", operator: "first-batch-only",
		match: "for (const batch of objectBatches([...versions.values()].flat(), sizes, batchBytes)) {",
		replacement: "\tfor (const batch of objectBatches([...versions.values()].flat(), sizes, batchBytes).slice(0, 1)) {" },
] as const;

test("private Git scope guards kill every fresh-seed source regression", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const lines = readFileSync(join(ROOT, SCRIPT_FILE), "utf8").split("\n");
	const candidates: Mutant[] = CHANGES.map((change) => {
		const index = lines.findIndex((line) => line.includes(change.match));
		const before = lines[index];
		if (before === undefined) throw new Error(`scope_mutation_anchor_missing:${change.operator}`);
		return { id: `${change.guard}#${change.operator}`, file: SCRIPT_FILE, line: index + 1, operator: change.operator, before, after: change.replacement };
	});
	const sample = sampleMutants(candidates, seed, candidates.length);
	expect(sample.length).toBe(CHANGES.length);
	console.log(`SCOPE_MUTATION_SEED seed=${seed} candidates=${candidates.length} sample=${sample.length} selectedGuards=${new Set(CHANGES.map(({ guard }) => guard)).size}`);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error("scope_mutation_budget_exceeded");
		// The existing child stops at its first failed guard. Selecting exactly one proves this guard actually runs.
		const guard = mutant.id.split("#")[0]!;
		const spec: GuardSpec = { module: join(ROOT, "test/unit/private-git-scope.guards.ts"), only: guard, timeoutMs: 5_000 };
		const run = async (candidate: Mutant): Promise<MutantResult> => {
			const dir = mkdtempSync(join(tmpdir(), "zgw-private-git-mutant-"));
			try {
				const changed = [...lines];
				changed[candidate.line - 1] = candidate.after;
				const helpers = ["src/security/repo-scan.ts", "src/security/scan-cache.ts", "src/security/dex-strings.ts", "src/security/image-text.ts", "src/security/terms.ts", "src/security/baseline.ts",
					"src/runtime/paths.ts", "src/security-allow.ts", "src/security/secret-rules.ts", "src/security/secret-scan.rules.json", "src/security/secret-scan.allow.json"];
				for (const helper of [...helpers, ...importClosure(ROOT, helpers)]) {
					mkdirSync(join(dir, helper, ".."), { recursive: true });
					copyFileSync(join(ROOT, helper), join(dir, helper));
				}
				writeFileSync(join(dir, candidate.file), changed.join("\n"));
				return { ...candidate, ...await runGuardsInChild(spec, dir) };
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		};
		await runControl(mutant, spec, run);
		const result = await run(mutant);
		console.log(`SCOPE_MUTANT ${JSON.stringify(result)}`);
		results.push(result);
	}
	// A mutant survives when it is not killed, or killed by a guard other than the one it targets.
	const survivors = results.filter((result) => result.verdict !== "killed" || !result.killedBy?.startsWith(`${result.id.split("#")[0]}: `));
	const ms = Math.round(performance.now() - started);
	console.log(`SCOPE_MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} survivors=${survivors.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-private-git-scope-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "Git object check scope: HEAD, dev, origin/dev and tags (src/security/repo-scan.ts)", seed,
		candidates: candidates.length, excluded: {}, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(join(import.meta.dir, "../.."), ".")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 150_000);
