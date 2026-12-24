#!/usr/bin/env bun
// Release package builder (npm distribution plan, Todo 28). It builds and checks the npm tarball; it never publishes and never logs in.
// Steps: (0) npm login and package name check, (1) clean tree with HEAD tagged v<version>, permission notice, the engine's download address
// and Android versionName,
// (3) secret scan of the files to pack and the APK sources, (2) release APK into assets/android, (4) npm pack, tarball checks
// (secret scan, file list, 60 MB limit, APK sha256) and .omo/evidence/release/<version>/pack.json, (5) the publish command to run by hand.
// Bug 222: the printed command is scripts/release-publish.ts, never `npm publish <file>.tgz` (that records the local tarball path).
// Exit codes: 0 tarball ready, 1 a check failed (the tarball is removed), 2 usage error.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { parseApkManifest, type ApkManifest } from "../src/app-download.ts";
import { loadNotice, noticeSha256, type PermissionNotice } from "../src/consent/consent.ts";
import { manifestOf } from "../src/engine/install.ts";
import { ENGINE_PATCH_DIR, findEnginePackViolations, findPackViolations, MAX_PACKED_BYTES, probeDocumentTarball, readEnginePackageFiles } from "./package-shape.ts";
import { tildeHome } from "../src/security/terms.ts";
import { resolveBaselineSource } from "../src/security/baseline.ts";
import type { Env } from "../src/runtime/paths.ts";
import { parseArgs as parseScanArgs, runScan } from "./secret-scan.ts";

export const PACKAGE_NAME = "zigmini";
export const APK_ASSET_DIR = "assets/android";
export const APK_ASSET = "assets/android/zigmini.apk";
export const APK_ASSET_MANIFEST = "assets/android/zigmini.apk.json";
export const BUILT_APK = "android/dist/zigmini.apk";
export const GRADLE_FILE = "android/app/build.gradle.kts";
export const NOTICE_REFERENCE = "assets/permission-notice.json";
/** The tagged commit for `/version` (bug 111): `{ "commit": "<sha>" }` and nothing else. Git ignores it. */
export const BUILD_INFO = "assets/build.json";
export const PACK_DIR = "dist/release";
export const EVIDENCE_DIR = ".omo/evidence/release";
export const LOGIN_HINT = "발행 전에 `npm login`이 필요합니다";

export interface Run { readonly code: number; readonly stdout: string; readonly stderr: string }
export type Exec = (cmd: readonly string[], cwd: string) => Run;
export interface ScanCounts { readonly total: number; readonly failing: number }
export interface PackFile { readonly path: string; readonly size: number }
export interface PackResult { readonly filename: string; readonly size: number; readonly files: readonly PackFile[] }
export type NameStatus =
	| { readonly kind: "free" }
	| { readonly kind: "ours" }
	| { readonly kind: "owner_unknown" }
	| { readonly kind: "taken" }
	| { readonly kind: "error"; readonly detail: string };

export interface Deps {
	readonly root: string;
	readonly exec: Exec;
	/** Runs `./android/build.sh release`; the APK lands in android/dist/zigmini.apk. */
	readonly buildApk: () => number;
	readonly scan: (target: { readonly pack: string; readonly apkSources: boolean }) => ScanCounts;
	/** Extracts the tarball and launches both document helpers. releaseDeps, the only real entry, always sets it. */
	readonly documentGate?: (tarball: string) => readonly string[];
	/** Engine manifest, patches and agent runtime files the tarball must carry; unset in fixture repositories that have no engine. */
	readonly engineFiles?: (root: string) => readonly string[];
	readonly registry: string | null;
	/** Selected gateway baseline or legacy list path; release-pack stops when it is null. */
	readonly privateList: string | null;
	readonly legacyList?: boolean;
	readonly now: () => Date;
	readonly out: (text: string) => void;
	readonly err: (text: string) => void;
}

