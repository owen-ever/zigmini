import { ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards for the packaged document helpers. They take scripts/package-shape.ts as a parameter and use small
// shell programs in temp folders, so a mutated copy can run on any machine. Real helpers run in test:documents:native.

export const ROOT = join(import.meta.dir, "..", "..");
export const SHAPE_FILE = "scripts/package-shape.ts";
export type Shape = typeof import("../../scripts/package-shape.ts");

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"export function findDocumentPackViolations", "export function documentAssetProblems", "export function selfTestProblems",
	"export function documentLaunchProblems", "export function probeDocumentDir", "export function probeDocumentTarball",
].map((anchor) => ({ file: SHAPE_FILE, anchor }));

const SHA = (bytes: string | Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const GOOD_REPORT = { type: "self-test", version: 1, pdfkit: true, ocr: { revision: 3, recognized: true, "ko-KR": true, "en-US": true }, sandbox: true, ok: true };

interface FakeOptions {
	readonly report?: unknown;
	readonly selfTestExit?: number;
	readonly selectorExit?: number;
	readonly readerExit?: number;
	readonly selectorExtra?: string;
	readonly readerAction?: string;
	readonly selectorAction?: string;
	readonly manifest?: (value: Record<string, unknown>) => unknown;
}

function reader(options: FakeOptions): string {
	const report = typeof options.report === "string" ? options.report : JSON.stringify(options.report ?? GOOD_REPORT);
	return `#!/bin/sh\nif [ "$1" = "--self-test" ]; then\n[ "$PATH" = "/nonexistent/no-compiler" ] || exit 9\nprintf '%s\\n' '${report}'\nexit ${options.selfTestExit ?? 0}\nfi\ninput=$(/bin/cat)\ncase "$input" in *'"version":1,'*'"operation":"selector.list","root":"home","segments":[],"query":"","showHidden":false}'*) ${options.readerAction ?? `exit ${options.readerExit ?? 70}`} ;; esac\nexit 70\n`;
}

function selector(options: FakeOptions): string {
	return `#!/bin/sh\n# ${options.selectorExtra ?? "selector"}\ninput=$(/bin/cat)\ncase "$input" in *'"version":1,'*'"operation":"document.inspect","originalBase64":"JVBERi0=","options":{"format":"pdf"}}'*) ${options.selectorAction ?? `exit ${options.selectorExit ?? 1}`} ;; esac\nexit 1\n`;
}

function assets(dir: string, options: FakeOptions = {}): void {
	mkdirSync(dir, { recursive: true });
	const doc = reader(options), sel = selector(options);
	writeFileSync(join(dir, "document-reader"), doc);
	writeFileSync(join(dir, "host-selector"), sel);
	chmodSync(join(dir, "document-reader"), 0o755);
	chmodSync(join(dir, "host-selector"), 0o755);
	const value: Record<string, unknown> = {
		schema: 1, target: "arm64-apple-macosx13.0", compiler: "Apple Swift version 6.4", sdk: "macosx 27.0",
		sourceSha256: SHA("doc-source"), buildSha256: SHA(doc),
		executables: {
			"document-reader": { sourceSha256: SHA("doc-source"), buildSha256: SHA(doc) },
			"host-selector": { sourceSha256: SHA("sel-source"), buildSha256: SHA(sel) },
		},
	};
	writeFileSync(join(dir, "manifest.json"), JSON.stringify(options.manifest ? options.manifest(value) : value));
}

function within<T>(run: (dir: string) => T): T {
	const dir = mkdtempSync(join(tmpdir(), "zgw-docpack-"));
	try {
		return run(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

function expectProblem(found: readonly string[], problem: string): void {
	ok(found.includes(problem), `expected ${problem}, got ${JSON.stringify(found)}`);
}

function assetCase(options: FakeOptions, change: (dir: string) => void, problem: string, shape: Shape): void {
	within((dir) => {
		assets(dir, options);
		change(dir);
		expectProblem(shape.documentAssetProblems(dir), problem);
	});
}

function reportCase(report: unknown, problem: string, shape: Shape, status = 0): void {
	expectProblem(shape.selfTestProblems(status, typeof report === "string" ? report : JSON.stringify(report)), problem);
}

function launchCase(options: FakeOptions, problem: string, shape: Shape): void {
	within((dir) => {
		assets(dir, options);
		expectProblem(shape.probeDocumentDir(dir).problems, problem);
	});
}

const noChange = (): void => undefined;

export const DOCUMENT_GUARDS: readonly Guard<Shape>[] = [
	{ name: "good helpers pass the whole probe", run: (shape) => within((dir) => {
		assets(dir);
		strictEqual(JSON.stringify(shape.probeDocumentDir(dir).problems), "[]");
	}) },
	{ name: "the probe reports the OCR languages and both hashes", run: (shape) => within((dir) => {
		assets(dir);
		const { report } = shape.probeDocumentDir(dir);
		strictEqual(report?.ocrLanguages.join(","), "ko-KR,en-US");
		strictEqual(report?.executables["host-selector"]?.mode, "755");
		strictEqual(report?.executables["document-reader"]?.sha256.length, 64);
	}) },
	{ name: "a missing manifest fails", run: (shape) => assetCase({}, (dir) => rmSync(join(dir, "manifest.json")), "manifest_missing", shape) },
	{ name: "a manifest with no executables fails", run: (shape) => assetCase({ manifest: () => ({ schema: 1 }) }, noChange, "manifest_invalid", shape) },
	{ name: "a manifest with null executables fails", run: (shape) => assetCase({ manifest: () => ({ executables: null }) }, noChange, "manifest_invalid", shape) },
	{ name: "a self-test report of another type fails", run: (shape) => reportCase({ ...GOOD_REPORT, type: "other" }, "self_test_output", shape) },
	{ name: "a self-test report with no OCR section fails", run: (shape) => reportCase({ type: "self-test", pdfkit: true, sandbox: true }, "self_test_output", shape) },
	{ name: "an unreadable manifest fails", run: (shape) => assetCase({}, (dir) => writeFileSync(join(dir, "manifest.json"), "{"), "manifest_invalid", shape) },
	{ name: "a missing reader fails", run: (shape) => assetCase({}, (dir) => rmSync(join(dir, "document-reader")), "missing:document-reader", shape) },
	{ name: "a missing selector fails", run: (shape) => assetCase({}, (dir) => rmSync(join(dir, "host-selector")), "missing:host-selector", shape) },
	{ name: "a changed reader fails the hash check", run: (shape) => assetCase({}, (dir) => writeFileSync(join(dir, "document-reader"), "#!/bin/sh\nexit 0\n"), "hash_mismatch:document-reader", shape) },
	{ name: "a changed selector fails the hash check", run: (shape) => assetCase({}, (dir) => writeFileSync(join(dir, "host-selector"), "#!/bin/sh\nexit 0\n"), "hash_mismatch:host-selector", shape) },
	{ name: "a non-executable reader fails", run: (shape) => assetCase({}, (dir) => chmodSync(join(dir, "document-reader"), 0o644), "not_executable:document-reader", shape) },
	{ name: "a non-executable selector fails", run: (shape) => assetCase({}, (dir) => chmodSync(join(dir, "host-selector"), 0o644), "not_executable:host-selector", shape) },
	{ name: "a symlinked helper fails", run: (shape) => assetCase({}, (dir) => {
		rmSync(join(dir, "host-selector"));
		symlinkSync(join(dir, "document-reader"), join(dir, "host-selector"));
	}, "not_regular:host-selector", shape) },
	{ name: "a home path in the manifest fails", run: (shape) => assetCase({ manifest: (value) => ({ ...value, sdk: "/Users/someone/sdk" }) }, noChange, "manifest_home_path", shape) },
	{ name: "a home path inside a helper fails", run: (shape) => assetCase({ selectorExtra: "/Users/someone" }, noChange, "binary_home_path:host-selector", shape) },
	{ name: "a selector that links PDFKit fails", run: (shape) => assetCase({ selectorExtra: "/System/Library/Frameworks/PDFKit.framework/PDFKit" }, noChange, "selector_links_parser", shape) },
	{ name: "a selector that links Vision fails", run: (shape) => assetCase({ selectorExtra: "/System/Library/Frameworks/Vision.framework/Vision" }, noChange, "selector_links_parser", shape) },
	{ name: "a wrong target fails", run: (shape) => assetCase({ manifest: (value) => ({ ...value, target: "x86_64-apple-macosx13.0" }) }, noChange, "target_mismatch", shape) },
	{ name: "top-level hashes must match the reader entry", run: (shape) => assetCase({ manifest: (value) => ({ ...value, buildSha256: SHA("other") }) }, noChange, "manifest_reader_identity", shape) },
	{ name: "missing Korean OCR fails", run: (shape) => launchCase({ report: { ...GOOD_REPORT, ocr: { ...GOOD_REPORT.ocr, "ko-KR": false } } }, "ocr_unsupported:ko-KR", shape) },
	{ name: "missing English OCR fails", run: (shape) => reportCase({ ...GOOD_REPORT, ocr: { ...GOOD_REPORT.ocr, "en-US": false } }, "ocr_unsupported:en-US", shape) },
	{ name: "OCR that did not run fails", run: (shape) => reportCase({ ...GOOD_REPORT, ocr: { ...GOOD_REPORT.ocr, recognized: false } }, "ocr_not_recognized", shape) },
	{ name: "a sandbox failure fails", run: (shape) => reportCase({ ...GOOD_REPORT, sandbox: false }, "sandbox_failed", shape) },
	{ name: "PDFKit not ready fails", run: (shape) => reportCase({ ...GOOD_REPORT, pdfkit: false }, "pdfkit_not_ready", shape) },
	{ name: "a nonzero self-test fails", run: (shape) => reportCase(GOOD_REPORT, "self_test_exit:1", shape, 1) },
	{ name: "a self-test with unreadable output fails", run: (shape) => reportCase("not json", "self_test_output", shape) },
	{ name: "a timed-out self-test fails", run: (shape) => expectProblem(shape.selfTestProblems(null, ""), "self_test_timeout") },
	{ name: "a selector that accepts a document request fails", run: (shape) => launchCase({ selectorExit: 0 }, "selector_accepted_document_operation", shape) },
	{ name: "a reader that accepts a selector request fails", run: (shape) => launchCase({ readerExit: 0 }, "reader_accepted_selector_operation", shape) },
	{ name: "a selector killed by a signal fails", run: (shape) => launchCase({ selectorAction: "kill -9 $$" }, "selector_accepted_document_operation", shape) },
	{ name: "a reader killed by a signal fails", run: (shape) => launchCase({ readerAction: "kill -9 $$" }, "reader_accepted_selector_operation", shape) },
	{ name: "a selector that prints output while refusing fails", run: (shape) => launchCase({ selectorAction: "printf x; exit 1" }, "selector_accepted_document_operation", shape) },
	{ name: "a reader that prints output while refusing fails", run: (shape) => launchCase({ readerAction: "printf x; exit 70" }, "reader_accepted_selector_operation", shape) },
	{ name: "a single file problem stops before any launch", run: (shape) => within((dir) => {
		assets(dir);
		chmodSync(join(dir, "host-selector"), 0o644);
		const probe = shape.probeDocumentDir(dir);
		strictEqual(JSON.stringify(probe.problems), '["not_executable:host-selector"]');
		strictEqual(probe.report, null);
	}) },
	{ name: "the launch runs with no compiler on PATH", run: (shape) => within((dir) => {
		assets(dir);
		strictEqual(JSON.stringify(shape.documentLaunchProblems(dir, dir).problems), "[]");
	}) },
	{ name: "the tarball probe passes a good package", run: (shape) => within((dir) => {
		const file = tarball(dir);
		strictEqual(JSON.stringify(shape.probeDocumentTarball(file).problems), "[]");
	}) },
	{ name: "an oversized tarball fails", run: (shape) => within((dir) => {
		const file = tarball(dir);
		const size = Bun.file(file).size;
		strictEqual(JSON.stringify(shape.probeDocumentTarball(file, size - 1).problems), JSON.stringify([`too_large: ${size} > ${size - 1}`]));
		strictEqual(JSON.stringify(shape.probeDocumentTarball(file, size).problems), "[]");
	}) },
	{ name: "an unreadable tarball fails", run: (shape) => within((dir) => {
		writeFileSync(join(dir, "broken.tgz"), "not a tarball");
		expectProblem(shape.probeDocumentTarball(join(dir, "broken.tgz")).problems, "tarball_extract_failed");
	}) },
	{ name: "each required helper file is checked in the pack list", run: (shape) => {
		for (const file of shape.DOCUMENT_REQUIRED_FILES) {
			expectProblem(shape.findDocumentPackViolations({ files: shape.DOCUMENT_REQUIRED_FILES.filter((path) => path !== file), size: 1 }), `missing: ${file}`);
		}
		strictEqual(shape.findDocumentPackViolations({ files: shape.DOCUMENT_REQUIRED_FILES, size: 1 }).length, 0);
	} },
];

export const GUARDS = DOCUMENT_GUARDS;
export const load = async (_src: string, root: string): Promise<Shape> => await import(join(root, SHAPE_FILE)) as Shape;

function tarball(dir: string): string {
	assets(join(dir, "package/assets/document-reader"));
	const file = join(dir, "pack.tgz");
	const made = Bun.spawnSync(["/usr/bin/tar", "-czf", file, "-C", dir, "package"]);
	strictEqual(made.exitCode, 0);
	return file;
}
