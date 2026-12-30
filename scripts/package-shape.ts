import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SUPPORTED_PLATFORMS } from "../src/runtime/platform.ts";
import { type ArtifactSource, artifactSource } from "../src/engine/artifact-install.ts";
import { type EngineBuild, engineBuildId, engineFile, engineRelease, type EngineVersions } from "../src/engine/build-id.ts";
import { manifestOf } from "../src/engine/install.ts";

/** Package shape rules for the public `zigmini` npm package (plan npm-distribution, Todo 4). Nothing here publishes. */

export const MAX_PACKED_BYTES = 60 * 1024 * 1024;
export const REQUIRED_FILES: readonly string[] = [
	"bin/zigmini", "src/main.ts", "src/cli/main.ts", "web/index.html", "host/omo-bridge/bridge.ts", "LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md",
	// The look of the web page, which the setup page of `zigmini setup` serves from its own server too.
	"web/theme.css", "web/icons.css", "web/logo.css", "web/setup-steps.css", "web/logo.js", "web/logo-bi.js", "web/zig.js",
	"web/zigmini-tab.svg",
	"host/omo-check/patches/LICENSE.md",
	"docs/manual.md", "docs/manual.ko.md",
	"assets/agent/gateway-rules.md", "assets/agent/gateway-request-rules.md",
	"assets/agent/introduction.md", "assets/agent/introduction.ko.md",
	"src/security/repo-scan.ts",
	// The default font of the web and setup pages; the OFL text must travel with the files.
	"web/vendor/pretendard-1.3.9/pretendardvariable.css", "web/vendor/pretendard-1.3.9/woff2/PretendardVariable.woff2", "web/vendor/pretendard-1.3.9/LICENSE.txt",
];
/** The user manual that GET /api/manual serves: the only files shipped from docs/. */
export const SHIPPED_DOCS: readonly string[] = ["docs/manual.md", "docs/manual.ko.md"];
export const FORBIDDEN_PREFIXES: readonly string[] = ["android/", ".omo/", "test/", "docs/", ".github/", ".githooks/"];
export const FORBIDDEN_BASENAMES: readonly string[] = [
	"Dockerfile", "compose.yaml", ".dockerignore",
	// Operator notes and per-install files: release history, agent rules, the patch-notes list and the installed rules.md.
	"CHANGELOG.md", "AGENTS.md", "CLAUDE.md", "patch-notes-next.md", "rules.md", "private-strings", "security-baseline.json",
];
/** Internal operator files under shipped folders. */
export const FORBIDDEN_PATHS: readonly string[] = ["host/omo-check/patches/README.md"];
export const FORBIDDEN_PATH_PREFIXES: readonly string[] = ["host/launchd/"];
export const FORBIDDEN_SCRIPTS: readonly string[] = ["preinstall", "install", "postinstall", "prepare", "prepublish", "prepublishOnly"];

export const DOCUMENT_ASSET_DIR = "assets/document-reader";
export const DOCUMENT_READER = "document-reader";
export const HOST_SELECTOR = "host-selector";
export const DOCUMENT_MANIFEST = "manifest.json";
export const DOCUMENT_TARGET = "arm64-apple-macosx13.0";
export const DOCUMENT_EXECUTABLES: readonly string[] = [DOCUMENT_READER, HOST_SELECTOR];
export const DOCUMENT_REQUIRED_FILES: readonly string[] = [...DOCUMENT_EXECUTABLES, DOCUMENT_MANIFEST].map((name) => `${DOCUMENT_ASSET_DIR}/${name}`);
/** PATH for every helper launch: the helpers must start with no compiler and no developer tools reachable. */
export const NO_COMPILER_PATH = "/nonexistent/no-compiler";
const HELPER_LAUNCH_MS = 120_000;

export interface PackInfo {
	readonly files: readonly string[];
	/** Compressed tarball size in bytes. */
	readonly size: number;
}

/** Reads the output of `npm pack --dry-run --json`. */
export function parsePack(json: string): PackInfo {
	const parsed: unknown = JSON.parse(json);
	const entry = Array.isArray(parsed) ? (parsed[0] as { files?: { path: string }[]; size?: number } | undefined) : undefined;
	if (!entry || !Array.isArray(entry.files) || typeof entry.size !== "number") throw new Error("pack_output_unrecognized");
	return { files: entry.files.map((file) => file.path), size: entry.size };
}

export function packDryRun(cwd: string): PackInfo {
	const run = spawnSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
	if (run.status !== 0) throw new Error(`npm_pack_failed: ${run.stderr.split("\n")[0]}`);
	return parsePack(run.stdout);
}

