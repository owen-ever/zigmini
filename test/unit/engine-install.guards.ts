import { deepStrictEqual, match, rejects, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { message } from "../../src/cli/messages.ts";
import type * as Installer from "../../src/engine/install.ts";
import type * as Patch from "../../src/engine/apply-patch.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { fixtureLicense, fixturePatch, hash, installFixture } from "../fixtures/engine-install.ts";
import { authModuleSource, engineHostSource } from "../fixtures/engine-install-host.ts";
import { engineArtifact, linkingBun, prebuilt } from "../fixtures/engine-artifact-install.ts";
import { makeStore, workerText } from "./thread-gateway-schema.guards.ts";

const WORKER = "node_modules/omo-ai/plugin/extensions/gateway-store-worker.mjs";

const AUTH_MODULE = "node_modules/@code-yeongyu/senpi/dist/modes/rpc/rpc-auth-client.js";

/** An engine whose host demands authentication; `auth` is the stock's rpc-auth-client.js, or absent with null. */
async function authInstall(m: Modules, auth: string | null): Promise<{ readonly result: Promise<string>; readonly link: () => string; readonly clean: () => void }> {
	const f = installFixture();
	writeFileSync(join(f.stock, "node_modules/omo-ai/bin/omo.js"), engineHostSource(undefined, true));
	// The name tells a real engine from a test's plain transport (rpc-socket.ts engineAuthModule).
	writeFileSync(join(f.stock, "node_modules/omo-ai/package.json"), JSON.stringify({ name: "omo-ai" }));
	if (auth !== null) {
		mkdirSync(dirname(join(f.stock, AUTH_MODULE)), { recursive: true });
		writeFileSync(join(f.stock, AUTH_MODULE), auth);
	}
	symlinkSync("previous", join(f.omo, "current"));
	const result = m.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true, smoke: { timeoutMs: 5000 } });
	result.catch(() => {});
	return { result, link: () => readlinkSync(join(f.omo, "current")), clean: f.clean };
}

function writeWorker(candidate: string, migrations: number): void {
	mkdirSync(dirname(join(candidate, WORKER)), { recursive: true });
	writeFileSync(join(candidate, WORKER), workerText(migrations));
}

/** The error of an install whose version command (the engine's own launcher) runs `source`. */
async function versionFailure(m: Modules, source: string, signal?: AbortSignal): Promise<string> {
	const f = installFixture();
	try {
		writeFileSync(join(f.stock, "node_modules/omo-ai/bin/omo.js"), source);
		return await m.installStock("1.0.0", f.omo, undefined, signal).then(() => "no error", (error: Error) => error.message);
	} finally { f.clean(); }
}

/** The same for a command that writes one line and then waits for an answer that never comes; `waiting` runs once it waits. */
async function hangingVersion(m: Modules, waiting: () => void, signal?: AbortSignal): Promise<string> {
	const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => {
		waiting();
		return new Promise<Response>(() => {});
	} });
	try {
		return await m.bounded(versionFailure(m, `console.error("Resolving dependencies"); await fetch("http://127.0.0.1:${server.port}/");\n`, signal), 10_000);
	} finally { await server.stop(true); }
}

export type Modules = typeof Installer & typeof Patch;
const authoritativeLicense = readFileSync(new URL("../../src/engine/omo-ai-LICENSE.md", import.meta.url), "utf8");
const authoritativeHash = hash(authoritativeLicense);

