#!/usr/bin/env bun
// Builds the two packaged document helpers into assets/document-reader. It runs at development, test and release time,
// never at install. The build is keyed by source digest: unchanged sources reuse the existing binaries.
// document-reader links PDFKit and Vision; host-selector links neither. Sources compile from a scratch folder with
// relative paths, so no home path reaches a binary. Exit codes: 0 ok, 1 a check failed, 2 usage error.
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DOCUMENT_ASSET_DIR, DOCUMENT_MANIFEST, DOCUMENT_READER, DOCUMENT_TARGET, documentAssetProblems, HOST_SELECTOR, probeDocumentDir, probeDocumentTarball } from "./package-shape.ts";

const ROOT = join(import.meta.dir, "..");
const SOURCE_DIR = "host/document-reader";
const FRAMEWORKS = ["PDFKit", "Vision", "CoreText"];
const NATIVE_TESTS = ["./test/unit/document-package.native.ts", "test/native/document-reader.test.ts", "test/native/host-selector.test.ts"];

export const HELPER_SOURCES: Readonly<Record<string, readonly string[]>> = {
	[DOCUMENT_READER]: ["Protocol.swift", "DocumentRead.swift"],
	[HOST_SELECTOR]: ["Protocol.swift", "HostSelector.swift", "main.swift"],
};

interface Identity { readonly sourceSha256: string; readonly buildSha256: string; readonly sources: readonly string[] }
interface Manifest {
	readonly schema: 1;
	readonly target: string;
	readonly compiler: string;
	readonly sdk: string;
	readonly sourceSha256: string;
	readonly buildSha256: string;
	readonly executables: Record<string, Identity>;
}

