import { test } from "bun:test";
import { AssertionError, strict as assert } from "node:assert";
import { randomInt } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build, cleanup, command, fixture, nativeBuild, owned, repo, sha } from "../fixtures/attachments/documents/native-harness.ts";
import { requireTargets } from "../fixtures/mutation.ts";
import { READER_GUARDS } from "../fixtures/attachments/documents/reader-guards.ts";
import { runCancelCheck, runResourceChecks } from "../fixtures/attachments/documents/resource-supervision.ts";

const tsRules = [
	{ before: "original.length > 10 * 1024 * 1024", after: ["original.length > 11 * 1024 * 1024", "original.length > 12 * 1024 * 1024"], watcher: 0 },
	{ before: "if (context.signal.aborted) throw", after: ["if (false) throw", "if (Boolean(0)) throw"], watcher: 1 },
	{ before: "if (!context.isCurrent()) throw", after: ["if (false) throw", "if (Boolean(0)) throw"], watcher: 2 },
] as const;
const nativeRules = [
	{ name: "kernel-default-denial", before: "(deny default)", after: ["(allow default)", "(allow default)"] },
	{ name: "exact-page-ceiling", before: "pdf.pageCount <= 300", after: ["pdf.pageCount <= 301", "pdf.pageCount <= 302"] },
	{ name: "exact-raster-edge", before: "1568 / max(width, height)", after: ["1700 / max(width, height)", "2000 / max(width, height)"] },
	{ name: "korean-ocr", before: 'request.recognitionLanguages = ["ko-KR", "en-US"]', after: ['request.recognitionLanguages = ["en-US"]', 'request.recognitionLanguages = ["en-GB"]'] },
	{ name: "ocr-sandbox-narrow", before: '(subpath \\"\\(quoted)\\")', after: ['(subpath \\"/Users\\(quoted.prefix(0))\\")', '(subpath \\"/\\(quoted.prefix(0))\\")'] },
	{ name: "locked-code", before: "DocumentReadFailure.failed(.passwordRequired)", after: ["DocumentReadFailure.failed(.invalidPDF)", "DocumentReadFailure.failed(.ocrFailed)"] },
	{ name: "ocr-pixel-ceiling", before: "12_000_000", after: ["96_000_000", "48_000_000"] },
	{ name: "cp949-table", before: "CFStringEncodings.dosKorean.rawValue", after: ["CFStringEncodings.EUC_KR.rawValue", "CFStringEncodings.EUC_KR.rawValue"] },
] as const;
const supervisorRules = [
	{ name: "output-ceiling", before: "bytes > 16 * 1024 * 1024", after: ["bytes > 64 * 1024 * 1024", "bytes > 32 * 1024 * 1024"], watcher: "resource" },
	{ name: "text-ceiling", before: "bytes > 48 * 1024 || lines", after: ["bytes > 64 * 1024 || lines", "bytes > 96 * 1024 || lines"], watcher: "resource" },
	{ name: "image-ceiling", before: "decoded.length > 4 * 1024 * 1024", after: ["decoded.length > 8 * 1024 * 1024", "decoded.length > 16 * 1024 * 1024"], watcher: "resource" },
	{ name: "cancel-listener", before: 'context.signal.addEventListener("abort", abort, { once: true });', after: ["void abort;", "void abort, void 0;"], watcher: "cancel" },
] as const;
const READER = "src/attachments/document-reader.ts", NATIVE = "host/document-reader/DocumentRead.swift";
// Bug 752: the anchor check of scripts/mutation-select.ts stops here, before a build or a control.
requireTargets([
	...tsRules.map(({ before }) => ({ file: READER, before, repeats: true })),
	...nativeRules.map(({ before }) => ({ file: NATIVE, before, repeats: true })),
	...supervisorRules.map(({ before }) => ({ file: READER, before })),
]);