function firstLine(text: string): string {
	return text.trim().split("\n")[0] ?? "";
}

export function treeProblems(porcelain: string, tagsAtHead: readonly string[], version: string): string[] {
	const problems: string[] = [];
	if (porcelain.trim() !== "") problems.push("dirty_tree: 커밋하지 않은 변경이나 추적하지 않는 파일이 있습니다");
	if (!tagsAtHead.includes(`v${version}`)) problems.push(`tag_mismatch: HEAD에 v${version} 태그가 없습니다`);
	return problems;
}

export function npmUser(run: Run): string | null {
	if (run.code !== 0) return null;
	const user = run.stdout.trim();
	return user === "" ? null : user;
}

/** Reads `npm view zigmini name maintainers --json`. Only maintainer names are kept; their e-mail addresses are dropped. */
export function nameStatus(view: Run, user: string | null): NameStatus {
	if (view.code !== 0) return /\bE404\b/.test(`${view.stdout}\n${view.stderr}`) ? { kind: "free" } : { kind: "error", detail: firstLine(view.stderr) };
	let maintainers: unknown;
	try {
		maintainers = (JSON.parse(view.stdout) as { maintainers?: unknown }).maintainers;
	} catch {
		return { kind: "error", detail: "npm_view_output_unrecognized" };
	}
	const list = Array.isArray(maintainers) ? maintainers : [maintainers];
	const names = list.map((entry) => typeof entry === "string" ? entry.split(" ")[0] : (entry as { name?: unknown } | null)?.name);
	if (user === null) return { kind: "owner_unknown" };
	return names.includes(user) ? { kind: "ours" } : { kind: "taken" };
}

export function gradleVersion(text: string): { readonly versionCode: number; readonly versionName: string } | null {
	const code = /^\s*versionCode\s*=\s*(\d+)\s*$/m.exec(text);
	const name = /^\s*versionName\s*=\s*"([^"]+)"\s*$/m.exec(text);
	if (code === null || name === null) return null;
	return { versionCode: Number(code[1]), versionName: name[1]! };
}

/** package.json `zigmini.permissionNotice` must be the reference notice (Todo 38): same version, same text, sha256 of that text. */
export function noticeProblems(pkg: Record<string, unknown>, notice: PermissionNotice): string[] {
	const shipped = (pkg.zigmini as { permissionNotice?: Record<string, unknown> } | undefined)?.permissionNotice;
	if (typeof shipped !== "object" || shipped === null) return ["permission_notice_missing: package.json에 zigmini.permissionNotice가 없습니다"];
	const problems: string[] = [];
	if (shipped.version !== notice.version) problems.push(`permission_notice_version: package.json ${String(shipped.version)} != ${NOTICE_REFERENCE} ${notice.version}`);
	if (shipped.text !== notice.text) problems.push(`permission_notice_text: package.json의 안내문이 ${NOTICE_REFERENCE}와 다릅니다`);
	if (shipped.sha256 !== noticeSha256(notice.text)) problems.push("permission_notice_sha256: package.json의 sha256이 안내문과 맞지 않습니다");
	return problems;
}

export function parsePackResult(json: string): PackResult {
	const parsed: unknown = JSON.parse(json);
	const entry = Array.isArray(parsed) ? parsed[0] as Record<string, unknown> | undefined : undefined;
	if (!entry || typeof entry.filename !== "string" || typeof entry.size !== "number" || !Array.isArray(entry.files)) throw new Error("npm_pack_output_unrecognized");
	const files = (entry.files as Record<string, unknown>[]).map((file) => {
		if (typeof file.path !== "string" || typeof file.size !== "number") throw new Error("npm_pack_output_unrecognized");
		return { path: file.path, size: file.size };
	});
	return { filename: entry.filename, size: entry.size, files };
}

