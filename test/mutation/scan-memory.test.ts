import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importClosure, requireTargets, runControl, runGuardsInChild, sampleMutants, type GuardSpec, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { ROOT, SCRIPT_FILE } from "../unit/private-strings.guards.ts";

// Bug 455: each change is a real source regression of the bounded scan; the guard named before "#" must kill it.
const BINARY = [
	{ guard: "binary-strings-match-one-decode-at-every-window", operator: "drop-carry",
		match: "carry = decoded.slice(tail);", replacement: "\t\t\tcarry = \"\";" },
	{ guard: "binary-strings-match-one-decode-at-every-window", operator: "decode-without-stream",
		match: "decoder.decode(bytes.subarray(at, Math.min(at + window, end)), { stream: !last });",
		replacement: "\t\t\tconst decoded = decoder.decode(bytes.subarray(at, Math.min(at + window, end)), { stream: false });" },
	{ guard: "binary-strings-match-one-decode-at-every-window", operator: "yield-trailing-run",
		match: "if (match.index >= complete) break;", replacement: "\t\t\t\tif (match.index > complete) break;" },
	{ guard: "binary-strings-match-one-decode-at-every-window", operator: "min-length-exclusive",
		match: "const PRINTABLE_RUN = /[\\x20-\\x7e\\uac00-\\ud7a3]{4,}/g;", replacement: "const PRINTABLE_RUN = /[\\x20-\\x7e\\uac00-\\ud7a3]{5,}/g;" },
	{ guard: "scan-binary-pieces-equal-the-one-piece-check", operator: "offset-without-separator",
		match: "\t\toffset += text.length + 1;", replacement: "\t\toffset += text.length;" },
	{ guard: "scan-binary-pieces-equal-the-one-piece-check", operator: "repeat-listed-occurrences",
		match: "if (seen.has(key)) continue;", replacement: "" },
	{ guard: "scan-binary-pieces-equal-the-one-piece-check", operator: "listed-in-text-order",
		match: "...set.terms.filter((term) => listed.has(term)).map(",
		replacement: "\t\t...[...listed.keys()].map((value) => ({ rule: \"private-list\", value, occurrences: listed.get(value) ?? [] }))," },
	{ guard: "scan-binary-pieces-equal-the-one-piece-check", operator: "others-before-homes",
		match: "\t\t...homes, ...others,", replacement: "\t\t...others, ...homes," },
	{ guard: "binary-strings-match-one-decode-at-every-window", operator: "decode-everything-before-yield",
		match: "if (tail === 0 && !last) {", replacement: "\t\t\tif (tail === 0 || !last) {" },
	{ guard: "scan-binary-pieces-end-at-the-character-budget", operator: "budget-inclusive",
		match: "if (chars > 0 && chars + run.length > textChars) check();", replacement: "\t\tif (chars > 0 && chars + run.length >= textChars) check();" },
	{ guard: "scan-binary-pieces-end-at-the-character-budget", operator: "budget-not-reset",
		match: "\t\tchars = 0;", replacement: "\t\tchars = 1;" },
	{ guard: "scan-binary-pieces-end-at-the-character-budget", operator: "budget-separator",
		match: "chars += run.length + 1;", replacement: "\t\tchars += run.length + 2;" },
	{ guard: "zip-entries-inflate-one-at-a-time", operator: "accept-any-method",
		match: "if (method !== 0 && method !== 8) throw new RepoScanError(\"private_scan_zip_method\");", replacement: "" },
] as const;

