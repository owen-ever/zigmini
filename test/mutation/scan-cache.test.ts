import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runControl, runMutant, sampleMutants, type GuardSpec, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";

const ROOT = join(import.meta.dir, "../..");
const SCAN = "src/security/repo-scan.ts";
const CACHE = "src/security/scan-cache.ts";
const FINGERPRINT = "return sha256(JSON.stringify({ format: SCAN_CACHE_FORMAT, code, hashes: [...set.hashes].sort(), terms: [...set.terms].sort(), context: context ?? null }));";

// Improvement 472: each change breaks one promise of the clean-object record and names the guard that must catch it.
const CHANGES = [
	{ guard: "cache-second-run-reads-nothing", operator: "ignore-record", file: SCAN,
		match: "const pending = record === null ? checked", after: "\tconst pending = checked;" },
	{ guard: "cache-second-run-reads-nothing", operator: "read-trees", file: SCAN,
		match: "const checked = ids.filter((id) => types.get(id) !== \"tree\");", after: "\tconst checked = ids;" },
	{ guard: "cache-second-run-reads-nothing", operator: "never-save", file: SCAN,
		match: "const error = added === 0 && record.state === \"loaded\" ? null : saveCleanRecord(", after: "\t\tconst error = null;" },
	{ guard: "cache-second-run-reads-nothing", operator: "skip-rename", file: CACHE,
		match: "replaceFile(temporary, file);", after: "" },
	{ guard: "cache-old-secret-found-every-run", operator: "record-findings", file: SCAN,
		match: "results.set(id, found.map((hit) => ({ ...hit, file:",
		after: "\t\t\tif (record !== null) record.keys.add(cleanKey(id, file)); results.set(id, found.map((hit) => ({ ...hit, file: `${label}${hit.file.slice(file.length)}`," },
	{ guard: "cache-other-inputs-do-not-reuse", operator: "drop-context", file: SCAN,
		match: "const fingerprint = scanFingerprint(set, cache.context);",
		after: "\tconst fingerprint = scanFingerprint(set, null);" },
	{ guard: "cache-other-inputs-do-not-reuse", operator: "fingerprint-without-terms", file: CACHE,
		match: FINGERPRINT, after: `\t${FINGERPRINT.replace("terms: [...set.terms].sort(), ", "")}` },
	{ guard: "cache-other-inputs-do-not-reuse", operator: "fingerprint-without-hashes", file: CACHE,
		match: FINGERPRINT, after: `\t${FINGERPRINT.replace("hashes: [...set.hashes].sort(), ", "")}` },
	{ guard: "cache-other-inputs-do-not-reuse", operator: "fingerprint-without-context", file: CACHE,
		match: FINGERPRINT, after: `\t${FINGERPRINT.replace(", context: context ?? null", "")}` },
	{ guard: "cache-other-inputs-do-not-reuse", operator: "accept-other-fingerprint", file: CACHE,
		match: "if (lines[1] !== `fingerprint ${fingerprint}`)", after: "" },
	{ guard: "cache-code-change-does-not-reuse", operator: "fingerprint-without-code", file: CACHE,
		match: FINGERPRINT, after: `\t${FINGERPRINT.replace("code, ", "")}` },
	{ guard: "cache-code-change-does-not-reuse", operator: "no-import-walk", file: CACHE,
		match: "if (!/\\.ts$/.test(file)) continue;", after: "\t\tcontinue;" },
	{ guard: "cache-code-change-does-not-reuse", operator: "digest-names-only", file: CACHE,
		match: "hash.update(`${relative(root, file)}\\0`).update(body).update(\"\\0\");", after: "\t\thash.update(`${relative(root, file)}\\0`);" },
	{ guard: "cache-damaged-record-full-check", operator: "skip-body-hash", file: CACHE,
		match: "if (body === null || !keys.every((key) => KEY.test(key)) || sha256(keys.join(\"\\n\")) !== body[1]) {",
		after: "\tif (body === null || !keys.every((key) => KEY.test(key))) {" },
	{ guard: "cache-damaged-record-full-check", operator: "skip-key-shape", file: CACHE,
		match: "if (body === null || !keys.every((key) => KEY.test(key)) || sha256(keys.join(\"\\n\")) !== body[1]) {",
		after: "\tif (body === null || sha256(keys.join(\"\\n\")) !== body[1]) {" },
	{ guard: "cache-damaged-record-full-check", operator: "skip-format", file: CACHE,
		match: "if (lines[0] !== SCAN_CACHE_FORMAT || ", after: "\tif (!lines[1]?.startsWith(\"fingerprint \")) return { state: \"invalid\", keys: new Set() };" },
	{ guard: "cache-damaged-record-full-check", operator: "keep-temp", file: CACHE,
		match: "if (written) unlinkSync(temporary);", after: "" },
	{ guard: "cache-key-includes-name", operator: "key-without-name", file: CACHE,
		match: "return sha256(`${oid}\\0${name}`);", after: "\treturn sha256(oid);" },
] as const;

test("scan cache guards kill every fresh-seed change of the record code", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const sources = new Map([SCAN, CACHE].map((file) => [file, readFileSync(join(ROOT, file), "utf8").split("\n")]));
	const candidates: Mutant[] = CHANGES.map((change) => {
		const lines = sources.get(change.file)!;
		const index = lines.findIndex((line) => line.includes(change.match));
		if (index < 0 || lines.findIndex((line, at) => at > index && line.includes(change.match)) >= 0) throw new Error(`scan_cache_mutation_anchor:${change.operator}`);
		return { id: `${change.guard}#${change.operator}`, file: change.file, line: index + 1, operator: change.operator, before: lines[index]!, after: change.after };
	});
	const sample = sampleMutants(candidates, seed, candidates.length);
	expect(sample.length).toBe(CHANGES.length);
	console.log(`SCAN_CACHE_MUTATION_SEED seed=${seed} candidates=${candidates.length} sample=${sample.length}`);
	const spec = (guard: string): GuardSpec => ({ module: join(ROOT, "test/unit/scan-cache.guards.ts"), only: guard, copy: ["src/security"], timeoutMs: 20_000 });
	const controlled = new Set<string>();
	const results: MutantResult[] = [];
	const started = performance.now();
	for (const mutant of sample) {
		if (overBudget(started, 240_000)) throw new Error("scan_cache_mutation_budget_exceeded");
		const guard = mutant.id.split("#")[0]!;
		if (!controlled.has(guard)) {
			await runControl(mutant, spec(guard));
			controlled.add(guard);
		}
		const result = await runMutant(mutant, spec(guard));
		console.log(`SCAN_CACHE_MUTANT ${JSON.stringify(result)}`);
		results.push(result);
	}
	// A mutant survives when it is not killed, or killed by a guard other than the one it targets.
	const survivors = results.filter((result) => result.verdict !== "killed" || !result.killedBy?.startsWith(`${result.id.split("#")[0]}: `));
	const ms = Math.round(performance.now() - started);
	console.log(`SCAN_CACHE_MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} survivors=${survivors.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-scan-cache-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "Git object check clean-object record (src/security/repo-scan.ts, src/security/scan-cache.ts)", seed,
		candidates: candidates.length, excluded: {}, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(ROOT, ".")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 280_000);
