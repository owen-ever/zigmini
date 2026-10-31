import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runControl, runMutant, sampleMutants, type GuardSpec, type Mutant, type MutantResult } from "../fixtures/mutation.ts";

const ROOT = join(import.meta.dir, "../..");
const SPEC: GuardSpec = {
	module: join(ROOT, "test/unit/private-dex.guards.ts"),
	copy: ["scripts", "src/security", "src/runtime/paths.ts", "src/security-allow.ts"],
};
const DEX = "scripts/dex-strings.ts";
const SCAN = "scripts/private-strings.ts";

// Local-only semantic mutations of real source statements, sampled with a fresh seed.
// Guard assertions, not compilation failures, must kill each selected mutation.
const CHANGES = [
	[DEX, 'if (ids.count === 0 && (sections.size !== 2 || dataStart !== 112 || map !== dataStart || mapEnd !== map + 4 + mapCount * 12)) throw new DexFormatError("empty_strings");', ""],
	[DEX, 'const declared = new Set<string>();',
		'const declared = new Set(references.flatMap((method) => { const source = sources.get(method.type); return source ? [`${source.packageName}\\n${source.file}\\n${method.name}`] : []; }));'],
	[DEX, "const result = returns[view.getUint16(at + 2, true)];", "const result = returns[0];"],
	[DEX, "const result = shortType(uint(at + 4));", 'const result = "I";'],
	[DEX, 'if (!/^[VZBSCIJFDL][ZBSCIJFDL]*$/.test(shorty) || textAt(uint(at)) !== shorty) throw new DexFormatError("prototype_shorty");', ""],
	[DEX, "const parameters = uint(at + 8);", "const parameters = 0;"],
	[DEX, 'if (!method || method.type !== owner) throw new DexFormatError("method_owner");',
		'if (!method) throw new DexFormatError("method_owner");'],
	[DEX, 'if (noCode ? code !== 0 : !section || code % 4 !== 0 || code < section.offset || code > section.end - 16) throw new DexFormatError("method_code");', ""],
	[DEX, 'if (bytes[0] !== 100 || bytes[1] !== 101 || bytes[2] !== 120 || bytes[3] !== 10) return null;', "return null;"],
	[DEX, 'if (!/^dex\\n0(?:35|37|38|39|40)\\0$/.test(magic)) throw new DexFormatError("version");', ""],
	[DEX, 'if (uint(32) !== bytes.length || uint(36) !== 112 || uint(40) !== 0x12345678) throw new DexFormatError("header");', ""],
	[DEX, 'if (text.length !== length) throw new DexFormatError("string_length");', ""],
	[DEX, 'if (range.end - at > 3 || bytes.subarray(at, range.end).some((value) => value !== 0)) throw new DexFormatError("string_gap");', ""],
	[DEX, 'if (lead === 0) break;', 'if (lead === 0) return "";'],
	[DEX, "text += String.fromCharCode(unit);", 'text += "";'],
	[DEX, "if (part < 128) break;", "if (part === 0) break;"],
	[DEX, 'if (unit !== 0 && unit < 128) throw new DexFormatError("mutf8");', ""],
	[DEX, 'if ((second & 0xc0) !== 0x80) throw new DexFormatError("mutf8");', ""],
	[DEX, "unit = ((lead & 31) << 6) | (second & 63);", "unit = 65;"],
	[DEX, "const name = textAt(uint(at + 4));", 'const name = "getValue";'],
	[DEX, 'const sourcePackage = packageName !== undefined && file !== undefined && declared.has(`${packageName}\\n${file}\\n${getter}`) ? packageName : null;',
		"const sourcePackage = packageName ?? null;"],
	[DEX, 'const sourcePackage = packageName !== undefined && file !== undefined && declared.has(`${packageName}\\n${file}\\n${getter}`) ? packageName : null;',
		'const sourcePackage = packageName !== undefined && [...declared].some((entry) => entry.endsWith(`\\n${getter}`)) ? packageName : null;'],
	[DEX, 'return { text, sourcePackage };', 'return { text, sourcePackage: null };'],
	[SCAN, 'if (dex !== null) return dex.flatMap(({ text, sourcePackage }) => findPrivate(text, set, true, file)',
		'if (dex !== null) return dex.flatMap(({ text, sourcePackage }) => findPrivate("", set, true, file)'],
	[SCAN, '.filter((hit) => hit.rule !== "internal-host" || hit.value !== sourcePackage).map((hit) => ({ ...hit, file })));',
		'.filter((hit) => hit.rule !== "internal-host").map((hit) => ({ ...hit, file })));'],
	[SCAN, '.filter((hit) => hit.rule !== "internal-host" || hit.value !== sourcePackage).map((hit) => ({ ...hit, file })));',
		'.filter(() => sourcePackage === null).map((hit) => ({ ...hit, file })));'],
] as const;

test("private DEX guards kill fresh bounded source mutations", async () => {
	// Given: exact source-line mutations and a passing unchanged control.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : randomBytes(4).readUInt32LE();
	const candidates: Mutant[] = CHANGES.map(([file, before, after], index) => {
		const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
		const line = lines.findIndex((value) => value.trim() === before);
		const original = lines[line];
		if (original === undefined || line < 0) throw new Error(`mutation_anchor_missing:${index}`);
		return { id: `private-dex-${index}`, file, line: line + 1, operator: "semantic-change", before: original, after };
	});
	const count = Math.min(CHANGES.length, Number(process.env.ZGW_MUTATION_COUNT ?? 12));
	// Always exercise the two corrected invariants; sample the remaining source
	// changes with the fresh seed rather than relying on random inclusion of B1/B2.
	const required = candidates.slice(0, 2);
	const sample = [...required, ...sampleMutants(candidates.slice(2), seed, Math.max(0, count - required.length))];
	const first = sample[0];
	if (!first) throw new Error("mutation_empty_sample");
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=0`);
	await runControl(first, SPEC);
	const started = performance.now();
	const results: MutantResult[] = [];
	// When: execute each changed source in the existing bounded supervisor.
	for (const mutant of sample) {
		if (performance.now() - started > 180_000) throw new Error("mutation_budget_exceeded");
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	// Then: every selected mutation dies from a behavior assertion, never a crash or timeout.
	const survivors = results.filter((result) => result.killedBy === null);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(directory, { recursive: true });
	writeFileSync(join(directory, `private-dex-seed${seed}.json`), `${JSON.stringify({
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
