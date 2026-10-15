import { deepStrictEqual, rejects, strictEqual, throws } from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type * as Installer from "../../src/engine/install.ts";
import type * as Patch from "../../src/engine/apply-patch.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { fixtureLicense, fixturePatch, hash, installFixture } from "../fixtures/engine-install.ts";

export type Modules = typeof Installer & typeof Patch;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "exact-patch-and-idempotent-candidate-preserve-stock", run(m) {
		const f = installFixture();
		try {
			strictEqual(m.buildPatched("1.0.0", f.omo, f.patches), "1.0.0-zgw");
			strictEqual(readFileSync(join(f.candidate, f.file), "utf8"), "new\n");
			strictEqual(readFileSync(join(f.stock, f.file), "utf8"), "old\n");
			m.verifyHashes(f.candidate, f.manifest, "patchedSha256");
			strictEqual(m.buildPatched("1.0.0", f.omo, f.patches), "1.0.0-zgw");
			const notice = readFileSync(join(f.candidate, "ZIGMINI-MODIFIED.md"), "utf8");
			strictEqual(notice.slice(notice.indexOf(fixtureLicense)), fixtureLicense);
			deepStrictEqual(notice.split("\n").filter((line) => line.startsWith("- ")), [`- ${f.file}`]);
		} finally { f.clean(); }
	} },
	{ name: "missing-or-tampered-hashes-never-publish", run(m) {
		for (const text of ["tampered\n", null]) {
			const f = installFixture();
			try {
				if (text === null) rmSync(join(f.stock, f.file)); else writeFileSync(join(f.stock, f.file), text);
				throws(() => m.buildPatched("1.0.0", f.omo, f.patches), new RegExp(f.file.replaceAll(".", "\\.")));
				strictEqual(existsSync(f.candidate), false);
				deepStrictEqual(readdirSync(f.omo), ["1.0.0"]);
			} finally { f.clean(); }
		}
	} },
	{ name: "wrong-post-hash-and-context-and-unlisted-patch-leave-no-candidate", run(m) {
		for (const scenario of ["hash", "context", "unlisted", "missing-manifest"]) {
			const f = installFixture();
			try {
				if (scenario === "hash") {
					f.manifest.files[0]!.patchedSha256 = hash("not-the-result\n");
					writeFileSync(f.manifestPath, JSON.stringify(f.manifest));
				}
				if (scenario === "context") writeFileSync(join(f.patches, "fix.patch"), fixturePatch.replace("-old", "-wrong"));
				if (scenario === "unlisted") {
					writeFileSync(join(f.stock, "node_modules/pkg/other.js"), "old\n");
					writeFileSync(join(f.patches, "fix.patch"), fixturePatch.replaceAll("pkg/a.js", "pkg/other.js"));
				}
				if (scenario === "missing-manifest") rmSync(f.manifestPath);
				const error = scenario === "hash" ? /engine_hash_mismatch/
					: scenario === "context" ? /patch_context_mismatch/
					: scenario === "unlisted" ? /engine_patch_unlisted/ : /engine_manifest_missing/;
				throws(() => m.buildPatched("1.0.0", f.omo, f.patches), error);
				strictEqual(existsSync(f.candidate), false);
				deepStrictEqual(readdirSync(f.omo), ["1.0.0"]);
			} finally { f.clean(); }
		}
	} },
	{ name: "existing-candidate-must-still-match", run(m) {
		const f = installFixture();
		try {
			m.buildPatched("1.0.0", f.omo, f.patches);
			writeFileSync(join(f.candidate, f.file), "bad\n");
			throws(() => m.buildPatched("1.0.0", f.omo, f.patches), /engine_hash_mismatch/);
		} finally { f.clean(); }
	} },
	{ name: "paths-reject-traversal-and-symlink-escape", run(m) {
		for (const path of ["", "/root", "../a", "a/../b", "a//b", "a/./b", "a\\b"]) throws(() => m.patchPath(path));
		strictEqual(m.patchPath("@scope/pkg/a.js"), "@scope/pkg/a.js");
		const f = installFixture();
		try {
			const outside = join(f.home, "outside");
			writeFileSync(outside, "old\n");
			rmSync(join(f.stock, f.file));
			symlinkSync(outside, join(f.stock, f.file));
			throws(() => m.buildPatched("1.0.0", f.omo, f.patches), /engine_path_escape/);
			strictEqual(readFileSync(outside, "utf8"), "old\n");
		} finally { f.clean(); }
	} },
	{ name: "hunks-check-position-offset-context-and-count", run(m) {
		strictEqual(m.applyPatch(fixturePatch, () => "old\n").get("pkg/a.js"), "new\n");
		const insert = "--- a/f\n+++ b/f\n@@ -0,0 +1 @@\n+first\n";
		strictEqual(m.applyPatch(insert, () => "").get("f"), "first\n");
		const noNewline = "--- a/f\n+++ b/f\n@@ -1 +1 @@\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\n";
		strictEqual(m.applyPatch(noNewline, () => "old").get("f"), "new");
		const two = "--- a/f\n+++ b/f\n@@ -1 +1 @@\n-a\n+A\n@@ -3 +3 @@\n-c\n+C\n";
		strictEqual(m.applyPatch(two, () => "a\nb\nc\n").get("f"), "A\nb\nC\n");
		for (const [patch, source] of [
			[fixturePatch, "wrong\n"],
			[fixturePatch.replace("@@ -1 +1 @@", "@@ -3 +3 @@"), "old\n"],
			[fixturePatch.replace("@@ -1 +1 @@", "@@ -1 +2 @@"), "old\n"],
			[fixturePatch.replace("@@ -1 +1 @@", "@@ -1,0 +1 @@"), "old\n"],
			[fixturePatch.replace("@@ -1 +1 @@", "@@ -1 +1,0 @@"), "old\n"],
			[fixturePatch.replace("@@ -1 +1 @@", "@@ broken @@"), "old\n"],
			[fixturePatch.replace("+new", "?new"), "old\n"],
			[fixturePatch.replace("+++ b/pkg/a.js", "+++ b/other"), "old\n"],
			[fixturePatch.slice(0, -1), "old\n"],
			["", "old\n"],
			["--- a/f\n+++ b/f\n", ""],
			[fixturePatch.replace("--- a/", "--- c/"), "old\n"],
			[two.replace("@@ -3 +3 @@", "@@ -1 +3 @@"), "a\nb\nc\n"],
		]) throws(() => m.applyPatch(patch!, () => source!));
		throws(() => m.applyPatch(two.replace("@@ -3 +3 @@", "@@ -1 +3 @@"), () => "a\nb\nc\n"), /patch_hunk_position/);
		throws(() => m.applyPatch(fixturePatch.replace("@@ -1 +1 @@", "@@ -3 +3 @@"), () => "old\n"), /patch_hunk_position/);
	} },
	{ name: "license-decline-and-engine-only-never-record-new-consent", async run(m) {
		const f = installFixture();
		const receipt = join(f.omo, "LICENSE-ACCEPTED.json");
		try {
			await rejects(m.acceptEngineLicense(f.home, f.stock, {}), /engine_license_declined/);
			strictEqual(existsSync(receipt), false);
			await rejects(m.acceptEngineLicense(f.home, f.stock, { engineOnly: true, acceptLicense: true }));
			strictEqual(existsSync(receipt), false);
			await m.acceptEngineLicense(f.home, f.stock, { acceptLicense: true });
			const accepted = JSON.parse(readFileSync(receipt, "utf8"));
			strictEqual(accepted.license, "Sustainable Use License 1.0");
			strictEqual(accepted.sha256, hash(fixtureLicense));
			strictEqual(Number.isFinite(Date.parse(accepted.acceptedAt)), true);
			await m.acceptEngineLicense(f.home, f.stock, { engineOnly: true });
			strictEqual(readFileSync(receipt, "utf8").includes(accepted.acceptedAt), true);
			writeFileSync(join(f.stock, "node_modules/omo-ai/plugin/LICENSE"), "changed\n");
			await rejects(m.acceptEngineLicense(f.home, f.stock, { engineOnly: true }));
			accepted.sha256 = hash("changed\n");
			accepted.license = "different";
			writeFileSync(receipt, JSON.stringify(accepted));
			await rejects(m.acceptEngineLicense(f.home, f.stock, { engineOnly: true }));
		} finally { f.clean(); }
	} },
	{ name: "license-callback-and-version-input-contract", async run(m) {
		const f = installFixture();
		try {
			let calls = 0;
			await m.acceptEngineLicense(f.home, f.stock, { confirmLicense: async (_summary, path) => {
				strictEqual(path, join(f.stock, "node_modules/omo-ai/plugin/LICENSE"));
				calls++;
				return true;
			} });
			strictEqual(calls, 1);
			strictEqual(m.engineVersion("5.1.30"), "5.1.30");
			strictEqual(m.engineVersion("1.0.0-beta.1"), "1.0.0-beta.1");
			for (const version of ["latest", "../5.1.30", "5.1", "5.1.30;echo bad", "5.1.30\n"]) throws(() => m.engineVersion(version));
		} finally { f.clean(); }
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/engine/apply-patch.ts", anchor: "export function patchPath" },
	{ file: "src/engine/apply-patch.ts", anchor: "if (oldAt < cursor", lines: 1 },
	{ file: "src/engine/apply-patch.ts", anchor: "if (output.length !==", lines: 1 },
	{ file: "src/engine/apply-patch.ts", anchor: "if (source[cursor++] !==", lines: 1 },
	{ file: "src/engine/apply-patch.ts", anchor: "if (removed !== oldCount", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "export function engineVersion" },
	{ file: "src/engine/install.ts", anchor: "export function verifyHashes" },
	{ file: "src/engine/install.ts", anchor: "if (!manifest) throw", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "if (!manifest.files.some", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "if (accepted.license ===", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "if (options.engineOnly)", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "if (!options.acceptLicense", lines: 1 },
];