function forbidden(path: string): boolean {
	if (SHIPPED_DOCS.includes(path)) return false;
	if ([...FORBIDDEN_PREFIXES, ...FORBIDDEN_PATH_PREFIXES].some((prefix) => path.startsWith(prefix)) || FORBIDDEN_PATHS.includes(path)) return true;
	if (path.split("/").includes("secrets")) return true;
	if (path.endsWith(".sqlite") || /\.test\.[cm]?[jt]sx?$/.test(path)) return true;
	const base = path.slice(path.lastIndexOf("/") + 1);
	return FORBIDDEN_BASENAMES.includes(base);
}

/** Problems in the packed file list; an empty array means the shape is right. */
export function findPackViolations(info: PackInfo): string[] {
	const problems: string[] = [];
	for (const required of REQUIRED_FILES) if (!info.files.includes(required)) problems.push(`missing: ${required}`);
	for (const path of info.files) if (forbidden(path)) problems.push(`forbidden: ${path}`);
	if (info.size > MAX_PACKED_BYTES) problems.push(`too_large: ${info.size} > ${MAX_PACKED_BYTES}`);
	return problems;
}

/** 294: the sandbox profile and runtime files the registered-agent tool authority loads from the installed package. */
export const AGENT_TOOL_RUNTIME_FILES: readonly string[] = [
	"src/engine/compat.json", "host/omo-bridge/agent-execution.sb", "host/omo-bridge/agent-execution.ts",
	"host/omo-bridge/agent-tool-permissions.ts", "host/omo-bridge/agent-tool-adapters.ts", "host/omo-bridge/agent-aside.ts",
];
export const ENGINE_PATCH_DIR = "host/omo-check/patches";

export interface EnginePin {
	/** The version of the npm package. */
	readonly version: string;
	/** The name of the engine file. */
	readonly file: string;
	readonly source: ArtifactSource;
}

/** The engine the gateway pins, or null when the pin is an engine that is patched after its download (no file of our own). */
export function enginePin(root: string): EnginePin | null {
	const { omo } = JSON.parse(readFileSync(join(root, "src/engine/compat.json"), "utf8")) as { omo: string };
	const manifest = JSON.parse(readFileSync(join(root, ENGINE_PATCH_DIR, `omo-${omo}-gateway-port.manifest.json`), "utf8")) as
		EngineBuild & { readonly upstream: EngineVersions; readonly artifact?: unknown };
	if (manifest.artifact === undefined) return null;
	return { version: engineRelease(manifest.upstream, manifest), file: engineFile(engineBuildId(omo, manifest)), source: artifactSource(manifest.artifact) };
}

/** Package paths the installer needs to build the pinned engine: its manifest and every patch the manifest lists. */
export function enginePatchFiles(version: string, patches: readonly string[]): string[] {
	if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("engine_pin_invalid");
	if (patches.length === 0 || patches.some((patch) => !/^[\w.-]+\.patch$/.test(patch))) throw new Error("engine_manifest_invalid");
	return [`omo-${version}-gateway-port.manifest.json`, ...patches].map((name) => `${ENGINE_PATCH_DIR}/${name}`);
}

/** Runtime files plus what the installer needs for the pinned engine, read from a source tree (the repository or a staged copy). */
export function readEnginePackageFiles(root: string): string[] {
	const pin = JSON.parse(readFileSync(join(root, "src/engine/compat.json"), "utf8")) as { omo?: unknown };
	if (typeof pin.omo !== "string") throw new Error("engine_pin_invalid");
	const name = `omo-${pin.omo}-gateway-port.manifest.json`;
	const manifest = JSON.parse(readFileSync(join(root, ENGINE_PATCH_DIR, name), "utf8")) as { patches?: unknown; artifact?: unknown };
	if (manifest.artifact !== undefined) {
		// An engine zigmini builds has no patch files to ship. The installer's own reader refuses a broken manifest.
		manifestOf(pin.omo, join(root, ENGINE_PATCH_DIR));
		return [...AGENT_TOOL_RUNTIME_FILES, `${ENGINE_PATCH_DIR}/${name}`];
	}
	if (!Array.isArray(manifest.patches)) throw new Error("engine_manifest_invalid");
	return [...AGENT_TOOL_RUNTIME_FILES, ...enginePatchFiles(pin.omo, manifest.patches)];
}

/** Problems in the packed file list for the engine build and the agent tool runtime; empty when every file is packed. */
export function findEnginePackViolations(info: PackInfo, required: readonly string[]): string[] {
	return required.filter((file) => !info.files.includes(file)).map((file) => `missing: ${file}`);
}

/** Problems in the packed file list for the document helpers. Kept apart from REQUIRED_FILES so only package gates need the binaries. */
export function findDocumentPackViolations(info: PackInfo): string[] {
	return DOCUMENT_REQUIRED_FILES.filter((file) => !info.files.includes(file)).map((file) => `missing: ${file}`);
}