test("fresh native and supervisor code mutants are killed by actual behavior watchers", async () => {
	// Given: independently run real controls; no parser, authority or I/O success mocks.
	const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 32) : Number(process.env.ZGW_MUTATION_SEED);
	assert(Number.isSafeInteger(seed) && seed >= 0 && seed < 2 ** 32);
	const results: unknown[] = [];
	try {
		await build(); assert(owned);
		const manifest = await nativeBuild();
		const swift = readFileSync(join(repo, NATIVE), "utf8");
		const ts = readFileSync(join(repo, READER), "utf8");
		async function nativeWatchers(binary: string): Promise<string[]> {
			assert(owned);
			const killed: string[] = [];
			const request = async (name: string, operation: string) => command([binary],
				new TextEncoder().encode(JSON.stringify({ version: 1,
					requestId: "80000000-0000-4000-8000-000000000004",
					operation, originalBase64: Buffer.from(await fixture(name)).toString("base64"),
					options: { format: "pdf" } })));
			try {
				const probe = await command([binary, "--isolation-probe"], undefined,
					{ DOCUMENT_OWNED_PROBE: join(owned, "fixtures", "text.pdf") });
				assert.equal(probe.exit, 0);
				assert.deepEqual(JSON.parse(probe.stdout), { fileDenied: true, networkDenied: true });
			} catch (error) { if (!(error instanceof AssertionError)) throw error; killed.push("kernel-default-denial"); }
			try {
				const over = await request("limit301", "document.inspect");
				assert.notEqual(over.exit, 0); assert(over.stdout.startsWith("{"));
				assert.equal(JSON.parse(over.stdout).code, "processing_limit");
			} catch (error) { if (!(error instanceof AssertionError)) throw error; killed.push("exact-page-ceiling"); }
			try {
				const image = await request("large", "document.pages");
				assert.equal(image.exit, 0); assert(image.stdout.startsWith("{"));
				const part = JSON.parse(image.stdout).content[0];
				const metadata = await new Bun.Image(Buffer.from(part.data, "base64")).metadata();
				assert.equal(Math.max(metadata.width, metadata.height), 1568);
			} catch (error) { if (!(error instanceof AssertionError)) throw error; killed.push("exact-raster-edge"); }
			const ocr = async (name: string) => command([binary, "--ocr"], new TextEncoder().encode(JSON.stringify({ version: 1,
				requestId: "80000000-0000-4000-8000-000000000004", operation: "document.ocr",
				originalBase64: Buffer.from(await fixture(name)).toString("base64"), options: { format: "pdf" } })));
			try {
				const scan = await ocr("scan");
				assert.equal(scan.exit, 0); assert(scan.stdout.startsWith("{"));
				assert(JSON.parse(scan.stdout).content[0].text.includes("파란 하늘 문서 확인"));
			} catch (error) { if (!(error instanceof AssertionError)) throw error; killed.push("korean-ocr"); }
			try {
				const probe = await command([binary, "--isolation-probe", "--ocr"], undefined, { DOCUMENT_OWNED_PROBE: join(repo, "package.json") });
				assert.equal(probe.exit, 0);
				assert.deepEqual(JSON.parse(probe.stdout), { fileDenied: true, networkDenied: true });
			} catch (error) { if (!(error instanceof AssertionError)) throw error; killed.push("ocr-sandbox-narrow"); }
			try {
				const locked = await request("locked", "document.text");
				assert(locked.stdout.startsWith("{"));
				assert.equal(JSON.parse(locked.stdout).code, "password_required");
			} catch (error) { if (!(error instanceof AssertionError)) throw error; killed.push("locked-code"); }
			try {
				const over = await ocr("large");
				assert.notEqual(over.exit, 0); assert(over.stdout.startsWith("{"));
				assert.equal(JSON.parse(over.stdout).code, "processing_limit");
			} catch (error) { if (!(error instanceof AssertionError)) throw error; killed.push("ocr-pixel-ceiling"); }
			try {
				const syllables = "똠방각하";
				const bytes = new Uint8Array(await Bun.$`printf %s ${syllables} | iconv -f UTF-8 -t CP949`.arrayBuffer());
				const text = await command([binary], new TextEncoder().encode(JSON.stringify({ version: 1,
					requestId: "80000000-0000-4000-8000-000000000004", operation: "document.text",
					originalBase64: Buffer.from(bytes).toString("base64"), options: { format: "txt", encoding: "cp949" } })));
				assert.equal(text.exit, 0); assert(text.stdout.startsWith("{"));
				assert.equal(JSON.parse(text.stdout).content[0].text, syllables);
			} catch (error) { if (!(error instanceof AssertionError)) throw error; killed.push("cp949-table"); }
			return killed;
		}
		async function tsWatchers(target: string): Promise<string[]> {
			const result = await command([process.execPath, join(repo, "test/fixtures/attachments/documents/reader-mutant.ts"), target]);
			assert.equal(result.exit, 0, result.stderr);
			const line = result.stdout.split("\n").find(line => line.startsWith("READER_MUTANT_VERDICT "));
			assert(line);
			const raw: unknown = JSON.parse(line.slice("READER_MUTANT_VERDICT ".length));
			assert(typeof raw === "object" && raw !== null && "killedBy" in raw && Array.isArray(raw.killedBy));
			assert(raw.killedBy.every((item: unknown) => typeof item === "string"));
			return raw.killedBy;
		}
		assert.deepEqual(await nativeWatchers(manifest.executable), []);
		assert.deepEqual(await tsWatchers(join(repo, "src/attachments/document-reader.ts")), []);
		// When: the actual source expressions are changed in generated compiler/runtime inputs only.
		for (const [index, rule] of tsRules.entries()) {
			const after = rule.after[(seed >>> index) & 1]; assert(after);
			const source = ts.replaceAll(rule.before, after), target = join(owned, `reader-${index}.ts`);
			// Generated mutant artifact, not an authored source edit.
			writeFileSync(target, source);
			const killedBy = await tsWatchers(target), watcher = READER_GUARDS[rule.watcher];
			assert(watcher && killedBy.includes(watcher.name), `survived:${rule.before}`);
			results.push({ language: "typescript", before: rule.before, after, sourceSha256: sha(source), killedBy });
		}
		for (const [index, rule] of nativeRules.entries()) {
			const after = rule.after[(seed >>> (index + 8)) & 1]; assert(after);
			const source = swift.replaceAll(rule.before, after), target = join(owned, `reader-${index}.swift`);
			writeFileSync(target, source);
			const binary = join(owned, `native-mutant-${index}`);
			const compiler = await command(["xcrun", "swiftc", "-parse-as-library", "-target", "arm64-apple-macosx27.0",
				"-warnings-as-errors", "-module-cache-path", join(owned, "module-cache"),
				"-D", "DOCUMENT_READER_MAIN", "-D", "DOCUMENT_READER_TESTING", join(repo, "host/document-reader/Protocol.swift"),
				target, "-o", binary, "-framework", "PDFKit", "-framework", "Vision", "-framework", "CoreText"]);
			assert.equal(compiler.exit, 0, compiler.stderr);
			const killedBy = await nativeWatchers(binary);
			assert(killedBy.includes(rule.name), `survived:${rule.name}`);
			results.push({ language: "swift", before: rule.before, after, sourceSha256: sha(source), killedBy });
		}
		const scan = await fixture("scan"), text = await fixture("text");
		const supervisorKills = async (target: string, watcher: "resource" | "cancel"): Promise<boolean> => {
			assert(owned);
			try {
				if (watcher === "resource") await runResourceChecks(manifest, text, owned, target);
				else await runCancelCheck(target, manifest, scan);
				return false;
			} catch (error) { if (!(error instanceof AssertionError)) throw error; return true; }
		};
		const controlPath = join(repo, "src/attachments/document-reader.ts");
		assert.equal(await supervisorKills(controlPath, "resource"), false);
		assert.equal(await supervisorKills(controlPath, "cancel"), false);
		for (const [index, rule] of supervisorRules.entries()) {
			const after = rule.after[(seed >>> (index + 16)) & 1]; assert(after, rule.name);
			const source = ts.replace(rule.before, after), target = join(owned, `supervisor-${index}.ts`);
			writeFileSync(target, source);
			assert(await supervisorKills(target, rule.watcher), `survived:${rule.name}`);
			results.push({ language: "typescript", before: rule.before, after, sourceSha256: sha(source), killedBy: [rule.watcher] });
		}
		// Then: every behavior watcher covers actual code changes, not randomized data or prose.
		console.log("DOCUMENT_READER_MUTATION_JSON", JSON.stringify({ seed, mutations: results, killed: results.length,
			survivors: 0, equivalents: [], timeouts: 0 }));
	} finally { await cleanup(); }
}, 900_000);