const PASS = [
	{ guard: "all-scope-reuses-unchanged-head-blobs", operator: "never-reuse",
		match: "const found = types.get(id) === \"blob\" ? pass?.tracked.get(trackedKey(id, file)) : undefined;",
		replacement: "\t\tconst found = undefined as readonly PrivateFinding[] | undefined;" },
	{ guard: "all-scope-reuses-unchanged-head-blobs", operator: "record-without-path",
		match: "pass?.tracked.set(trackedKey(blobId(bytes), file), found);", replacement: "\t\tpass?.tracked.set(trackedKey(blobId(bytes), \"\"), found);" },
	{ guard: "all-scope-reuses-unchanged-head-blobs", operator: "git-progress-stalls",
		match: "pass?.progress?.(\"git\", ++done, pending.length);", replacement: "\t\tpass?.progress?.(\"git\", done, pending.length);" },
	{ guard: "all-scope-reuses-unchanged-head-blobs", operator: "tracked-progress-lags",
		match: "pass?.progress?.(\"tracked\", index + 1, files.length);", replacement: "\t\tpass?.progress?.(\"tracked\", index, files.length);" },
	{ guard: "all-scope-reuses-unchanged-head-blobs", operator: "share-approval-domain",
		match: "...(hit.sourceId === undefined ? {} : { sourceId: domain(hit.sourceId) }) })));",
		replacement: "\t\t\t...(hit.sourceId === undefined ? {} : { sourceId: hit.sourceId }) })));" },
	{ guard: "all-scope-reuses-unchanged-head-blobs", operator: "report-reused-first",
		match: "for (const id of pending) findings.push(...results.get(id) ?? []);", replacement: "\tfor (const id of [...results.keys()]) findings.push(...results.get(id) ?? []);" },
	{ guard: "all-scope-reuses-unchanged-head-blobs", operator: "uncounted-reuse",
		match: "reused: pending.length - toRead.length,", replacement: "\t\t\tread: toRead.length, readBytes: bytes(toRead), reused: 0, added, saved: error === null, error });" },
	{ guard: "all-scope-reuses-unchanged-head-blobs", operator: "reused-clean-not-recorded",
		match: "\t\tif (found.length === 0) {", replacement: "\t\tif (found.length !== 0) {" },
] as const;

type Change = { readonly guard: string; readonly operator: string; readonly match: string; readonly replacement: string };

const HELPERS = ["src/security/repo-scan.ts", "src/security/scan-cache.ts", "src/security/dex-strings.ts", "src/security/image-text.ts", "src/security/terms.ts", "src/security/baseline.ts",
	"src/runtime/paths.ts", "src/security-allow.ts", "src/security/secret-rules.ts", "src/security/secret-scan.rules.json", "src/security/secret-scan.allow.json"];

async function killEveryChange(group: string, changes: readonly Change[]) {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const lines = readFileSync(join(ROOT, SCRIPT_FILE), "utf8").split("\n");
	const candidates: Mutant[] = changes.map((change) => {
		const index = lines.findIndex((line) => line.includes(change.match));
		const before = lines[index];
		if (before === undefined) throw new Error(`scan_memory_mutation_anchor_missing:${change.operator}`);
		return { id: `${change.guard}#${change.operator}`, file: SCRIPT_FILE, line: index + 1, operator: change.operator, before, after: change.replacement };
	});
	const sample = sampleMutants(candidates, seed, candidates.length);
	expect(sample.length).toBe(changes.length);
	console.log(`SCAN_MEMORY_MUTATION_SEED group=${group} seed=${seed} candidates=${candidates.length} sample=${sample.length}`);
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (overBudget(started, 120_000)) throw new Error("scan_memory_mutation_budget_exceeded");
		const guard = mutant.id.split("#")[0]!;
		const spec: GuardSpec = { module: join(ROOT, "test/unit/private-strings.guards.ts"), guards: ["MEMORY_GUARDS"], only: guard, timeoutMs: 10_000 };
		const run = async (candidate: Mutant): Promise<MutantResult> => {
			const dir = mkdtempSync(join(tmpdir(), "zgw-scan-memory-mutant-"));
			try {
				const changed = [...lines];
				changed[candidate.line - 1] = candidate.after;
				for (const helper of [...HELPERS, ...importClosure(ROOT, HELPERS)]) {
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
		console.log(`SCAN_MEMORY_MUTANT ${JSON.stringify(result)}`);
		results.push(result);
	}
	// A mutant survives when it is not killed, or killed by a guard other than the one it targets.
	const survivors = results.filter((result) => result.verdict !== "killed" || !result.killedBy?.startsWith(`${result.id.split("#")[0]}: `));
	const ms = Math.round(performance.now() - started);
	console.log(`SCAN_MEMORY_MUTATION_RESULT group=${group} seed=${seed} killed=${results.length - survivors.length}/${results.length} survivors=${survivors.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-scan-memory-${group}-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: `Bug 455 bounded scan, ${group} (src/security/repo-scan.ts)`, seed, candidates: candidates.length,
		excluded: {},
		ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(join(import.meta.dir, "../.."), ".")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}

// Bug 752: the texts of both tests. The anchor check of scripts/mutation-select.ts stops here; at the first sample it would miss the second list.
requireTargets([...BINARY, ...PASS].map(({ match }) => ({ file: SCRIPT_FILE, before: match, repeats: true })));

test("bounded binary and zip reading: guards kill every fresh-seed source regression", () => killEveryChange("binary", BINARY), 150_000);
test("all-scope blob reuse and progress: guards kill every fresh-seed source regression", () => killEveryChange("pass", PASS), 150_000);