/** Problems of the built tarball: the package shape rules (Todo 4, including the 60 MB limit) and the APK it carries. */
export function packProblems(pack: PackResult, apkShaInTarball: string | null, manifest: ApkManifest, maxBytes: number = MAX_PACKED_BYTES, documentProblems: readonly string[] = [], engineFiles: readonly string[] = []): string[] {
	const info = { files: pack.files.map((file) => file.path), size: pack.size };
	const problems = findPackViolations(info)
		.filter((problem) => !problem.startsWith("too_large"));
	problems.push(...findEnginePackViolations(info, engineFiles).map((problem) => `engine_files_missing_in_tarball: ${problem}`));
	if (pack.size > maxBytes) problems.push(`too_large: ${pack.size} > ${maxBytes}`);
	if (apkShaInTarball === null) problems.push(`apk_missing_in_tarball: ${APK_ASSET}`);
	else if (apkShaInTarball !== manifest.sha256) problems.push("apk_sha256_mismatch: tarball의 APK가 zigmini.apk.json과 다릅니다");
	problems.push(...documentProblems);
	return problems;
}

/** The engine zigmini builds is not in the package. Without an address in its pin, every new install and every update would end without an engine. */
export function engineAddressProblems(root: string): string[] {
	const { omo } = JSON.parse(readFileSync(join(root, "src/engine/compat.json"), "utf8")) as { omo: string };
	if (manifestOf(omo, join(root, ENGINE_PATCH_DIR))?.artifact?.urls.length !== 0) return [];
	return [`engine_address_missing: 엔진을 내려받을 주소가 없습니다(${ENGINE_PATCH_DIR}/omo-${omo}-gateway-port.manifest.json의 artifact.urls)`];
}

export function publishCommand(): string {
	return "bun scripts/release-publish.ts --publish --otp <코드>";
}

