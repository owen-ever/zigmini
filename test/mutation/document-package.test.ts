import { expect, test } from "bun:test";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { selfTestProblems } from "../../scripts/package-shape.ts";
import { enumerateMutants, NUMBER_SHIFT, RELATIONAL_FLIP, requireTargets, runControl, runGuardsInChild, sampleMutants, type GuardSpec, type Mutant, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { MUTATION_REGIONS, ROOT, SHAPE_FILE } from "../unit/document-package.guards.ts";

// Local only (bun run test:mutation document-package); not part of test:all or CI. ZGW_MUTATION_SEED replays a run.

// These guards start more than 100 small helper processes, so one clean pass takes several seconds.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/document-package.guards.ts"), timeoutMs: 60_000 };
const EVIDENCE = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
const SEED = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

function evidence(name: string, value: unknown): void {
	mkdirSync(EVIDENCE, { recursive: true });
	writeFileSync(join(EVIDENCE, `${new Date().toISOString().replaceAll(":", "")}-${name}-seed${SEED}.json`), `${JSON.stringify(value, null, 2)}\n`);
}

async function runScriptMutant(mutant: Mutant): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-"));
	try {
		const lines = readFileSync(join(ROOT, SHAPE_FILE), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		mkdirSync(join(dir, "scripts"), { recursive: true });
		symlinkSync(join(ROOT, "src"), join(dir, "src"));
		for (const name of readdirSync(join(ROOT, "scripts"))) {
			if (`scripts/${name}` !== SHAPE_FILE) symlinkSync(join(ROOT, "scripts", name), join(dir, "scripts", name));
		}
		writeFileSync(join(dir, SHAPE_FILE), lines.join("\n"));
		return { ...mutant, ...await runGuardsInChild(SPEC, dir) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("guard tests kill a seeded sample of code mutants of the document package gate", async () => {
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 15);
	const candidates = enumerateMutants(MUTATION_REGIONS, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, SEED, count);
	console.log(`MUTATION_SEED seed=${SEED} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const started = performance.now();
	await runControl(sample[0]!, SPEC, runScriptMutant);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 130_000)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${SEED})`);
		const result = await runScriptMutant(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	console.log(`MUTATION_RESULT seed=${SEED} killed=${results.length - survivors.length}/${results.length}`);
	evidence("document-package", { target: SHAPE_FILE, seed: SEED, count, candidates: candidates.length, excluded: EQUIVALENT, results, survivors: survivors.map((survivor) => survivor.id) });
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 150_000);

const SELECTOR_RULES = [
	{ before: "catch { return null; }", after: ["catch { stat = { isFile: () => true, mode: 0o755 }; }", "catch { stat = { isFile: () => true, mode: 0o777 }; }"] },
	{ before: "!stat.isFile() || ", after: ["", "false || "] },
	{ before: "(stat.mode & 0o111) === 0", after: ["false", "(stat.mode & 0o111) === 1"] },
	{ before: '.digest("hex") !== options.expectedSha256', after: ['.digest("hex") === options.expectedSha256', '.digest("hex") === ""'] },
] as const;

function selectorVerdicts(load: typeof import("../../src/attachments/selector-port.ts"), dir: string): string[] {
	const good = join(dir, "good"), plain = join(dir, "plain"), link = join(dir, "link");
	writeFileSync(good, "#!/bin/sh\n");
	chmodSync(good, 0o755);
	writeFileSync(plain, "#!/bin/sh\n");
	chmodSync(plain, 0o644);
	symlinkSync(good, link);
	const expectedSha256 = new Bun.CryptoHasher("sha256").update("#!/bin/sh\n").digest("hex");
	const port = (executable: string, sha: string) => {
		try { return load.verifiedSelectorPort({ executable, expectedSha256: sha, runtimeHome: dir, generation: "g", current: () => true }) !== null; }
		catch { return true; }
	};
	return [port(good, expectedSha256) ? "" : "good-refused", port(join(dir, "absent"), expectedSha256) ? "absent-accepted" : "", port(plain, expectedSha256) ? "plain-accepted" : "",
		port(link, expectedSha256) ? "link-accepted" : "", port(good, "0".repeat(64)) ? "hash-accepted" : ""].filter(Boolean);
}

test.skipIf(process.platform !== "darwin")("selector verification refuses bad files, and real code mutants of it are caught", async () => {
	const source = readFileSync(join(ROOT, "src/attachments/selector-port.ts"), "utf8");
	const work = mkdtempSync(join(tmpdir(), "zgw-selector-mutant-"));
	const results: unknown[] = [];
	try {
		const run = async (index: number, text: string) => {
			const attachments = join(work, `r${index}`, "attachments");
			mkdirSync(attachments, { recursive: true });
			for (const name of ["host-selector.ts", "service.ts"]) symlinkSync(join(ROOT, "src/attachments", name), join(attachments, name));
			const file = join(attachments, "selector-port.ts");
			writeFileSync(file, text);
			const fixture = join(work, `f${index}`);
			mkdirSync(fixture);
			return selectorVerdicts(await import(file) as typeof import("../../src/attachments/selector-port.ts"), fixture);
		};
		expect(await run(0, source)).toEqual([]);
		for (const [index, rule] of SELECTOR_RULES.entries()) {
			expect(source.includes(rule.before)).toBe(true);
			const after = rule.after[(SEED >>> index) & 1]!;
			const killedBy = await run(index + 1, source.replace(rule.before, after));
			results.push({ before: rule.before, after, killedBy });
			console.log(`SELECTOR_MUTANT ${JSON.stringify(results.at(-1))}`);
			expect(killedBy.length).toBeGreaterThan(0);
		}
		evidence("selector-port", { seed: SEED, results, survivors: [] });
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}, 60_000);

const NATIVE_RULES = [
	{ name: "korean-support", before: 'korean = korean || supported.contains("ko-KR")', after: ['korean = false', 'korean = korean || supported.contains("xx-XX")'], problem: "ocr_unsupported:ko-KR" },
	{ name: "kernel-sandbox", before: "(deny default)", after: ["(allow default)", "(allow default)"], problem: "sandbox_failed" },
	{ name: "pdfkit-readiness", before: "PDFDocument(data: bytes as Data)?.pageCount == 1", after: ["PDFDocument(data: bytes as Data)?.pageCount == 2", "PDFDocument(data: bytes as Data)?.pageCount == 0"], problem: "pdfkit_not_ready" },
] as const;

// Bug 752: the anchor check of scripts/mutation-select.ts reads the regions of the first test and learns these texts here.
requireTargets([
	...SELECTOR_RULES.map(({ before }) => ({ file: "src/attachments/selector-port.ts", before })),
	...NATIVE_RULES.map(({ before }) => ({ file: "host/document-reader/DocumentRead.swift", before })),
]);

test.skipIf(process.platform !== "darwin")("the package gate rejects real self-test binaries mutated for language, sandbox and PDFKit", async () => {
	const source = readFileSync(join(ROOT, "host/document-reader/DocumentRead.swift"), "utf8");
	const work = mkdtempSync(join(tmpdir(), "document-reader-mutant-"));
	const results: unknown[] = [];
	try {
		copyFileSync(join(ROOT, "host/document-reader/Protocol.swift"), join(work, "Protocol.swift"));
		for (const [index, rule] of NATIVE_RULES.entries()) {
			expect(source.includes(rule.before)).toBe(true);
			const after = rule.after[(SEED >>> index) & 1]!;
			const folder = join(work, String(index));
			mkdirSync(folder);
			writeFileSync(join(work, "DocumentRead.swift"), source.replaceAll(rule.before, after));
			const output = join(folder, "document-reader");
			const built = Bun.spawnSync(["xcrun", "swiftc", "-parse-as-library", "-D", "DOCUMENT_READER_MAIN", "-target", "arm64-apple-macosx13.0", "-module-cache-path", join(work, "cache"),
				"Protocol.swift", "DocumentRead.swift", "-o", output, "-framework", "PDFKit", "-framework", "Vision", "-framework", "CoreText"], { cwd: work, stderr: "pipe" });
			expect(built.exitCode).toBe(0);
			const run = Bun.spawnSync([output, "--self-test"], { env: { HOME: work, TMPDIR: work, LANG: "en_US.UTF-8", PATH: "/nonexistent/no-compiler" }, stdout: "pipe", stderr: "pipe", timeout: 90_000 });
			const problems = selfTestProblems(run.exitCode, run.stdout.toString());
			results.push({ rule: rule.name, after, problems });
			console.log(`NATIVE_MUTANT ${JSON.stringify(results.at(-1))}`);
			expect(problems).toContain(rule.problem);
		}
		evidence("document-package-native", { seed: SEED, results, survivors: [] });
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}, 240_000);
