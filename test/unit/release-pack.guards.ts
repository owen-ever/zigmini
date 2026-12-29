import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { makeDex } from "../fixtures/private-dex.ts";
import { makeZip } from "./private-strings.guards.ts";
import { writeBaselineAtomic } from "../../src/security/baseline.ts";

// Mutation guard tests for scripts/release-pack.ts (npm distribution plan, Todo 28). They take the module as a parameter so
// the mutation run can execute them against a mutated copy. Flow guards build a small git repository in a temp directory,
// run the real git, npm pack, tar and secret scan there, and fake only npm whoami/view and the Android build.

export const ROOT = join(import.meta.dir, "..", "..");
export const PACK_FILE = "scripts/release-pack.ts";
export type ReleasePack = typeof import("../../scripts/release-pack.ts");

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"export function treeProblems", "export function npmUser", "export function nameStatus", "export function gradleVersion",
	"export function noticeProblems", "export function parsePackResult", "export function packProblems", "export function tarballFileSha",
	"export function releasePack", "export function defaultDeps", "export function engineAddressProblems",
].map((anchor) => ({ file: PACK_FILE, anchor }));

const VERSION = "1.2.3-beta.4";
const ROOT_PKG = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as Record<string, unknown>;
const NOTICE = JSON.parse(readFileSync(join(ROOT, "assets/permission-notice.json"), "utf8")) as { version: number; text: string };
const REQUIRED = ["bin/zigmini", "src/main.ts", "src/cli/main.ts", "web/index.html", "host/omo-bridge/bridge.ts", "LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md",
	"host/omo-check/patches/LICENSE.md", "docs/manual.md", "docs/manual.ko.md",
	"assets/agent/gateway-rules.md", "assets/agent/gateway-request-rules.md",
	"assets/agent/introduction.md", "assets/agent/introduction.ko.md", "src/security/repo-scan.ts"];
const APK_BYTES = makeZip([{ name: "classes.dex", data: makeDex({ strings: ["zgw-qa"] }) }]);
const NOT_LOGGED_IN = { code: 1, stdout: "", stderr: "npm error code ENEEDAUTH\n" };
const NAME_FREE = { code: 1, stdout: '{"error":{"code":"E404","summary":"Not Found"}}', stderr: "npm error code E404\n" };
const SECRET_LINE = `export const leaked = "ghp_${"a1B2c3D4e5".repeat(3)}a1B2c3";\n`;