interface DocumentIdentity { readonly sourceSha256?: unknown; readonly buildSha256?: unknown }
interface DocumentManifest extends DocumentIdentity { readonly target?: unknown; readonly executables?: Record<string, DocumentIdentity | undefined> }

function helperSha(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

function parseObject<T extends object>(text: string): T | null {
	try {
		const parsed: unknown = JSON.parse(text);
		return typeof parsed === "object" && parsed !== null ? parsed as T : null;
	} catch {
		return null;
	}
}

/** File-level problems of a helper folder; an empty array means both helpers match the manifest. */
export function documentAssetProblems(dir: string): string[] {
	const file = join(dir, DOCUMENT_MANIFEST);
	if (!existsSync(file)) return ["manifest_missing"];
	const text = readFileSync(file, "utf8");
	const manifest = parseObject<DocumentManifest>(text);
	if (manifest === null || typeof manifest.executables !== "object" || manifest.executables === null) return ["manifest_invalid"];
	const problems: string[] = [];
	if (/\/Users\/|\/home\//.test(text)) problems.push("manifest_home_path");
	if (manifest.target !== DOCUMENT_TARGET) problems.push("target_mismatch");
	const reader = manifest.executables[DOCUMENT_READER];
	if (manifest.sourceSha256 !== reader?.sourceSha256 || manifest.buildSha256 !== reader?.buildSha256) problems.push("manifest_reader_identity");
	for (const name of DOCUMENT_EXECUTABLES) {
		const path = join(dir, name);
		if (!existsSync(path)) {
			problems.push(`missing:${name}`);
			continue;
		}
		if (!lstatSync(path).isFile()) {
			problems.push(`not_regular:${name}`);
			continue;
		}
		if ((statSync(path).mode & 0o111) !== 0o111) problems.push(`not_executable:${name}`);
		const bytes = readFileSync(path);
		if (helperSha(bytes) !== manifest.executables[name]?.buildSha256) problems.push(`hash_mismatch:${name}`);
		if (bytes.includes("/Users/") || bytes.includes("/home/")) problems.push(`binary_home_path:${name}`);
		if (name === HOST_SELECTOR && (bytes.includes("PDFKit.framework") || bytes.includes("Vision.framework"))) problems.push("selector_links_parser");
	}
	return problems;
}

export interface SelfTestReport { readonly ocrRevision: number; readonly ocrLanguages: readonly string[] }

/** Judges one `document-reader --self-test` run. A null status means the launch timed out or could not start. */
export function selfTestProblems(status: number | null, stdout: string): string[] {
	if (status === null) return ["self_test_timeout"];
	const problems = status === 0 ? [] : [`self_test_exit:${status}`];
	const report = parseObject<{ type?: unknown; pdfkit?: unknown; sandbox?: unknown; ocr?: Record<string, unknown> }>(stdout);
	if (report === null || report.type !== "self-test" || typeof report.ocr !== "object" || report.ocr === null) return [...problems, "self_test_output"];
	if (report.pdfkit !== true) problems.push("pdfkit_not_ready");
	if (report.sandbox !== true) problems.push("sandbox_failed");
	if (report.ocr.recognized !== true) problems.push("ocr_not_recognized");
	for (const language of ["ko-KR", "en-US"]) if (report.ocr[language] !== true) problems.push(`ocr_unsupported:${language}`);
	return problems;
}

function launchHelper(executable: string, args: readonly string[], home: string, input?: string): { readonly status: number | null; readonly stdout: string } {
	const run = spawnSync(executable, [...args], {
		env: { HOME: home, TMPDIR: home, LANG: "en_US.UTF-8", PATH: NO_COMPILER_PATH },
		input: input ?? "", encoding: "utf8", timeout: HELPER_LAUNCH_MS, killSignal: "SIGKILL", maxBuffer: 1024 * 1024,
	});
	return { status: run.status, stdout: run.stdout ?? "" };
}

/** Starts both helpers separately with no compiler on PATH. Each one must refuse the other one's operations. */
export function documentLaunchProblems(dir: string, home: string): { readonly problems: string[]; readonly selfTest: SelfTestReport | null } {
	const selfTest = launchHelper(join(dir, DOCUMENT_READER), ["--self-test"], home);
	const problems = selfTestProblems(selfTest.status, selfTest.stdout);
	const requestId = randomUUID();
	const documentRequest = JSON.stringify({ version: 1, requestId, operation: "document.inspect", originalBase64: "JVBERi0=", options: { format: "pdf" } });
	const selectorRefusal = launchHelper(join(dir, HOST_SELECTOR), [], home, documentRequest);
	if (selectorRefusal.status === 0 || selectorRefusal.status === null || selectorRefusal.stdout !== "") problems.push("selector_accepted_document_operation");
	const selectorRequest = JSON.stringify({ version: 1, requestId, operation: "selector.list", root: "home", segments: [], query: "", showHidden: false });
	const readerRefusal = launchHelper(join(dir, DOCUMENT_READER), [], home, selectorRequest);
	if (readerRefusal.status === 0 || readerRefusal.status === null || readerRefusal.stdout !== "") problems.push("reader_accepted_selector_operation");
	if (problems.length > 0) return { problems, selfTest: null };
	const parsed = JSON.parse(selfTest.stdout) as { ocr: { revision: number } };
	return { problems, selfTest: { ocrRevision: parsed.ocr.revision, ocrLanguages: ["ko-KR", "en-US"] } };
}

export interface DocumentProbeReport {
	readonly ocrRevision: number;
	readonly ocrLanguages: readonly string[];
	readonly manifestSha256: string;
	readonly executables: Record<string, { readonly sha256: string; readonly mode: string; readonly size: number }>;
}
export interface DocumentProbe { readonly problems: string[]; readonly report: DocumentProbeReport | null }

/** The whole helper gate for one folder: files first, then real launches under a throwaway home. */
export function probeDocumentDir(dir: string): DocumentProbe {
	const problems = documentAssetProblems(dir);
	if (problems.length > 0) return { problems, report: null };
	const home = mkdtempSync(join(tmpdir(), "zgw-docprobe-"));
	try {
		const launched = documentLaunchProblems(dir, home);
		if (launched.selfTest === null) return { problems: launched.problems, report: null };
		const executables: DocumentProbeReport["executables"] = {};
		for (const name of DOCUMENT_EXECUTABLES) {
			const path = join(dir, name), stat = statSync(path);
			executables[name] = { sha256: helperSha(readFileSync(path)), mode: (stat.mode & 0o777).toString(8), size: stat.size };
		}
		return { problems: [], report: { ...launched.selfTest, manifestSha256: helperSha(readFileSync(join(dir, DOCUMENT_MANIFEST))), executables } };
	} finally {
		rmSync(home, { recursive: true });
	}
}

/** Extracts a package tarball with no install step and probes the helpers it carries. */
export function probeDocumentTarball(tarball: string, maxBytes: number = MAX_PACKED_BYTES): DocumentProbe & { readonly size: number } {
	const size = statSync(tarball).size;
	if (size > maxBytes) return { problems: [`too_large: ${size} > ${maxBytes}`], report: null, size };
	const dir = mkdtempSync(join(tmpdir(), "zgw-docprobe-"));
	try {
		const extracted = spawnSync("/usr/bin/tar", ["-xzf", tarball, "-C", dir, "package"], { encoding: "utf8" });
		if (extracted.status !== 0) return { problems: ["tarball_extract_failed"], report: null, size };
		return { ...probeDocumentDir(join(dir, "package", DOCUMENT_ASSET_DIR)), size };
	} finally {
		rmSync(dir, { recursive: true });
	}
}

/** Problems in package.json fields that decide installability. */
export function findManifestViolations(pkg: Record<string, unknown>): string[] {
	const problems: string[] = [];
	if (pkg.name !== "zigmini") problems.push("name must be zigmini");
	if (pkg.private === true) problems.push("private must not be true");
	const bin = pkg.bin as Record<string, string> | undefined;
	if (bin?.zigmini !== "bin/zigmini") problems.push("bin.zigmini must be bin/zigmini");
	if (pkg.license !== "Apache-2.0") problems.push("license must be Apache-2.0");
	// npm checks `os` and `cpu` one by one, so a Windows ARM PC or an Intel Mac can still install; setup refuses those.
	for (const [field, values] of [["os", SUPPORTED_PLATFORMS.map((entry) => entry.platform)], ["cpu", SUPPORTED_PLATFORMS.map((entry) => entry.arch)]] as const) {
		const expected = [...new Set(values)];
		if (JSON.stringify(pkg[field]) !== JSON.stringify(expected)) problems.push(`${field} must be [${expected.join(", ")}]`);
	}
	if ((pkg.engines as Record<string, string> | undefined)?.bun !== ">=1.4.0") problems.push("engines.bun must be >=1.4.0");
	if (!Array.isArray(pkg.files) || pkg.files.length === 0) problems.push("files allow list is required");
	const scripts = (pkg.scripts ?? {}) as Record<string, string>;
	for (const name of FORBIDDEN_SCRIPTS) if (name in scripts) problems.push(`install-time script not allowed: ${name}`);
	return problems;
}