export function sha256(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

export function tarballFileSha(exec: Exec, tarball: string, path: string): string | null {
	const dir = mkdtempSync(join(tmpdir(), "zgw-release-pack-"));
	try {
		const run = exec(["tar", "-xzf", tarball, "-C", dir, `package/${path}`], dir);
		if (run.code !== 0) return null;
		return sha256(readFileSync(join(dir, "package", path)));
	} finally {
		rmSync(dir, { recursive: true });
	}
}

function registryArgs(registry: string | null): string[] {
	return registry === null ? [] : ["--registry", registry];
}

/** The whole release-pack run. Every stop prints its reasons on stderr and returns 1; nothing is published. */
export function releasePack(deps: Deps): number {
	const { root, exec, out, err } = deps;
	const fail = (problems: readonly string[]): number => {
		for (const problem of problems) err(`release-pack: ${problem}`);
		return 1;
	};
	const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as Record<string, unknown>;
	const version = String(pkg.version);
	if (deps.legacyList) err("release-pack: legacy_private_list: using the legacy private list; import it into the gateway baseline");

	const user = npmUser(exec(["npm", "whoami", ...registryArgs(deps.registry)], root));
	if (user === null) out(LOGIN_HINT);
	const name = nameStatus(exec(["npm", "view", PACKAGE_NAME, "name", "maintainers", "--json", ...registryArgs(deps.registry)], root), user);
	if (name.kind === "error") return fail([`npm_view_failed: ${name.detail}`]);
	if (name.kind === "taken") {
		return fail([`name_taken: npm 이름 ${PACKAGE_NAME}의 maintainers에 ${user}가 없습니다. @${user}/${PACKAGE_NAME}로 바꿀지 사용자에게 묻습니다`]);
	}
	if (name.kind === "owner_unknown") out(`npm 이름 ${PACKAGE_NAME}가 이미 있습니다. 발행 전에 npm login 뒤 maintainers에 내 계정이 있는지 확인하세요`);

	const status = exec(["git", "status", "--porcelain", "--untracked-files=all"], root);
	if (status.code !== 0) return fail([`git_failed: ${firstLine(status.stderr)}`]);
	const tags = exec(["git", "tag", "--points-at", "HEAD"], root);
	if (tags.code !== 0) return fail([`git_failed: ${firstLine(tags.stderr)}`]);
	const problems = treeProblems(status.stdout, tags.stdout.split("\n").map((tag) => tag.trim()), version);
	problems.push(...noticeProblems(pkg, loadNotice(join(root, NOTICE_REFERENCE))));
	if (deps.engineFiles) {
		problems.push(...engineAddressProblems(root));
		// Both addresses must already give the pinned engine: a release that names a missing file leaves every new install without an engine.
		const addresses = exec([process.execPath, "scripts/engine-pack.ts", "--check-addresses"], root);
		if (addresses.code !== 0) problems.push(...addresses.stderr.trim().split("\n").map((line) => `engine_address_failed: ${line.replace(/^engine-pack: /, "")}`));
	}
	const android = gradleVersion(readFileSync(join(root, GRADLE_FILE), "utf8"));
	if (deps.privateList === null) problems.push("private_list_missing: 게이트웨이 기준(~/.zigmini/secrets/security-baseline.json 또는 ZGW_SECURITY_BASELINE_FILE)과 옛 목록(~/.zigmini-release/private-strings 또는 ZIGMINI_PRIVATE_STRINGS)이 없습니다");
	if (android === null) problems.push(`gradle_version_unreadable: ${GRADLE_FILE}`);
	else if (android.versionName !== version) problems.push(`version_name_mismatch: Android versionName ${android.versionName} != package.json ${version}`);
	if (problems.length > 0 || android === null) return fail(problems);

	const scratch = mkdtempSync(join(tmpdir(), "zgw-release-pack-"));
	try {
		const dry = exec(["npm", "pack", "--dry-run", "--json", "--ignore-scripts"], root);
		if (dry.code !== 0) return fail([`npm_pack_failed: ${firstLine(dry.stderr)}`]);
		const list = join(scratch, "pack-list.json");
		writeFileSync(list, dry.stdout);
		const before = deps.scan({ pack: list, apkSources: true });
		if (before.failing > 0) return fail([`secret_scan_failed: 패키지 파일과 APK 소스에서 ${before.failing}건이 나왔습니다(bun scripts/secret-scan.ts --pack <목록> --apk-sources로 위치 확인)`]);

		if (deps.buildApk() !== 0) return fail(["apk_build_failed: ./android/build.sh release가 실패했습니다"]);
		if (!existsSync(join(root, BUILT_APK))) return fail([`apk_missing: ${BUILT_APK}`]);
		mkdirSync(join(root, APK_ASSET_DIR), { recursive: true });
		copyFileSync(join(root, BUILT_APK), join(root, APK_ASSET));
		const apkBytes = readFileSync(join(root, APK_ASSET));
		const manifest = parseApkManifest({ versionCode: android.versionCode, versionName: android.versionName, sha256: sha256(apkBytes) });
		if (manifest === null) return fail([`apk_manifest_invalid: versionCode ${android.versionCode}, versionName ${android.versionName}`]);
		writeFileSync(join(root, APK_ASSET_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);

		const commit = exec(["git", "rev-parse", "HEAD"], root).stdout.trim();
		writeFileSync(join(root, BUILD_INFO), `${JSON.stringify({ commit })}\n`);

		mkdirSync(join(root, PACK_DIR), { recursive: true });
		const packed = exec(["npm", "pack", "--json", "--ignore-scripts", "--pack-destination", join(root, PACK_DIR)], root);
		if (packed.code !== 0) return fail([`npm_pack_failed: ${firstLine(packed.stderr)}`]);
		const pack = parsePackResult(packed.stdout);
		const tarball = join(root, PACK_DIR, pack.filename);
		const after = deps.scan({ pack: tarball, apkSources: false });
		const found = packProblems(pack, tarballFileSha(exec, tarball, APK_ASSET), manifest, MAX_PACKED_BYTES, deps.documentGate?.(tarball) ?? [], deps.engineFiles?.(root) ?? []);
		if (after.failing > 0) found.push(`secret_scan_failed: tarball에서 ${after.failing}건이 나왔습니다`);
		const evidence = join(root, EVIDENCE_DIR, version, "pack.json");
		mkdirSync(join(root, EVIDENCE_DIR, version), { recursive: true });
		const report = {
			package: PACKAGE_NAME, version, tag: `v${version}`, commit, createdAt: deps.now().toISOString(), ok: found.length === 0, problems: found,
			npm: { loggedIn: user !== null, name: name.kind },
			tarball: { file: relative(root, tarball), size: pack.size, maxBytes: MAX_PACKED_BYTES, sha256: sha256(readFileSync(tarball)) },
			apk: { ...manifest, size: apkBytes.length },
			secretScan: { packAndApkSources: before, tarball: after },
			files: pack.files,
		};
		writeFileSync(evidence, tildeHome(`${JSON.stringify(report, null, 2)}\n`));
		if (found.length > 0) {
			rmSync(tarball);
			err(`release-pack: 기록 ${relative(root, evidence)} (tarball을 지웠습니다)`);
			return fail(found);
		}
		out(`release-pack: ${relative(root, tarball)} ${pack.size} bytes sha256 ${report.tarball.sha256}`);
		out(`release-pack: 기록 ${relative(root, evidence)}`);
		out(`발행(사용자가 npm login과 2FA 코드로 직접 실행): ${publishCommand()}`);
		out(`발행 뒤 확인: npm view ${PACKAGE_NAME}@${version} version, GitHub Pre-release v${version}에 ${APK_ASSET} 첨부`);
		return 0;
	} finally {
		rmSync(scratch, { recursive: true });
	}
}

export function defaultExec(cmd: readonly string[], cwd: string): Run {
	const run = Bun.spawnSync([...cmd], { cwd, stdout: "pipe", stderr: "pipe", env: process.env });
	return { code: run.exitCode ?? -1, stdout: run.stdout.toString(), stderr: run.stderr.toString() };
}

export function defaultDeps(root: string, env: Env = process.env): Deps {
	const source = resolveBaselineSource({ env });
	const privateList = source.kind === "baseline" || source.kind === "legacy-list" ? source.path : null;
	return {
		root,
		privateList,
		legacyList: source.kind === "legacy-list",
		exec: defaultExec,
		buildApk: () => Bun.spawnSync(["bash", join(root, "android/build.sh"), "release"], { cwd: root, stdout: "inherit", stderr: "inherit", env: process.env }).exitCode ?? -1,
		scan: ({ pack, apkSources }) => {
			const report = runScan({
				...parseScanArgs(["--pack", pack, ...(apkSources ? ["--apk-sources"] : [])], root),
				baselineSource: source,
				privateList: source.kind === "legacy-list" ? source.path : null,
			});
			return { total: report.counts.total, failing: report.counts.failing };
		},
		registry: env.ZIGMINI_REGISTRY_URL || null,
		now: () => new Date(),
		out: (text) => console.log(text),
		err: (text) => console.error(text),
	};
}

/** defaultDeps plus the real-binary gate; fixture repositories built on defaultDeps carry no helpers. */
export function releaseDeps(root: string, env: Env = process.env): Deps {
	return { ...defaultDeps(root, env), engineFiles: readEnginePackageFiles, documentGate: (tarball) => probeDocumentTarball(tarball).problems.map((problem) => `document_helper: ${problem}`) };
}

export function main(argv: readonly string[]): number {
	if (argv.length > 0) {
		console.error("사용법: bun scripts/release-pack.ts (인자 없음; 저장소 루트에서 v<버전> 태그 커밋으로 실행)");
		return 2;
	}
	return releasePack(releaseDeps(join(import.meta.dir, "..")));
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
