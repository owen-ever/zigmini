import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nativeTestProblems } from "../../scripts/build-document-reader.ts";
import * as shape from "../../scripts/package-shape.ts";
import { packProblems, releaseDeps } from "../../scripts/release-pack.ts";
import { DOCUMENT_GUARDS, ROOT } from "./document-package.guards.ts";

const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { files: string[]; scripts: Record<string, string> };

test("the repository carries both helpers and a matching manifest", () => {
	expect(shape.documentAssetProblems(join(ROOT, shape.DOCUMENT_ASSET_DIR))).toEqual([]);
});

test("npm pack of this repository contains both helpers and the manifest", () => {
	expect(shape.findDocumentPackViolations(shape.packDryRun(ROOT))).toEqual([]);
});

test("the native command exists and stays out of the portable test commands", () => {
	expect(pkg.scripts["test:documents:native"]).toBe("bun scripts/build-document-reader.ts --native-test");
	expect(pkg.scripts["test:all"]).not.toContain("native");
	expect(pkg.scripts.test).not.toContain("native");
});

test("the native command refuses every platform except Apple Silicon macOS", () => {
	expect(nativeTestProblems("linux", "x64")).toEqual(["native_test_requires_macos_arm64"]);
	expect(nativeTestProblems("darwin", "x64")).toEqual(["native_test_requires_macos_arm64"]);
	expect(nativeTestProblems("darwin", "arm64")).toEqual([]);
});

test("release-pack always wires the helper gate and a gate problem stops the tarball", () => {
	const broken = join(ROOT, "package.json");
	expect(releaseDeps(ROOT, {}).documentGate?.(broken)).toEqual(["document_helper: tarball_extract_failed"]);
	const pack = { filename: "x.tgz", size: 1, files: [] };
	const manifest = { versionCode: 1, versionName: "1.0.0", sha256: "a".repeat(64) };
	expect(packProblems(pack, manifest.sha256, manifest, shape.MAX_PACKED_BYTES, ["sandbox_failed"])).toContain("sandbox_failed");
});

for (const guard of DOCUMENT_GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(shape));