/** The license step of an install: the question, then the record. */
async function accept(m: Modules, home: string, options: Parameters<Modules["confirmEngineLicense"]>[1]): Promise<void> {
	await m.confirmEngineLicense(home, options);
	m.recordEngineLicense(home);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "known-incompatible-shipping-pin-refuses-before-installation-or-link-change", async run(m) {
		const f = installFixture();
		const pin: { threadSchema: number } = JSON.parse(readFileSync(new URL("../../src/engine/compat.json", import.meta.url), "utf8"));
		const agentDir = join(f.home, "shared-agent");
		let downloads = 0;
		const registry = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => {
			downloads++;
			return new Response("not found", { status: 404 });
		} });
		try {
			makeStore(agentDir, pin.threadSchema + 1);
			symlinkSync("previous", join(f.omo, "current"));
			const before = readdirSync(f.omo).sort();
			await rejects(m.installEngine({ home: f.home, agentDir, acceptLicense: true,
				registry: `http://127.0.0.1:${registry.port}` }),
				new RegExp(`engine_schema_incompatible:store=${pin.threadSchema + 1},supported=${pin.threadSchema}$`));
			strictEqual(downloads, 0);
			deepStrictEqual(readdirSync(f.omo).sort(), before);
			strictEqual(readlinkSync(join(f.omo, "current")), "previous");
		} finally {
			await registry.stop(true);
			f.clean();
		}
	} },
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
			deepStrictEqual(notice.split("\n").filter((line) => line.startsWith("- node_modules/")), [`- ${f.file}`]);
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
	{ name: "replace-blocks-change-exactly-one-occurrence-and-chain-in-order", run(m) {
		const block = (old: string, replacement: string) => `${m.REPLACE_BLOCK}\n-${old}\n+${replacement}\n`;
		const one = `--- a/f\n+++ b/f\n${block("b(1)", "b(2)")}`;
		strictEqual(m.applyPatch(one, () => "a();b(1);c()").get("f"), "a();b(2);c()");
		strictEqual(m.applyPatch(`--- a/f\n+++ b/f\n${block("x", "")}`, () => "axb").get("f"), "ab");
		const chained = `--- a/f\n+++ b/f\n${block("a", "A")}${block("A;b", "B")}--- a/g\n+++ b/g\n@@ -1 +1 @@\n-old\n+new\n`;
		const result = m.applyPatch(chained, (path) => path === "f" ? "a;b;c" : "old\n");
		strictEqual(result.get("f"), "B;c");
		strictEqual(result.get("g"), "new\n");
		throws(() => m.applyPatch(one, () => "a();c()"), /patch_replace_match/);
		throws(() => m.applyPatch(one, () => "b(1);b(1)"), /patch_replace_match/);
		throws(() => m.applyPatch(`--- a/f\n+++ b/f\n${block("aa", "b")}`, () => "aaa"), /patch_replace_match/);
		throws(() => m.applyPatch(`--- a/f\n+++ b/f\n${block("", "x")}`, () => "abc"), /patch_replace_invalid/);
		throws(() => m.applyPatch(`--- a/f\n+++ b/f\n${m.REPLACE_BLOCK}\n+b(2)\n-b(1)\n`, () => "b(1)"), /patch_replace_invalid/);
		throws(() => m.applyPatch(`--- a/f\n+++ b/f\n${m.REPLACE_BLOCK}\n-b(1)\n b(2)\n`, () => "b(1)"), /patch_replace_invalid/);
	} },
	{ name: "a-declined-license-and-an-engine-only-run-nobody-can-answer-record-no-consent", async run(m) {
		const f = installFixture();
		const receipt = join(f.omo, "LICENSE-ACCEPTED.json");
		try {
			await rejects(accept(m, f.home, {}), /engine_license_declined/);
			strictEqual(existsSync(receipt), false);
			await rejects(accept(m, f.home, { engineOnly: true, confirmLicense: async () => false }), /engine_license_declined/);
			await rejects(accept(m, f.home, { engineOnly: true }), { message: message("ko", "engineLicenseMissing") });
			strictEqual(existsSync(receipt), false);
			await accept(m, f.home, { acceptLicense: true });
			const accepted = JSON.parse(readFileSync(receipt, "utf8"));
			strictEqual(accepted.license, "Sustainable Use License 1.0");
			strictEqual(accepted.sha256, authoritativeHash);
			strictEqual(accepted.sha256 === hash(fixtureLicense), false);
			strictEqual(Number.isFinite(Date.parse(accepted.acceptedAt)), true);
			await accept(m, f.home, { engineOnly: true });
			strictEqual(readFileSync(receipt, "utf8").includes(accepted.acceptedAt), true);
			accepted.sha256 = hash("changed\n");
			writeFileSync(receipt, JSON.stringify(accepted));
			await rejects(accept(m, f.home, { engineOnly: true }), { message: message("ko", "engineLicenseChanged") });
			accepted.sha256 = authoritativeHash;
			accepted.license = "different";
			writeFileSync(receipt, JSON.stringify(accepted));
			await rejects(accept(m, f.home, { engineOnly: true }));
		} finally { f.clean(); }
	} },
	{ name: "bug-983-an-engine-only-run-of-the-user-records-the-consent-after-a-yes-or-with-the-flag", async run(m) {
		for (const [before, options] of [
			[null, { acceptLicense: true }], [null, { confirmLicense: async () => true }], ["old text\n", { acceptLicense: true }], ["old text\n", { confirmLicense: async () => true }],
		] as const) {
			const f = installFixture();
			const receipt = join(f.omo, "LICENSE-ACCEPTED.json");
			try {
				if (before !== null) writeFileSync(receipt, JSON.stringify({ license: "Sustainable Use License 1.0", sha256: hash(before) }));
				strictEqual(m.engineLicenseAccepted(f.home), false);
				await accept(m, f.home, { engineOnly: true, ...options });
				strictEqual(JSON.parse(readFileSync(receipt, "utf8")).sha256, authoritativeHash);
				strictEqual(m.engineLicenseAccepted(f.home), true);
			} finally { f.clean(); }
		}
	} },
	{ name: "bug-983-the-consent-for-an-update-keeps-the-one-to-the-running-version-and-a-broken-receipt-is-none", async run(m) {
		const f = installFixture();
		const [receipt, next] = ["LICENSE-ACCEPTED.json", "LICENSE-ACCEPTED.next.json"].map((name) => join(f.omo, name)) as [string, string];
		try {
			writeFileSync(receipt, "{");
			deepStrictEqual(m.acceptedLicenses(f.home), []);
			await accept(m, f.home, { acceptLicense: true });
			const first = readFileSync(receipt, "utf8");
			m.acceptNextEngineLicense(f.home, hash("next text\n"));
			deepStrictEqual(m.acceptedLicenses(f.home), [authoritativeHash, hash("next text\n")]);
			strictEqual(readFileSync(receipt, "utf8"), first);
			// As the version that the update brought: only the consent given for the update names its text.
			writeFileSync(receipt, JSON.stringify({ license: "Sustainable Use License 1.0", sha256: hash("old text\n") }));
			m.acceptNextEngineLicense(f.home, authoritativeHash);
			await accept(m, f.home, { engineOnly: true });
			strictEqual(JSON.parse(readFileSync(receipt, "utf8")).sha256, hash("old text\n"));
			// Its next update must not lose that consent.
			m.acceptNextEngineLicense(f.home, hash("third text\n"));
			deepStrictEqual(m.acceptedLicenses(f.home), [authoritativeHash, hash("third text\n")]);
			strictEqual(statSync(next).mode & 0o777, 0o600);
		} finally { f.clean(); }
	} },
	{ name: "bug-983-without-the-consent-nothing-is-downloaded", async run(m) {
		const f = installFixture();
		try {
			rmSync(f.stock, { recursive: true });
			const phases: string[] = [];
			await rejects(m.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, engineOnly: true, registry: "http://127.0.0.1:1", onPhase: (phase) => { phases.push(phase); } }),
				{ message: message("ko", "engineLicenseMissing") });
			deepStrictEqual(phases, []);
		} finally { f.clean(); }
	} },
	{ name: "license-callback-and-version-input-contract", async run(m) {
		const f = installFixture();
		try {
			let calls = 0;
			await accept(m, f.home, { confirmLicense: async (_summary, path) => {
				strictEqual(readFileSync(path, "utf8"), authoritativeLicense);
				calls++;
				return true;
			} });
			strictEqual(calls, 1);
			strictEqual(m.engineVersion("5.1.30"), "5.1.30");
			strictEqual(m.engineVersion("1.0.0-beta.1"), "1.0.0-beta.1");
			for (const version of ["latest", "../5.1.30", "5.1", "5.1.30;echo bad", "5.1.30\n"]) throws(() => m.engineVersion(version));
		} finally { f.clean(); }
	} },
	{ name: "absolute-stock-links-become-self-contained-relative-candidate-links", run(m) {
		const f = installFixture();
		try {
			symlinkSync(join(f.stock, f.file), join(f.stock, "node_modules/.bin/second"));
			m.buildPatched("1.0.0", f.omo, f.patches);
			for (const name of ["omo", "second"]) {
				const link = join(f.candidate, "node_modules/.bin", name);
				strictEqual(isAbsolute(readlinkSync(link)), false);
				strictEqual(relative(realpathSync(f.candidate), realpathSync(link)).startsWith("../"), false);
			}
			strictEqual(m.candidateExecutable(f.candidate), realpathSync(join(f.candidate, "node_modules/omo-ai/bin/omo.js")));
			strictEqual(realpathSync(join(f.stock, "node_modules/.bin/omo")), realpathSync(join(f.stock, "node_modules/omo-ai/bin/omo.js")));
			rmSync(f.stock, { recursive: true });
			strictEqual(existsSync(m.candidateExecutable(f.candidate)), true);
		} finally { f.clean(); }
	} },
	{ name: "candidate-executable-rejects-stock-sibling-and-parent-targets", run(m) {
		const f = installFixture();
		try {
			m.buildPatched("1.0.0", f.omo, f.patches);
			const link = join(f.candidate, "node_modules/.bin/omo");
			for (const target of [join(f.stock, "node_modules/omo-ai/bin/omo.js"), f.home, f.omo]) {
				rmSync(link);
				symlinkSync(target, link);
				throws(() => m.candidateExecutable(f.candidate), /engine_candidate_executable_escape/);
			}
		} finally { f.clean(); }
	} },
	{ name: "existing-candidate-repairs-its-notice-and-stock-link", run(m) {
		const f = installFixture();
		try {
			m.buildPatched("1.0.0", f.omo, f.patches);
			const notice = join(f.candidate, "ZIGMINI-MODIFIED.md");
			const expected = readFileSync(notice, "utf8");
			rmSync(notice);
			const link = join(f.candidate, "node_modules/.bin/omo");
			rmSync(link);
			symlinkSync(join(f.stock, "node_modules/omo-ai/bin/omo.js"), link);
			m.buildPatched("1.0.0", f.omo, f.patches);
			strictEqual(readFileSync(notice, "utf8"), expected);
			strictEqual(m.candidateExecutable(f.candidate), realpathSync(join(f.candidate, "node_modules/omo-ai/bin/omo.js")));
			writeFileSync(notice, "stale\n");
			m.buildPatched("1.0.0", f.omo, f.patches);
			strictEqual(readFileSync(notice, "utf8"), expected);
		} finally { f.clean(); }
	} },
	{ name: "vendored-sul-is-pinned-and-never-replaced-by-the-bundled-mit-license", async run(m) {
		const f = installFixture();
		try {
			strictEqual(m.readEngineLicense(), authoritativeLicense);
			strictEqual(m.OMO_LICENSE_SHA256, authoritativeHash);
			const corrupt = join(f.home, "corrupt-license.md");
			writeFileSync(corrupt, fixtureLicense);
			throws(() => m.readEngineLicense(pathToFileURL(corrupt)), /engine_license_integrity_mismatch/);
			m.buildPatched("1.0.0", f.omo, f.patches);
			const notice = readFileSync(join(f.candidate, "ZIGMINI-MODIFIED.md"), "utf8");
			strictEqual(notice.split("## Sustainable Use License 1.0\n\n")[1]?.split("\n## MIT License, bundled Senpi components\n\n")[0], authoritativeLicense);
			strictEqual(notice.split("## MIT License, bundled Senpi components\n\n")[1], fixtureLicense);
			await accept(m, f.home, { acceptLicense: true });
			const accepted = JSON.parse(readFileSync(join(f.omo, "LICENSE-ACCEPTED.json"), "utf8"));
			strictEqual(accepted.sha256, authoritativeHash);
		} finally { f.clean(); }
	} },
	{ name: "cached-version-output-must-match-the-requested-version", async run(m) {
		const f = installFixture();
		const entry = join(f.stock, "node_modules/omo-ai/bin/omo.js");
		try {
			deepStrictEqual(await m.installStock("1.0.0", f.omo), { omo: "1.0.0", senpi: "1.0.0" });
			for (const text of ["success", "omo 9.9.9 (engine: senpi 1.0.0)"]) {
				writeFileSync(entry, `console.log(${JSON.stringify(text)});\n`);
				await rejects(m.installStock("1.0.0", f.omo), /engine_version_mismatch/);
			}
		} finally { f.clean(); }
	} },
	{ name: "final-link-check-refuses-a-link-replaced-during-smoke", async run(m) {
		const f = installFixture();
		try {
			const link = join(f.candidate, "node_modules/.bin/omo");
			const entry = join(f.stock, "node_modules/omo-ai/bin/omo.js");
			const source = 'import {rmSync,symlinkSync} from "node:fs";\n' + engineHostSource().replace(
				'case "close_session": data = {}; break;',
				`case "close_session": rmSync(${JSON.stringify(link)}); symlinkSync(${JSON.stringify(entry)}, ${JSON.stringify(link)}); data = {}; break;`,
			);
			writeFileSync(entry, source);
			symlinkSync("previous", join(f.omo, "current"));
			await rejects(m.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true }), /engine_candidate_executable_escape/);
			strictEqual(readlinkSync(join(f.omo, "current")), "previous");
		} finally { f.clean(); }
	} },
	{ name: "a-candidate-that-cannot-read-the-agent-store-is-refused-before-license-smoke-or-link", async run(m) {
		const f = installFixture();
		try {
			m.buildPatched("1.0.0", f.omo, f.patches);
			writeWorker(f.candidate, 7);
			const agentDir = join(f.home, "agent");
			makeStore(agentDir, 10);
			symlinkSync("previous", join(f.omo, "current"));
			await rejects(m.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true, agentDir }), /engine_schema_incompatible:store=10,supported=7$/);
			strictEqual(readlinkSync(join(f.omo, "current")), "previous");
			strictEqual(existsSync(join(f.omo, "LICENSE-ACCEPTED.json")), false);
			deepStrictEqual(readdirSync(f.omo).filter((name) => name.startsWith(".")), []);
			throws(() => m.assertStoreCompatible(agentDir, f.candidate), /engine_schema_incompatible/);
			makeStore(join(f.home, "same"), 7);
			m.assertStoreCompatible(join(f.home, "same"), f.candidate);
			m.assertStoreCompatible(join(f.home, "none"), f.candidate);
			rmSync(join(f.candidate, WORKER));
			throws(() => m.assertStoreCompatible(agentDir, f.candidate), /^Error: engine_schema_unknown:ENOENT/);
		} finally { f.clean(); }
	} },
	{ name: "bug-724-a-candidate-that-does-not-state-its-schema-support-is-refused-before-license-smoke-or-link", async run(m) {
		const f = installFixture();
		try {
			writeFileSync(join(f.stock, "node_modules/omo-ai/bin/omo.js"), engineHostSource());
			writeFileSync(join(f.stock, WORKER), "var Le=[1,2];");
			makeStore(join(f.home, "agent"), 1);
			symlinkSync("previous", join(f.omo, "current"));
			// A store the engine may not read, no store yet, and an install that names no agent folder (zigmini migrate).
			for (const agentDir of [join(f.home, "agent"), join(f.home, "none"), undefined]) {
				await rejects(m.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true, ...(agentDir === undefined ? {} : { agentDir }) }),
					/^Error: engine_schema_unknown:schema_check_not_found:/);
				strictEqual(readlinkSync(join(f.omo, "current")), "previous");
				strictEqual(existsSync(join(f.omo, "LICENSE-ACCEPTED.json")), false);
			}
		} finally { f.clean(); }
	} },
	{ name: "bug-723-a-command-error-ends-with-the-last-lines-the-command-wrote", async run(m) {
		const write = (stream: "log" | "error", text: string, code: number) => `console.${stream}(${JSON.stringify(text)}); process.exitCode = ${code};\n`;
		strictEqual(await versionFailure(m, write("error", "one\ntwo\n\n  three\r\nfour\n\u001b[31mfive\u001b[0m\nsix", 7)), "engine_command_failed:7: two | three | four | five | six");
		strictEqual(await versionFailure(m, write("log", "only on stdout", 1)), "engine_command_failed:1: only on stdout");
		strictEqual(await versionFailure(m, "process.exitCode = 3;\n"), "engine_command_failed:3");
		const long = await versionFailure(m, write("error", `${"x".repeat(900)}END`, 1));
		strictEqual(long, `engine_command_failed:1: ${"x".repeat(497)}END`);
	} },
	{ name: "note-728-every-command-of-an-installation-gives-up-a-connection-that-stands-still", async run(m) {
		// Without the variable Bun waits for many minutes on a line that is there and brings nothing; the download of the engine file waits 30 s.
		strictEqual(await versionFailure(m, "console.error(`waits ${process.env.BUN_CONFIG_HTTP_IDLE_TIMEOUT} s`); process.exitCode = 3;\n"), "engine_command_failed:3: waits 30 s");
	} },
	{ name: "note-728-the-line-counts-as-dead-only-after-nine-questions-in-a-row-without-an-answer", async run(m) {
		const real = { fetch: globalThis.fetch, timeout: AbortSignal.timeout };
		const asked: { url: string; method?: string; signal: AbortSignal; answer: ReturnType<typeof Promise.withResolvers<Response>> }[] = [], limits: number[] = [];
		globalThis.fetch = ((url: string, init: RequestInit) => {
			const answer = Promise.withResolvers<Response>();
			asked.push({ url, method: init.method, signal: init.signal!, answer });
			return answer.promise;
		}) as typeof fetch;
		AbortSignal.timeout = (ms) => { limits.push(ms); return new AbortController().signal; };
		try {
			let tick = () => {}, dead = 0, cancelled = 0;
			const stop = m.watchLine("http://registry.invalid/", () => { dead++; }, (next) => { tick = next; return () => { cancelled++; }; });
			const ticks = (count: number) => { for (let each = 0; each < count; each++) tick(); };
			ticks(9);
			deepStrictEqual([asked.length, dead], [9, 0]);
			// Any answer counts, also a late one and an error of the server; a question that failed is none.
			asked[2]!.answer.resolve(new Response(null, { status: 503 }));
			asked[3]!.answer.reject(new Error("ConnectionRefused"));
			await asked[2]!.answer.promise;
			await asked[3]!.answer.promise.catch(() => {});
			await Promise.resolve();
			ticks(9);
			strictEqual(dead, 0);
			ticks(1);
			deepStrictEqual([asked.length, dead, cancelled], [18, 1, 0]);
			deepStrictEqual([asked[0]!.url, asked[0]!.method, new Set(limits)], ["http://registry.invalid/", "HEAD", new Set([120_000])]);
			strictEqual(asked[17]!.signal.aborted, false);
			stop();
			deepStrictEqual([cancelled, asked[17]!.signal.aborted], [1, true]);
		} finally { Object.assign(globalThis, { fetch: real.fetch }); AbortSignal.timeout = real.timeout; }
	} },
	{ name: "note-728-packages-on-a-line-that-brings-nothing-end-with-the-host-and-what-happened", async run(m) {
		const real = { set: globalThis.setInterval, clear: globalThis.clearInterval };
		const f = installFixture();
		rmSync(f.stock, { recursive: true, force: true });
		const every: number[] = [], cleared: unknown[] = [];
		let tick = () => {};
		const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
			// Bun asks for the package and waits: from now on the line brings nothing.
			if (req.method === "GET") for (let each = 0; each < 10; each++) tick();
			return new Promise<Response>(() => {});
		} });
		Object.assign(globalThis, { setInterval: (next: () => void, ms: number) => { every.push(ms); tick = next; return "the watch"; }, clearInterval: (id: unknown) => { cleared.push(id); } });
		try {
			strictEqual(await m.bounded(m.installStock("1.0.0", f.omo, `http://127.0.0.1:${server.port}/`).then(() => "no error", (error: Error) => error.message), 20_000),
				`engine_download_failed: 127.0.0.1:${server.port}: stalled: nothing arrived for 180 s`);
			deepStrictEqual([every, cleared], [[20_000], ["the watch"]]);
		} finally {
			Object.assign(globalThis, { setInterval: real.set, clearInterval: real.clear });
			await server.stop(true);
			f.clean();
		}
	} },
	{ name: "bug-723-a-command-error-shows-no-credential-and-no-home-folder", async run(m) {
		const [password, setting, token] = [["pa", "ss", "w0rd"].join(""), ["c2V0", "dGluZw"].join(""), `npm_${"a1B2".repeat(9)}`];
		const lines = [`GET https://someone:${password}@registry.example.com/omo-ai - 404`, `//registry.example.com/:_authToken=${setting}`,
			`npm token ${token} was refused`, `ENOSPC: no space left on device, open '${join(homedir(), "omo/x")}'`, "GET https://registry.example.com/@scope/pkg - 404"];
		const text = await versionFailure(m, `console.error(${JSON.stringify(lines.join("\n"))}); process.exitCode = 1;\n`);
		deepStrictEqual(text.split(" | "), ["engine_command_failed:1: GET https://[redacted]@registry.example.com/omo-ai - 404", "//registry.example.com/:_authToken=[redacted]",
			"npm token [redacted] was refused", "ENOSPC: no space left on device, open '~/omo/x'", "GET https://registry.example.com/@scope/pkg - 404"]);
	} },
	{ name: "bug-723-the-120-second-limit-has-its-own-error-and-a-callers-abort-keeps-the-exit-code", async run(m) {
		const limit = new AbortController();
		const asked: number[] = [];
		const real = AbortSignal.timeout;
		AbortSignal.timeout = (ms) => { asked.push(ms); return limit.signal; };
		try {
			strictEqual(await hangingVersion(m, () => limit.abort()), "engine_command_timeout: Resolving dependencies");
			deepStrictEqual(asked, [120_000]);
		} finally { AbortSignal.timeout = real; }
		const stopped = new AbortController();
		strictEqual(await hangingVersion(m, () => stopped.abort(), stopped.signal), "engine_command_failed:143");
	} },
	{ name: "smoke-authenticates-through-the-selected-engine-with-the-smoke-agent-key-root-and-keeps-queued-frames", async run(m) {
		const run = await authInstall(m, authModuleSource());
		try {
			strictEqual(await run.result, "1.0.0-zgw");
			strictEqual(run.link(), "1.0.0-zgw");
		} finally { run.clean(); }
	} },
	{ name: "an-engine-without-its-authentication-module-is-refused-by-name-and-never-reached-without-it", async run(m) {
		const run = await authInstall(m, null);
		try {
			await rejects(run.result, /engine_rpc_auth_module_missing/);
			strictEqual(run.link(), "previous");
		} finally { run.clean(); }
	} },
	{ name: "a-failed-authentication-fails-the-smoke-with-its-cause-and-never-falls-back", async run(m) {
		const run = await authInstall(m, authModuleSource("rpc_auth_key_missing"));
		try {
			await rejects(run.result, /rpc_auth_key_missing/);
			strictEqual(run.link(), "previous");
		} finally { run.clean(); }
	} },
	{ name: "a-manifest-is-of-exactly-one-kind-and-an-artifact-is-no-patch-set", run(m) {
		const f = installFixture();
		try {
			const read = (value: unknown) => {
				writeFileSync(f.manifestPath, JSON.stringify(value));
				return m.manifestOf("1.0.0", f.patches);
			};
			const artifact = { sha256: "a".repeat(64), size: 5, urls: ["https://example.com/engine.tar.gz"], packages: { "a@1.0.0": "b".repeat(64) } };
			const { files, patches } = f.manifest;
			deepStrictEqual(read(f.manifest), f.manifest);
			const built = read({ revision: 4, artifact })!;
			deepStrictEqual([built.version, built.revision, built.artifact], [undefined, 4, artifact]);
			const own = read({ version: "0.0.1-beta", revision: 2, artifact })!;
			deepStrictEqual([own.version, own.revision, own.artifact], ["0.0.1-beta", 2, artifact]);
			for (const kind of [{ artifact }, f.manifest]) throws(() => read({ ...kind, version: "0.0.1-beta.2", revision: 2 }), /^Error: engine_own_version_invalid$/);
			for (const more of [{ files }, { patches }, f.manifest]) throws(() => read({ artifact, ...more }), /^Error: engine_manifest_two_kinds$/);
			for (const none of [{ revision: 4 }, { ...f.manifest, files: [] }, { ...f.manifest, patches: [] }]) throws(() => read(none), /^Error: engine_manifest_empty$/);
			throws(() => m.verifyHashes(f.stock, built, "patchedSha256"), /^Error: engine_manifest_not_patches$/);
			read({ artifact });
			throws(() => m.buildPatched("1.0.0", f.omo, f.patches), /^Error: engine_manifest_not_patches$/);
			strictEqual(existsSync(f.candidate), false);
		} finally { f.clean(); }
	} },
	{ name: "an-artifact-engine-takes-the-same-license-schema-smoke-and-link-steps-and-never-the-stock-engine", async run(m) {
		const f = installFixture();
		let asked = 0;
		const registry = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => {
			asked++;
			return new Response("not found", { status: 404 });
		} });
		try {
			const artifact = engineArtifact();
			writeFileSync(f.manifestPath, JSON.stringify({ artifact: artifact.source() }));
			rmSync(f.stock, { recursive: true });
			await prebuilt(f.omo, artifact);
			symlinkSync("previous", join(f.omo, "current"));
			const phases: string[] = [];
			const install = (agentDir: string) => m.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, registry: registry.url.href, acceptLicense: true, agentDir,
				smoke: { timeoutMs: 5000 }, onPhase: (phase) => { phases.push(phase); } });
			makeStore(join(f.home, "newer"), 4);
			await rejects(install(join(f.home, "newer")), /engine_schema_incompatible:store=4,supported=3$/);
			strictEqual(readlinkSync(join(f.omo, "current")), "previous");
			phases.length = 0;
			makeStore(join(f.home, "same"), 3);
			strictEqual(await install(join(f.home, "same")), "1.0.0-zgw");
			deepStrictEqual(phases, ["download", "license", "check", "ready"]);
			strictEqual(readlinkSync(join(f.omo, "current")), "1.0.0-zgw");
			deepStrictEqual([asked, existsSync(f.stock)], [0, false]);
		} finally {
			await registry.stop(true);
			f.clean();
		}
	} },
	{ name: "bug-998-damage-that-would-end-the-engine-at-its-start-is-found-before-it-starts", async run(m) {
		const f = installFixture();
		try {
			const damaged = "process.exit(3);\n", whole = "//".padEnd(damaged.length);
			const artifact = engineArtifact({ needs: "../../from-npm/index.js", npm: { "from-npm": { id: "from-npm@1.0.0", files: { "index.js": whole } } } });
			writeFileSync(f.manifestPath, JSON.stringify({ artifact: artifact.source("http://127.0.0.1:1/engine") }));
			rmSync(f.stock, { recursive: true });
			await prebuilt(f.omo, artifact, linkingBun(artifact, join(f.home, "cache")));
			const file = join(f.omo, "1.0.0-zgw/node_modules/from-npm/index.js"), phases: string[] = [];
			const install = (inUse?: boolean, capabilities: readonly string[] = []) => {
				phases.length = 0;
				return m.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true, smoke: { timeoutMs: 5000, capabilities }, onPhase: (phase) => { phases.push(phase); },
					...(inUse === undefined ? {} : { inUse: async () => inUse }) }).catch((error: Error) => error.message);
			};
			strictEqual(await install(false), "1.0.0-zgw");
			strictEqual(await install(false, ["no_such_capability"]), "engine_capability_unknown:no_such_capability");
			writeFileSync(file, damaged);
			strictEqual(await install(), "engine_hash_mismatch:node_modules/from-npm");
			strictEqual(await install(true), message("ko", "engineInUse"));
			// It goes for a new copy, which this fixture's address does not have; the folder stays.
			match(await install(false), /^깨진 엔진 파일이 있어 .* 까닭: engine_download_failed: 127\.0\.0\.1:1: /);
			deepStrictEqual([readFileSync(file, "utf8"), phases], [damaged, ["download"]]);
		} finally { f.clean(); }
	} },
	{ name: "a-candidate-that-supports-the-store-schema-is-selected", async run(m) {
		const f = installFixture();
		try {
			writeFileSync(join(f.stock, "node_modules/omo-ai/bin/omo.js"), engineHostSource());
			m.buildPatched("1.0.0", f.omo, f.patches);
			// Bug 238: a store newer than the pinned engine supports, which this other candidate reads. A fixed 10 stopped
			// meaning that once the pin moved to schema 10, so the pin-only pre-check could run for every version unseen.
			const pin: { threadSchema: number } = JSON.parse(readFileSync(new URL("../../src/engine/compat.json", import.meta.url), "utf8"));
			writeWorker(f.candidate, pin.threadSchema + 1);
			const agentDir = join(f.home, "agent");
			makeStore(agentDir, pin.threadSchema + 1);
			symlinkSync("previous", join(f.omo, "current"));
			strictEqual(await m.installEngine({ home: f.home, version: "1.0.0", patchDir: f.patches, acceptLicense: true, agentDir }), "1.0.0-zgw");
			strictEqual(readlinkSync(join(f.omo, "current")), "1.0.0-zgw");
		} finally { f.clean(); }
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/engine/install.ts", anchor: "if (options.agentDir !== undefined && version === pin.omo)" },
	{ file: "src/engine/install.ts", anchor: "export function assertStoreCompatible(" },
	{ file: "src/engine/install.ts", anchor: "assertStoreCompatible(options.agentDir, candidate);", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "function commandOutput(" },
	{ file: "src/engine/install.ts", anchor: "async function command(" },
	{ file: "src/engine/install.ts", anchor: "export function watchLine(" },
	{ file: "src/engine/install.ts", anchor: "else ws.data.queue.push(String(message));", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "for (const frame of ws.data.queue.splice(0))", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "handshake.reject(error instanceof Error", lines: 1 },
	{ file: "src/engine/apply-patch.ts", anchor: "export function patchPath" },
	{ file: "src/engine/apply-patch.ts", anchor: "if (oldAt < cursor", lines: 1 },
	{ file: "src/engine/apply-patch.ts", anchor: "if (output.length !==", lines: 1 },
	{ file: "src/engine/apply-patch.ts", anchor: "if (source[cursor++] !==", lines: 1 },
	{ file: "src/engine/apply-patch.ts", anchor: "if (removed !== oldCount", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "export function engineVersion" },
	{ file: "src/engine/install.ts", anchor: "const build = engineBuild(value);", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "if (value.artifact !== undefined) {" },
	{ file: "src/engine/install.ts", anchor: "if (!value.files?.length", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "export function verifyHashes" },
	{ file: "src/engine/install.ts", anchor: "if (!manifest) throw", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "if (!manifest.files.some", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "function acceptedText(" },
	{ file: "src/engine/license-receipt.ts", anchor: "export function hasLicenseReceipt(" },
	{ file: "src/engine/install.ts", anchor: "export function acceptNextEngineLicense(" },
	{ file: "src/engine/install.ts", anchor: "export function recordEngineLicense(" },
	{ file: "src/engine/install.ts", anchor: "if (engineLicenseAccepted(home)) return;", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "if (options.engineOnly && !options.acceptLicense", lines: 3 },
	{ file: "src/engine/install.ts", anchor: "if (!options.acceptLicense", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "if (!match || match[1] !== version)", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "function inside(" },
	{ file: "src/engine/install.ts", anchor: "export function candidateExecutable" },
	{ file: "src/engine/install.ts", anchor: "if (inside(source, target))", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "export function readEngineLicense" },
	{ file: "src/engine/install.ts", anchor: "candidateExecutable(candidate);", lines: 1 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	...await import(join(src, "engine/install.ts")),
	...await import(join(src, "engine/apply-patch.ts")),
});
