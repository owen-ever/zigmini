import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runControl, runMutant, sampleMutants, type GuardSpec, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";

const ROOT = join(import.meta.dir, "../..");
const SPEC: GuardSpec = {
	module: join(ROOT, "test/unit/private-image.guards.ts"),
	copy: ["scripts", "src/security", "src/runtime/paths.ts", "src/security-allow.ts"],
};
const IMAGE = "src/security/image-text.ts";
const SCAN = "src/security/repo-scan.ts";

// Bug 642: local-only semantic mutations of the picture reader and its call, sampled with a fresh seed.
// Guard assertions, not compilation failures, must kill each selected mutation.
const CHANGES = [
	[SCAN, "if (image !== null) return scanBinary(file, image, set);", "if (image !== null) return scanBinary(file, bytes, set);"],
	[SCAN, "const image = imageText(bytes);", "const image = null;"],
	[IMAGE, "const GAP = 4;", "const GAP = 0;"],
	[IMAGE, 'const PIXEL_CHUNKS: ReadonlySet<string> = new Set(["IDAT", "fdAT"]);', 'const PIXEL_CHUNKS: ReadonlySet<string> = new Set(["IDAT"]);'],
	[IMAGE, 'if (error instanceof Error && "code" in error) return null;', 'if (error instanceof Error && "code" in error) return new Uint8Array();'],
	[IMAGE, "if (keywordEnd < 0 || data[keywordEnd + 1] !== 0) return null;", "if (keywordEnd < 0) return null;"],
	[IMAGE, "return text === null ? null : [data.subarray(0, keywordEnd), text];", "return [data];"],
	[IMAGE, "if (translatedEnd < 0) return null;", ""],
	[IMAGE, "if (data[keywordEnd + 1] === 0) return [data];", "if (data[keywordEnd + 1] === 1) return [data];"],
	[IMAGE, "const text = data[keywordEnd + 2] === 0 ? inflated(body) : null;", "const text = inflated(body);"],
	[IMAGE, 'if (!/^[A-Za-z]{4}$/.test(type) || end > bytes.length || (at === PNG_SIGNATURE.length) !== (type === "IHDR")) return null;',
		'if (end > bytes.length || (at === PNG_SIGNATURE.length) !== (type === "IHDR")) return null;'],
	[IMAGE, 'if (!/^[A-Za-z]{4}$/.test(type) || end > bytes.length || (at === PNG_SIGNATURE.length) !== (type === "IHDR")) return null;',
		"if (!/^[A-Za-z]{4}$/.test(type) || end > bytes.length) return null;"],
	[IMAGE, "parts.push(bytes.subarray(end));", ""],
	[IMAGE, "if (!PIXEL_CHUNKS.has(type)) {", "if (true) {"],
	[IMAGE, "if (chunk === null) return null;", "if (chunk === null) return [];"],
	[IMAGE, "if (next !== 0 && (next < 0xd0 || next > 0xd7)) return at;", "if (next !== 0) return at;"],
	[IMAGE, "if (next !== 0 && (next < 0xd0 || next > 0xd7)) return at;", "if (next < 0xd0 || next > 0xd7) return at;"],
	[IMAGE, "if (bytes[at] !== 0xff) return null;", ""],
	[IMAGE, "if (marker === 0xff) {", "if (false) {"],
	[IMAGE, "parts.push(bytes.subarray(at + 2));", ""],
	[IMAGE, "at = marker === JPEG_SCAN ? scanDataEnd(bytes, end) : end;", "at = end;"],
	[IMAGE, "const png = PNG_SIGNATURE.every((value, index) => bytes[index] === value);", "const png = false;"],
	[IMAGE, "const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;", "const jpeg = false;"],
] as const;

test("private image guards kill fresh bounded source mutations", async () => {
	// Given: exact source-line mutations and a passing unchanged control.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : randomBytes(4).readUInt32LE();
	const candidates: Mutant[] = CHANGES.map(([file, before, after], index) => {
		const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
		const line = lines.findIndex((value) => value.trim() === before);
		const original = lines[line];
		if (original === undefined || line < 0) throw new Error(`mutation_anchor_missing:${index}`);
		return { id: `private-image-${index}`, file, line: line + 1, operator: "semantic-change", before: original, after };
	});
	const count = Math.min(CHANGES.length, Number(process.env.ZGW_MUTATION_COUNT ?? 12));
	const sample = sampleMutants(candidates, seed, count);
	const first = sample[0];
	if (!first) throw new Error("mutation_empty_sample");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	await runControl(first, SPEC);
	const started = performance.now();
	const results: MutantResult[] = [];
	// When: execute each changed source in the existing bounded supervisor.
	for (const mutant of sample) {
		if (overBudget(started, 180_000)) throw new Error("mutation_budget_exceeded");
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	// Then: every selected mutation dies from a behavior assertion, never a crash or timeout.
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(directory, { recursive: true });
	writeFileSync(join(directory, `private-image-seed${seed}.json`), `${JSON.stringify({
		seed, count, candidates: candidates.length, excluded: {}, results, survivors,
	}, null, 2)}\n`);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length}`);
	expect(survivors).toEqual([]);
	for (const result of results) {
		expect(result.verdict).toBe("killed");
		expect(result.killedBy?.startsWith("crash:")).toBe(false);
		expect(result.killedBy?.startsWith("load:")).toBe(false);
	}
}, 240_000);