function sha(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

/** Same digest the native harness computes: the exact source bytes, concatenated in compile order. */
export function sourceDigest(root: string, name: string): string {
	return sha(Buffer.concat(HELPER_SOURCES[name]!.map((file) => readFileSync(join(root, SOURCE_DIR, file)))));
}

export function nativeTestProblems(platform: string, arch: string): string[] {
	return platform === "darwin" && arch === "arm64" ? [] : ["native_test_requires_macos_arm64"];
}

function tool(args: readonly string[], cwd: string): string {
	const run = Bun.spawnSync([...args], { cwd, stdout: "pipe", stderr: "pipe" });
	if (run.exitCode !== 0) throw new Error(`build_failed: ${args.slice(0, 3).join(" ")}: ${run.stderr.toString().split("\n").slice(0, 8).join(" | ")}`);
	return run.stdout.toString().trim();
}

function compile(root: string, scratch: string, name: string): Uint8Array {
	const work = join(scratch, name);
	mkdirSync(join(work, "out"), { recursive: true });
	for (const file of HELPER_SOURCES[name]!) copyFileSync(join(root, SOURCE_DIR, file), join(work, file));
	const document = name === DOCUMENT_READER;
	tool(["xcrun", "swiftc", "-O", "-warnings-as-errors", "-target", DOCUMENT_TARGET, "-module-cache-path", "cache",
		...(document ? ["-parse-as-library", "-D", "DOCUMENT_READER_MAIN"] : []),
		...HELPER_SOURCES[name]!, "-o", `out/${name}`,
		...(document ? FRAMEWORKS.flatMap((framework) => ["-framework", framework]) : [])], work);
	return readFileSync(join(work, "out", name));
}

function compileBoth(root: string): { readonly scratch: string; readonly binaries: Record<string, Uint8Array> } {
	const scratch = mkdtempSync(join(tmpdir(), "zgw-docbuild-"));
	const binaries: Record<string, Uint8Array> = {};
	for (const name of Object.keys(HELPER_SOURCES)) binaries[name] = compile(root, scratch, name);
	return { scratch, binaries };
}

function isCurrent(root: string, dir: string): boolean {
	if (!existsSync(join(dir, DOCUMENT_MANIFEST)) || documentAssetProblems(dir).length > 0) return false;
	const manifest = JSON.parse(readFileSync(join(dir, DOCUMENT_MANIFEST), "utf8")) as Manifest;
	return Object.keys(HELPER_SOURCES).every((name) => manifest.executables[name]?.sourceSha256 === sourceDigest(root, name));
}

export function buildHelpers(root: string, force: boolean): { readonly action: "built" | "reused"; readonly manifest: Manifest } {
	const dir = join(root, DOCUMENT_ASSET_DIR);
	if (!force && isCurrent(root, dir)) return { action: "reused", manifest: JSON.parse(readFileSync(join(dir, DOCUMENT_MANIFEST), "utf8")) as Manifest };
	const { scratch, binaries } = compileBoth(root);
	try {
		const executables: Record<string, Identity> = {};
		mkdirSync(dir, { recursive: true });
		for (const [name, bytes] of Object.entries(binaries)) {
			const staged = join(scratch, `${name}.staged`);
			writeFileSync(staged, bytes);
			chmodSync(staged, 0o755);
			copyFileSync(staged, join(dir, `${name}.new`));
			chmodSync(join(dir, `${name}.new`), 0o755);
			renameSync(join(dir, `${name}.new`), join(dir, name));
			executables[name] = { sourceSha256: sourceDigest(root, name), buildSha256: sha(bytes), sources: HELPER_SOURCES[name]! };
		}
		const reader = executables[DOCUMENT_READER]!;
		const manifest: Manifest = {
			schema: 1, target: DOCUMENT_TARGET, compiler: tool(["xcrun", "swiftc", "--version"], root).split("\n")[0]!,
			sdk: `macosx ${tool(["xcrun", "--show-sdk-version"], root)} (${tool(["xcrun", "--show-sdk-build-version"], root)})`,
			sourceSha256: reader.sourceSha256, buildSha256: reader.buildSha256, executables,
		};
		writeFileSync(join(dir, DOCUMENT_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
		return { action: "built", manifest };
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
}

function reproducible(root: string): Record<string, { readonly first: string; readonly second: string; readonly same: boolean }> {
	const first = compileBoth(root), second = compileBoth(root);
	try {
		return Object.fromEntries(Object.keys(HELPER_SOURCES).map((name) => {
			const a = sha(first.binaries[name]!), b = sha(second.binaries[name]!);
			return [name, { first: a, second: b, same: a === b }];
		}));
	} finally {
		rmSync(first.scratch, { recursive: true, force: true });
		rmSync(second.scratch, { recursive: true, force: true });
	}
}

function report(value: { readonly problems: readonly string[] }): number {
	console.log(JSON.stringify(value, null, 2));
	return value.problems.length === 0 ? 0 : 1;
}

function nativeTest(root: string): number {
	const problems = nativeTestProblems(process.platform, process.arch);
	if (problems.length > 0) return report({ problems });
	const { action, manifest } = buildHelpers(root, false);
	console.log(`document helpers ${action}: reader ${manifest.executables[DOCUMENT_READER]!.buildSha256} selector ${manifest.executables[HOST_SELECTOR]!.buildSha256}`);
	if (report(probeDocumentDir(join(root, DOCUMENT_ASSET_DIR))) !== 0) return 1;
	return Bun.spawnSync([process.execPath, "test", ...NATIVE_TESTS], { cwd: root, stdout: "inherit", stderr: "inherit", env: process.env }).exitCode === 0 ? 0 : 1;
}

export function main(argv: readonly string[]): number {
	const [flag, value] = argv;
	if (flag === undefined || (flag === "--force" && argv.length === 1)) {
		const { action, manifest } = buildHelpers(ROOT, flag === "--force");
		console.log(JSON.stringify({ action, manifest }, null, 2));
		return 0;
	}
	if (flag === "--native-test" && argv.length === 1) return nativeTest(ROOT);
	if (flag === "--reproducible" && argv.length === 1) {
		const result = reproducible(ROOT);
		const same = Object.values(result).every((entry) => entry.same);
		console.log(JSON.stringify(result, null, 2));
		return same ? 0 : 1;
	}
	if (flag === "--probe-dir" && argv.length <= 2) return report(probeDocumentDir(value ?? process.env.ZGW_DOCUMENT_READER_DIR ?? join(ROOT, DOCUMENT_ASSET_DIR)));
	if (flag === "--probe-tarball" && value !== undefined && argv.length === 2) return report(probeDocumentTarball(value));
	console.error("usage: bun scripts/build-document-reader.ts [--force | --native-test | --reproducible | --probe-dir [dir] | --probe-tarball <file>]");
	return 2;
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