function git(cwd: string, ...args: string[]): string {
	const run = Bun.spawnSync(["git", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false",
		"-c", "user.name=qa", "-c", "user.email=qa@example.com", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
	if (run.exitCode !== 0) throw new Error(`git ${args[0]} failed: ${run.stderr.toString()}`);
	return run.stdout.toString();
}

export interface RepoOptions {
	readonly version?: string;
	readonly gradleName?: string;
	readonly gradleCode?: number;
	readonly tag?: string | null;
	readonly files?: Record<string, string>;
	readonly untracked?: Record<string, string>;
	readonly notice?: Record<string, unknown>;
}

export function makeRepo(options: RepoOptions = {}): string {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-release-repo-")));
	const version = options.version ?? VERSION;
	const write = (path: string, text: string) => {
		mkdirSync(join(dir, path, ".."), { recursive: true });
		writeFileSync(join(dir, path), text);
	};
	write("package.json", `${JSON.stringify({
		name: "zigmini", version, bin: { zigmini: "bin/zigmini" }, files: ["bin/", "src/", "web/", "host/", "assets/", "docs/manual.md", "docs/manual.ko.md", "LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"],
		license: "Apache-2.0", zigmini: { permissionNotice: options.notice ?? (ROOT_PKG.zigmini as Record<string, unknown>).permissionNotice },
	}, null, 2)}\n`);
	for (const path of REQUIRED) write(path, "export {};\n");
	write("assets/permission-notice.json", `${JSON.stringify(NOTICE, null, 2)}\n`);
	write("android/app/build.gradle.kts", `android {\n    defaultConfig {\n        versionCode = ${options.gradleCode ?? 21}\n        versionName = "${options.gradleName ?? version}"\n    }\n}\n`);
	write("android/app/src/main/App.kt", "package dev.zigmini.app\n");
	write("android/core/src/main/Core.kt", "package dev.zigmini.core\n");
	write(".gitignore", "dist/\nassets/android/\n");
	for (const [path, text] of Object.entries(options.files ?? {})) write(path, text);
	git(dir, "init", "-q");
	git(dir, "add", "-A");
	git(dir, "commit", "-q", "-m", "fixture");
	if (options.tag !== null) git(dir, "tag", options.tag ?? `v${version}`);
	for (const [path, text] of Object.entries(options.untracked ?? {})) write(path, text);
	return dir;
}

export interface FlowOptions {
	readonly whoami?: { code: number; stdout: string; stderr: string };
	readonly view?: { code: number; stdout: string; stderr: string };
	readonly buildCode?: number;
	readonly buildWritesApk?: boolean;
	readonly tarballSecrets?: number;
	readonly packFails?: "dry-run" | "pack";
	readonly privateList?: string | null;
	/** The repository has an engine pin, as the real one. */
	readonly engine?: boolean;
	/** The answer of the check that both addresses give the engine. */
	readonly addresses?: { code: number; stdout: string; stderr: string };
}

export interface Flow {
	readonly code: number;
	readonly out: string[];
	readonly err: string[];
	readonly builds: number;
	readonly scans: { pack: string; apkSources: boolean }[];
}

export function runFlow(mod: ReleasePack, root: string, options: FlowOptions = {}): Flow {
	const out: string[] = [];
	const err: string[] = [];
	const scans: { pack: string; apkSources: boolean }[] = [];
	let builds = 0;
	const real = mod.defaultDeps(root);
	const code = mod.releasePack({
		...real,
		...(options.engine === true ? { engineFiles: () => [] } : {}),
		exec: (cmd, cwd) => {
			if (cmd[1] === "scripts/engine-pack.ts" && cmd[2] === "--check-addresses") return options.addresses ?? { code: 0, stdout: "", stderr: "" };
			if (cmd[0] === "npm" && cmd[1] === "whoami") return options.whoami ?? NOT_LOGGED_IN;
			if (cmd[0] === "npm" && cmd[1] === "view") return options.view ?? NAME_FREE;
			if (cmd[0] === "npm" && cmd[1] === "pack" && options.packFails === (cmd.includes("--dry-run") ? "dry-run" : "pack")) {
				return { code: 1, stdout: "", stderr: "npm error code EJSONPARSE\nmore\n" };
			}
			return mod.defaultExec(cmd, cwd);
		},
		buildApk: () => {
			builds++;
			if (options.buildWritesApk === false) return options.buildCode ?? 0;
			mkdirSync(join(root, "android/dist"), { recursive: true });
			writeFileSync(join(root, "android/dist/zigmini.apk"), APK_BYTES);
			return options.buildCode ?? 0;
		},
		scan: (target) => {
			scans.push(target);
			const counts = real.scan(target);
			return target.pack.endsWith(".tgz") && options.tarballSecrets ? { total: options.tarballSecrets, failing: options.tarballSecrets } : counts;
		},
		registry: null,
		privateList: options.privateList === undefined ? real.privateList ?? "/dev/null" : options.privateList,
		now: () => new Date("2026-10-15T00:00:00.000Z"),
		out: (text) => out.push(text),
		err: (text) => err.push(text),
	});
	return { code, out, err, builds, scans };
}

function withRepo(options: RepoOptions, body: (root: string) => void): void {
	const root = makeRepo(options);
	try {
		body(root);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

function tarballs(root: string): string[] {
	return existsSync(join(root, "dist/release")) ? readdirSync(join(root, "dist/release")) : [];
}

function stoppedBeforeBuild(flow: Flow, root: string, problem: string): void {
	strictEqual(flow.code, 1, flow.out.join("\n"));
	ok(flow.err.some((line) => line.startsWith(`release-pack: ${problem}`)), flow.err.join("\n"));
	strictEqual(flow.builds, 0);
	deepStrictEqual(tarballs(root), []);
	ok(!existsSync(join(root, "assets/android")));
}

function failureLines(flow: Flow): string[] {
	return flow.err.filter((line) => !line.startsWith("release-pack: legacy_private_list:"));
}

const PACK = { filename: "zigmini-1.tgz", size: 10, files: [...REQUIRED, "assets/android/zigmini.apk"].map((path) => ({ path, size: 1 })) };
const MANIFEST = { versionCode: 21, versionName: VERSION, sha256: "a".repeat(64) };

export const GUARDS: readonly Guard<ReleasePack>[] = [
	// Bug 299: the registry comes from ZIGMINI_REGISTRY_URL and is null when it is unset or empty.
	{ name: "the default registry follows ZIGMINI_REGISTRY_URL", run: (mod: ReleasePack) => {
		const home = mkdtempSync(join(tmpdir(), "zgw-pack-registry-"));
		try {
			const env = { HOME: home, ZIGMINI_HOME: home, ZGW_HOME: home };
			strictEqual(mod.defaultDeps(home, { ...env, ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9/" }).registry, "http://127.0.0.1:9/");
			strictEqual(mod.defaultDeps(home, { ...env, ZIGMINI_REGISTRY_URL: "" }).registry, null);
			strictEqual(mod.defaultDeps(home, env).registry, null);
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	} },
	...(["baseline", "legacy", "both", "missing"] as const).map((source) => ({
		name: `release preflight uses ${source} source without real npm calls`,
		run: (mod: ReleasePack) => withRepo({}, (root) => {
			// Given: an isolated home with only the selected synthetic sources.
			const home = join(root, "release-home");
			const gateway = join(home, "gateway");
			const baseline = join(gateway, "secrets/security-baseline.json");
			const legacy = join(home, ".zigmini-release/private-strings");
			if (source === "baseline" || source === "both") {
				strictEqual(writeBaselineAtomic(baseline, {
					schemaVersion: 1, baselineId: "release-guard", revision: 1, terms: ["zorblax-baseline"],
					home: "/home/" + "zorblax", user: "zorblax", allow: [],
					exportedAt: "2026-10-31T00:00:00Z", gatewayVersion: VERSION,
				}).ok, true);
			}
			if (source === "legacy" || source === "both") {
				mkdirSync(join(legacy, ".."), { recursive: true });
				writeFileSync(legacy, "zorblax-legacy\n");
			}
			const deps = mod.defaultDeps(root, { HOME: home, ZIGMINI_HOME: gateway });
			strictEqual(deps.privateList, source === "missing" ? null : source === "legacy" ? legacy : baseline);
			const errors: string[] = [];
			let scanned = false;
			let built = false;
			// When: execute only the preflight, with every external command injected.
			const code = mod.releasePack({
				...deps,
				exec: (cmd) => {
					if (cmd[0] === "npm" && cmd[1] === "whoami") return NOT_LOGGED_IN;
					if (cmd[0] === "npm" && cmd[1] === "view") return NAME_FREE;
					if (cmd[0] === "git" && cmd[1] === "status") return { code: 0, stdout: "", stderr: "" };
					if (cmd[0] === "git" && cmd[1] === "tag") return { code: 0, stdout: `v${VERSION}\n`, stderr: "" };
					deepStrictEqual(cmd, ["npm", "pack", "--dry-run", "--json", "--ignore-scripts"]);
					return { code: 0, stdout: '[{"files":[]}]', stderr: "" };
				},
				scan: (target) => { scanned = true; return deps.scan(target); },
				buildApk: () => { built = true; return 1; },
				out: () => {},
				err: (text) => errors.push(text),
			});
			// Then: valid sources reach the build boundary; absence stops at preflight.
			strictEqual(code, 1);
			strictEqual(scanned, source !== "missing");
			strictEqual(built, source !== "missing");
			const warnings = errors.filter((line) => line.startsWith("release-pack: legacy_private_list:"));
			strictEqual(warnings.length, source === "legacy" ? 1 : 0);
			ok(warnings.every((line) => !line.includes("\n")));
			ok(errors.some((line) => line.startsWith(`release-pack: ${source === "missing" ? "private_list_missing:" : "apk_build_failed:"}`)));
			if (source === "missing") {
				ok(errors.some((line) => line.includes("~/.zigmini/secrets/security-baseline.json") && line.includes("~/.zigmini-release/private-strings")));
			}
		}),
	})),
	{
		name: "a clean tree tagged v<version> passes; a dirty tree and a missing or different tag are reported",
		run: (mod) => {
			deepStrictEqual(mod.treeProblems(" \n", ["v0.9.0", "v1.0.0", ""], "1.0.0"), []);
			const dirty = mod.treeProblems("?? x.ts\n", ["v1.0.0"], "1.0.0");
			strictEqual(dirty.length, 1);
			ok(dirty[0]!.startsWith("dirty_tree"), String(dirty[0]));
			deepStrictEqual(mod.treeProblems("", ["v1.0.1", "1.0.0"], "1.0.0"), ["tag_mismatch: HEAD에 v1.0.0 태그가 없습니다"]);
			strictEqual(mod.treeProblems(" M a\n", [], "2.0.0").length, 2);
		},
	},
	{
		name: "npm whoami gives the user only on success with a name",
		run: (mod) => {
			strictEqual(mod.npmUser({ code: 0, stdout: "alice\n", stderr: "" }), "alice");
			strictEqual(mod.npmUser({ code: 1, stdout: "alice\n", stderr: "" }), null);
			strictEqual(mod.npmUser({ code: 0, stdout: " \n", stderr: "" }), null);
		},
	},
	{
		name: "npm view decides free, ours, taken, owner unknown and error",
		run: (mod) => {
			deepStrictEqual(mod.nameStatus(NAME_FREE, null), { kind: "free" });
			deepStrictEqual(mod.nameStatus({ code: 1, stdout: "", stderr: "npm error code E404\n" }, "alice"), { kind: "free" });
			deepStrictEqual(mod.nameStatus({ code: 1, stdout: "", stderr: "npm error code ETIMEDOUT\nmore\n" }, "alice"), { kind: "error", detail: "npm error code ETIMEDOUT" });
			deepStrictEqual(mod.nameStatus({ code: 1, stdout: "E4040", stderr: "x" }, null), { kind: "error", detail: "x" });
			const view = (maintainers: unknown) => ({ code: 0, stdout: JSON.stringify({ name: "zigmini", maintainers }), stderr: "" });
			deepStrictEqual(mod.nameStatus(view(["bob <b@example.com>", "alice <a@example.com>"]), "alice"), { kind: "ours" });
			deepStrictEqual(mod.nameStatus(view([{ name: "alice", email: "a@example.com" }]), "alice"), { kind: "ours" });
			deepStrictEqual(mod.nameStatus(view("alice <a@example.com>"), "alice"), { kind: "ours" });
			deepStrictEqual(mod.nameStatus(view(["bob <b@example.com>"]), "alice"), { kind: "taken" });
			deepStrictEqual(mod.nameStatus(view(["alice <a@example.com>"]), null), { kind: "owner_unknown" });
			deepStrictEqual(mod.nameStatus({ code: 0, stdout: "not json", stderr: "" }, "alice"), { kind: "error", detail: "npm_view_output_unrecognized" });
		},
	},
	{
		name: "the Gradle versionCode and versionName are read and a missing one gives null",
		run: (mod) => {
			const text = 'android {\n  versionNameSuffix = "-x"\n        versionCode = 16\n        versionName = "0.7.0-beta.14"\n}\n';
			deepStrictEqual(mod.gradleVersion(text), { versionCode: 16, versionName: "0.7.0-beta.14" });
			strictEqual(mod.gradleVersion('versionName = "1"\n'), null);
			strictEqual(mod.gradleVersion("versionCode = 3\n"), null);
		},
	},
	{
		name: "the shipped permission notice must equal the reference in version, text and sha256",
		run: (mod) => {
			const shipped = (ROOT_PKG.zigmini as { permissionNotice: Record<string, unknown> }).permissionNotice;
			deepStrictEqual(mod.noticeProblems(ROOT_PKG, NOTICE), []);
			const one = (change: Record<string, unknown>) => mod.noticeProblems({ zigmini: { permissionNotice: { ...shipped, ...change } } }, NOTICE);
			deepStrictEqual(one({ version: NOTICE.version + 1 }).map((p) => p.split(":")[0]), ["permission_notice_version"]);
			deepStrictEqual(one({ text: `${NOTICE.text}.` }).map((p) => p.split(":")[0]), ["permission_notice_text"]);
			deepStrictEqual(one({ sha256: "0".repeat(64) }).map((p) => p.split(":")[0]), ["permission_notice_sha256"]);
			deepStrictEqual(mod.noticeProblems({}, NOTICE).map((p) => p.split(":")[0]), ["permission_notice_missing"]);
			deepStrictEqual(mod.noticeProblems({ zigmini: { permissionNotice: null } }, NOTICE).map((p) => p.split(":")[0]), ["permission_notice_missing"]);
		},
	},
	{
		name: "npm pack --json output is parsed and anything else is refused",
		run: (mod) => {
			deepStrictEqual(mod.parsePackResult(JSON.stringify([{ filename: "z.tgz", size: 5, files: [{ path: "a", size: 2, mode: 420 }] }])),
				{ filename: "z.tgz", size: 5, files: [{ path: "a", size: 2 }] });
			for (const bad of [[], {}, [{ size: 1, files: [] }], [{ filename: "z", files: [] }], [{ filename: "z", size: 1 }], [{ filename: "z", size: 1, files: [{ path: "a" }] }], [{ filename: "z", size: 1, files: [{ size: 1 }] }]]) {
				throws(() => mod.parsePackResult(JSON.stringify(bad)), /npm_pack_output_unrecognized/, JSON.stringify(bad));
			}
			strictEqual(mod.publishCommand(), "bun scripts/release-publish.ts --publish --otp <코드>");
		},
	},
	{
		name: "the tarball checks report size over the limit, forbidden files and a missing or different APK",
		run: (mod) => {
			deepStrictEqual(mod.packProblems(PACK, MANIFEST.sha256, MANIFEST, 10), []);
			deepStrictEqual(mod.packProblems({ ...PACK, size: 11 }, MANIFEST.sha256, MANIFEST, 10), ["too_large: 11 > 10"]);
			deepStrictEqual(mod.packProblems({ ...PACK, size: 60 * 1024 * 1024 + 1 }, MANIFEST.sha256, MANIFEST, 70 * 1024 * 1024), []);
			deepStrictEqual(mod.packProblems({ ...PACK, size: 60 * 1024 * 1024 + 1 }, MANIFEST.sha256, MANIFEST), [`too_large: ${60 * 1024 * 1024 + 1} > ${60 * 1024 * 1024}`]);
			deepStrictEqual(mod.packProblems(PACK, null, MANIFEST, 10), ["apk_missing_in_tarball: assets/android/zigmini.apk"]);
			deepStrictEqual(mod.packProblems(PACK, "b".repeat(64), MANIFEST, 10).map((p) => p.split(":")[0]), ["apk_sha256_mismatch"]);
			deepStrictEqual(mod.packProblems({ ...PACK, files: [...PACK.files, { path: "test/a.test.ts", size: 1 }] }, MANIFEST.sha256, MANIFEST, 10), ["forbidden: test/a.test.ts"]);
		},
	},
	{
		name: "a clean tagged repository gives a tarball whose APK matches zigmini.apk.json, an evidence file and the publish command",
		run: (mod) => withRepo({}, (root) => {
			const flow = runFlow(mod, root);
			strictEqual(flow.code, 0, flow.err.join("\n"));
			strictEqual(flow.builds, 1);
			deepStrictEqual(flow.scans.map((scan) => [scan.pack.endsWith(".tgz"), scan.apkSources]), [[false, true], [true, false]]);
			deepStrictEqual(tarballs(root), [`zigmini-${VERSION}.tgz`]);
			const manifest = JSON.parse(readFileSync(join(root, "assets/android/zigmini.apk.json"), "utf8"));
			const apkSha = new Bun.CryptoHasher("sha256").update(APK_BYTES).digest("hex");
			deepStrictEqual(manifest, { versionCode: 21, versionName: VERSION, sha256: apkSha });
			strictEqual(mod.tarballFileSha(mod.defaultExec, join(root, "dist/release", `zigmini-${VERSION}.tgz`), "assets/android/zigmini.apk"), apkSha);
			strictEqual(mod.tarballFileSha(mod.defaultExec, join(root, "dist/release", `zigmini-${VERSION}.tgz`), "assets/android/none.apk"), null);
			const report = JSON.parse(readFileSync(join(root, `.omo/evidence/release/${VERSION}/pack.json`), "utf8"));
			strictEqual(report.ok, true);
			deepStrictEqual(report.problems, []);
			strictEqual(report.tag, `v${VERSION}`);
			strictEqual(report.commit, git(root, "rev-parse", "HEAD").trim());
			// Bug 111: the tarball carries the tagged commit, and only that, for /version.
			const packed = Bun.spawnSync(["tar", "-xOzf", join(root, "dist/release", `zigmini-${VERSION}.tgz`), "package/assets/build.json"]).stdout.toString();
			deepStrictEqual(JSON.parse(packed), { commit: report.commit });
			deepStrictEqual(report.npm, { loggedIn: false, name: "free" });
			strictEqual(report.apk.sha256, apkSha);
			strictEqual(report.tarball.file, `dist/release/zigmini-${VERSION}.tgz`);
			strictEqual(report.tarball.sha256, new Bun.CryptoHasher("sha256").update(readFileSync(join(root, report.tarball.file))).digest("hex"));
			ok(report.files.some((file: { path: string }) => file.path === "assets/android/zigmini.apk"));
			deepStrictEqual(report.secretScan.tarball, { total: 0, failing: 0 });
			strictEqual(flow.out[0], "발행 전에 `npm login`이 필요합니다");
			ok(flow.out.some((line) => line.endsWith("bun scripts/release-publish.ts --publish --otp <코드>")), flow.out.join("\n"));
			ok(!flow.out.some((line) => line.includes("npm publish")), flow.out.join("\n"));
			deepStrictEqual(failureLines(flow), []);
		}),
	},
	{
		name: "an APK and tarball left by an earlier run are replaced, not packed stale",
		run: (mod) => withRepo({}, (root) => {
			mkdirSync(join(root, "assets/android"), { recursive: true });
			writeFileSync(join(root, "assets/android/zigmini.apk"), "stale");
			writeFileSync(join(root, "assets/android/zigmini.apk.json"), "{}");
			mkdirSync(join(root, "dist/release"), { recursive: true });
			writeFileSync(join(root, `dist/release/zigmini-${VERSION}.tgz`), "stale");
			const flow = runFlow(mod, root);
			strictEqual(flow.code, 0, flow.err.join("\n"));
			const apkSha = new Bun.CryptoHasher("sha256").update(APK_BYTES).digest("hex");
			strictEqual(mod.tarballFileSha(mod.defaultExec, join(root, "dist/release", `zigmini-${VERSION}.tgz`), "assets/android/zigmini.apk"), apkSha);
			strictEqual(JSON.parse(readFileSync(join(root, "assets/android/zigmini.apk.json"), "utf8")).sha256, apkSha);
		}),
	},
	{
		name: "a logged-in maintainer gets no login hint and an unknown owner only a warning",
		run: (mod) => {
			const view = { code: 0, stdout: JSON.stringify({ name: "zigmini", maintainers: ["alice <a@example.com>"] }), stderr: "" };
			withRepo({}, (root) => {
				const flow = runFlow(mod, root, { whoami: { code: 0, stdout: "alice\n", stderr: "" }, view });
				strictEqual(flow.code, 0, flow.err.join("\n"));
				ok(!flow.out.includes("발행 전에 `npm login`이 필요합니다"));
				deepStrictEqual(JSON.parse(readFileSync(join(root, `.omo/evidence/release/${VERSION}/pack.json`), "utf8")).npm, { loggedIn: true, name: "ours" });
			});
			withRepo({}, (root) => {
				const flow = runFlow(mod, root, { view });
				strictEqual(flow.code, 0, flow.err.join("\n"));
				ok(flow.out.some((line) => line.includes("maintainers")), flow.out.join("\n"));
			});
		},
	},
	{
		name: "a dirty tree, a wrong tag, a wrong Android versionName or a changed notice stops before the APK build",
		run: (mod) => {
			withRepo({ untracked: { "src/new.ts": "export {};\n" } }, (root) => stoppedBeforeBuild(runFlow(mod, root), root, "dirty_tree"));
			withRepo({ tag: "v9.9.9" }, (root) => stoppedBeforeBuild(runFlow(mod, root), root, "tag_mismatch"));
			withRepo({ tag: null }, (root) => stoppedBeforeBuild(runFlow(mod, root), root, "tag_mismatch"));
			withRepo({ gradleName: "1.2.3-beta.3" }, (root) => stoppedBeforeBuild(runFlow(mod, root), root, "version_name_mismatch"));
			withRepo({ files: { "android/app/build.gradle.kts": "android {}\n" } }, (root) => stoppedBeforeBuild(runFlow(mod, root), root, "gradle_version_unreadable"));
			withRepo({ notice: { version: 1, sha256: "0".repeat(64), text: NOTICE.text } }, (root) => stoppedBeforeBuild(runFlow(mod, root), root, "permission_notice_sha256"));
			withRepo({}, (root) => stoppedBeforeBuild(runFlow(mod, root, { privateList: null }), root, "private_list_missing"));
		},
	},
	{
		// Work 0d5f1d7d: from OMO 5.1.188 on the package carries only the pin of the engine; the engine itself comes from an address in it.
		name: "an engine pin without a download address stops before the APK build; one with an address or with patches does not",
		run: (mod) => {
			const engine = (manifest: object) => ({ files: { "src/engine/compat.json": JSON.stringify({ omo: "9.9.9" }), "host/omo-check/patches/omo-9.9.9-gateway-port.manifest.json": JSON.stringify(manifest) } });
			const built = (urls: readonly string[]) => engine({ revision: 1, artifact: { sha256: "a".repeat(64), size: 1, urls } });
			const patched = engine({ revision: 1, patchRoot: "node_modules", patches: ["one.patch"], files: [{ path: "node_modules/a.js", originalSha256: "a".repeat(64), patchedSha256: "b".repeat(64) }] });
			withRepo(built([]), (root) => stoppedBeforeBuild(runFlow(mod, root, { engine: true }), root, "engine_address_missing"));
			for (const repo of [built(["https://engine.example/engine.tar.gz"]), patched]) withRepo(repo, (root) => deepStrictEqual(mod.engineAddressProblems(root), []));
			withRepo(built(["https://engine.example/engine.tar.gz"]), (root) => {
				const flow = runFlow(mod, root, { engine: true, addresses: { code: 1, stdout: "", stderr: "engine-pack: first (address 1)\nengine-pack: second (address 2)\n" } });
				stoppedBeforeBuild(flow, root, "engine_address_failed: first (address 1)");
				stoppedBeforeBuild(flow, root, "engine_address_failed: second (address 2)");
			});
		},
	},
	{
		name: "a secret in a packed file, a taken name or a registry error stops before the APK build",
		run: (mod) => {
			withRepo({ files: { "src/leak.ts": SECRET_LINE } }, (root) => {
				const flow = runFlow(mod, root);
				stoppedBeforeBuild(flow, root, "secret_scan_failed");
				ok(!flow.err.join("\n").includes("a1B2c3D4e5a1"), "the secret value must not be printed");
			});
			withRepo({ files: { "android/app/src/main/Leak.kt": SECRET_LINE } }, (root) => stoppedBeforeBuild(runFlow(mod, root), root, "secret_scan_failed"));
			withRepo({}, (root) => {
				const flow = runFlow(mod, root, { whoami: { code: 0, stdout: "alice\n", stderr: "" },
					view: { code: 0, stdout: JSON.stringify({ maintainers: ["bob <b@example.com>"] }), stderr: "" } });
				stoppedBeforeBuild(flow, root, "name_taken");
				ok(failureLines(flow)[0]!.includes("@alice/zigmini"), flow.err.join("\n"));
			});
			withRepo({}, (root) => stoppedBeforeBuild(runFlow(mod, root, { view: { code: 1, stdout: "", stderr: "npm error code ECONNREFUSED\n" } }), root, "npm_view_failed: npm error code ECONNREFUSED"));
		},
	},
	{
		name: "a failed git, npm pack --dry-run or npm pack stops with the first error line and leaves no tarball",
		run: (mod) => {
			withRepo({}, (root) => {
				rmSync(join(root, ".git"), { recursive: true, force: true });
				stoppedBeforeBuild(runFlow(mod, root), root, "git_failed: fatal:");
			});
			withRepo({}, (root) => {
				writeFileSync(join(root, ".git/index"), "corrupt");
				const flow = runFlow(mod, root);
				stoppedBeforeBuild(flow, root, "git_failed:");
				ok(failureLines(flow)[0]!.includes("index"), flow.err.join("\n"));
			});
			withRepo({}, (root) => {
				rmSync(join(root, ".git"), { recursive: true, force: true });
				git(root, "init", "-q");
				const flow = runFlow(mod, root);
				stoppedBeforeBuild(flow, root, "git_failed:");
				deepStrictEqual(failureLines(flow).length, 1);
				ok(!failureLines(flow)[0]!.includes("dirty_tree") && failureLines(flow)[0]!.includes("HEAD"), flow.err.join("\n"));
			});
			withRepo({}, (root) => stoppedBeforeBuild(runFlow(mod, root, { packFails: "dry-run" }), root, "npm_pack_failed: npm error code EJSONPARSE"));
			withRepo({}, (root) => {
				const flow = runFlow(mod, root, { packFails: "pack" });
				strictEqual(flow.code, 1);
				strictEqual(flow.builds, 1);
				deepStrictEqual(failureLines(flow), ["release-pack: npm_pack_failed: npm error code EJSONPARSE"]);
				deepStrictEqual(tarballs(root), []);
				ok(!existsSync(join(root, `.omo/evidence/release/${VERSION}/pack.json`)));
			});
		},
	},
	{
		name: "a failed APK build or a secret found in the tarball stops and leaves no tarball",
		run: (mod) => {
			withRepo({}, (root) => {
				const flow = runFlow(mod, root, { buildCode: 1 });
				strictEqual(flow.code, 1);
				ok(failureLines(flow)[0]!.startsWith("release-pack: apk_build_failed"), flow.err.join("\n"));
				deepStrictEqual(tarballs(root), []);
			});
			withRepo({}, (root) => {
				const flow = runFlow(mod, root, { buildWritesApk: false });
				strictEqual(flow.code, 1);
				deepStrictEqual(failureLines(flow), ["release-pack: apk_missing: android/dist/zigmini.apk"]);
				deepStrictEqual(tarballs(root), []);
			});
			withRepo({ gradleCode: 0 }, (root) => {
				const flow = runFlow(mod, root);
				strictEqual(flow.code, 1);
				deepStrictEqual(failureLines(flow), [`release-pack: apk_manifest_invalid: versionCode 0, versionName ${VERSION}`]);
				deepStrictEqual(tarballs(root), []);
				ok(!existsSync(join(root, "assets/android/zigmini.apk.json")));
			});
			withRepo({}, (root) => {
				const flow = runFlow(mod, root, { tarballSecrets: 1 });
				strictEqual(flow.code, 1);
				deepStrictEqual(tarballs(root), []);
				ok(flow.err.includes("release-pack: secret_scan_failed: tarball에서 1건이 나왔습니다"), flow.err.join("\n"));
				const report = JSON.parse(readFileSync(join(root, `.omo/evidence/release/${VERSION}/pack.json`), "utf8"));
				strictEqual(report.ok, false);
				deepStrictEqual(report.problems, ["secret_scan_failed: tarball에서 1건이 나왔습니다"]);
				ok(!flow.out.some((line) => line.includes("npm publish")));
			});
		},
	},
];
