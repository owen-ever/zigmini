#!/usr/bin/env bun
// Release publisher (bug 222). `npm publish <file>.tgz` records the local tarball path in the public registry metadata
// (`_resolved`, `_from`). This script publishes the checked release-pack tarball from its extracted package directory,
// whose upload has no location fields, and checks the exact metadata npm would send before the real publish:
// (1) the tarball matches .omo/evidence/release/<version>/pack.json, (2) a local capture registry receives a dry publish,
// (3) the captured manifest has no location field, home path, Mac user name or private string, and its attachment is
// the checked tarball. With --publish it then runs the install and update check (improvement 393, scripts/fresh-install-check.ts
// --release-gate) on the same tarball, and publishes only when it passes; there is no option to skip it. After the
// publish it checks the registry's own metadata the same way. npm accepting the publish and the registry showing the
// version are two steps (bug 444): when the registry does not show the version within the wait, the run ends with exit
// code 3, and --verify-published repeats only this after-publish check later, without publishing again.
// With --engine it publishes the engine package that scripts/engine-pack.ts wrote, with the same metadata checks. That package has no
// install and update check of its own: the check of the gateway installs the engine from its addresses, so the engine goes first.
// Exit codes: 0 checks passed (and published with --publish), 1 a check failed or npm refused the publish, 2 usage error,
// 3 published (or, with --verify-published, checked) but the registry did not show the version within the wait.
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { loadPrivateSet } from "../src/security/repo-scan.ts";
import { findPrivate, tildeHome, type PrivateSet } from "../src/security/terms.ts";
import { resolveBaselineSource } from "../src/security/baseline.ts";
import type { Env } from "../src/runtime/paths.ts";
import { ENGINE_NAME } from "../src/engine/artifact.ts";
import { enginePin } from "./package-shape.ts";

export const PACKAGE_NAME = "zigmini";
export const PACK_DIR = "dist/release";
export const EVIDENCE_DIR = ".omo/evidence/release";
export const LOCATION_FIELDS: readonly string[] = ["_resolved", "_from", "_where", "_location"];
/** Account fields the registry adds itself; they name the public npm account, not the publishing Mac. */
export const ACCOUNT_FIELDS: readonly string[] = ["_npmUser", "maintainers"];
/**
 * Registry reads after the publish, 15 s apart (about 20 minutes). The registry showed a new version about 10 minutes after
 * the publish of 0.8.0-beta.3 and about 13.5 minutes after the publish of 1.2.1-beta (bug 444).
 */
export const REGISTRY_TRIES = 80;
export const REGISTRY_INTERVAL_MS = 15_000;
/** Bug 444: npm accepted the publish, but the registry did not show the version within the wait. Never publish again. */
export const EXIT_REGISTRY_PENDING = 3;

export interface Run { readonly code: number; readonly stdout: string; readonly stderr: string }
/** Async on purpose: the capture registry answers in this process, so a blocking spawn would never get npm's PUT answered. */
export type Exec = (cmd: readonly string[], cwd: string, env?: Readonly<Record<string, string>>) => Run | Promise<Run>;
/** Kill limit of one command (tar or npm publish). */
export const COMMAND_LIMIT_MS = 10 * 60_000;
export interface Capture { readonly registry: string; readonly documents: readonly Record<string, unknown>[]; stop(): void }
export interface Options { readonly publish: boolean; readonly otp: string | null; readonly verifyPublished: boolean; readonly engine?: boolean }
/** What a run publishes: the gateway, or the engine package it installs. */
interface Subject {
	readonly name: string;
	readonly version: string;
	/** Its folder below EVIDENCE_DIR. */
	readonly evidence: string;
	readonly packCommand: string;
	readonly flag: string;
	readonly installGate: boolean;
}
export interface Problem { readonly rule: string; readonly where: string }
/** Improvement 393: the result of the pre-publish install and update check of one tarball. */
export interface GateResult { readonly ok: boolean; readonly evidence: string; readonly problems: readonly string[] }
/** Bug 444: the after-publish check either ran on the registry's metadata or is still waiting for the registry to show it. */
export type RegistryCheck =
	| { readonly state: "checked"; readonly tries: number; readonly problems: readonly string[] }
	| { readonly state: "pending"; readonly tries: number; readonly waitedMs: number; readonly lastStatus: number | "fetch_error"; readonly problems: readonly string[] };

export interface Deps {
	readonly root: string;
	readonly exec: Exec;
	readonly capture: () => Capture;
	/** Installs the tarball in a clean isolated account and updates the previous good version to it (improvement 393). */
	readonly installGate: (tarball: string) => Promise<GateResult>;
	readonly fetchVersion: (name: string, version: string) => Promise<{ readonly status: number; readonly body: unknown }>;
	readonly sleep: (ms: number) => Promise<void>;
	/** null when both baseline sources are missing; the run then stops before any npm call. */
	readonly privateSet: PrivateSet | null;
	readonly legacyList?: boolean;
	readonly registry: string | null;
	readonly now: () => Date;
	readonly out: (text: string) => void;
	readonly err: (text: string) => void;
}

export function parseArgs(argv: readonly string[]): Options | string {
	let publish = false;
	let otp: string | null = null;
	let verifyPublished = false;
	let engine = false;
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--publish") publish = true;
		else if (arg === "--verify-published") verifyPublished = true;
		else if (arg === "--engine") engine = true;
		else if (arg === "--otp") {
			const value = argv[++i];
			if (value === undefined || !/^\d{6,8}$/.test(value)) return "--otp 에는 6~8자리 숫자 코드가 필요합니다";
			otp = value;
		} else return `알 수 없는 인자: ${arg}`;
	}
	if (otp !== null && !publish) return "--otp 는 --publish 와 함께만 씁니다";
	if (verifyPublished && publish) return "--verify-published 는 발행 뒤 검사만 합니다. --publish 와 함께 쓰지 않습니다";
	return { publish, otp, verifyPublished, ...(engine ? { engine } : {}) };
}

export function sha256(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

export function sha1(bytes: Uint8Array): string {
	return createHash("sha1").update(bytes).digest("hex");
}

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Every string leaf with its JSON path, skipping the account fields at the manifest's top level. */
export function stringLeaves(value: unknown, path = "$", depth = 0): { readonly path: string; readonly text: string }[] {
	if (typeof value === "string") return [{ path, text: value }];
	const leaves: { path: string; text: string }[] = [];
	if (Array.isArray(value)) value.forEach((item, index) => leaves.push(...stringLeaves(item, `${path}[${index}]`, depth + 1)));
	else if (record(value)) {
		for (const [key, item] of Object.entries(value)) {
			if (depth === 0 && ACCOUNT_FIELDS.includes(key)) continue;
			leaves.push({ path: `${path}.${key}`, text: key }, ...stringLeaves(item, `${path}.${key}`, depth + 1));
		}
	}
	return leaves;
}

/** Problems of one version manifest: location fields and private strings (rule and JSON path only, never the value). */
export function manifestProblems(manifest: unknown, version: string, set: PrivateSet): Problem[] {
	if (!record(manifest)) return [{ rule: "manifest_missing", where: "$" }];
	const problems: Problem[] = [];
	if (manifest.version !== version) problems.push({ rule: "version_mismatch", where: "$.version" });
	for (const field of LOCATION_FIELDS) if (field in manifest) problems.push({ rule: "location_field", where: `$.${field}` });
	for (const { path, text } of stringLeaves(manifest)) {
		for (const hit of findPrivate(text, set)) problems.push({ rule: hit.rule, where: path });
	}
	return problems;
}

/** Problems of the document npm sends on publish: the manifest, every other field (attachment bytes excepted), the dist-tag and the uploaded bytes. */
export function publishDocumentProblems(doc: unknown, version: string, tarballSha256: string, set: PrivateSet): Problem[] {
	if (!record(doc)) return [{ rule: "publish_document_missing", where: "$" }];
	const versions = record(doc.versions) ? doc.versions : {};
	const problems = manifestProblems(versions[version], version, set).map((p) => ({ ...p, where: p.where.replace(/^\$/, `$.versions.${version}`) }));
	const { versions: _versions, _attachments: rawAttachments, ...rest } = doc;
	const attachmentFields = record(rawAttachments)
		? Object.fromEntries(Object.entries(rawAttachments).map(([name, item]) => [name, record(item) ? { ...item, data: "" } : item]))
		: rawAttachments;
	for (const { path, text } of stringLeaves({ ...rest, _attachments: attachmentFields })) {
		for (const hit of findPrivate(text, set)) problems.push({ rule: hit.rule, where: path });
	}
	const tags = record(doc["dist-tags"]) ? doc["dist-tags"] : {};
	if (tags.latest !== version) problems.push({ rule: "dist_tag_mismatch", where: "$.dist-tags.latest" });
	const attachments = record(doc._attachments) ? Object.values(doc._attachments) : [];
	const first = attachments[0];
	if (attachments.length !== 1 || !record(first) || typeof first.data !== "string") problems.push({ rule: "attachment_missing", where: "$._attachments" });
	else if (sha256(Buffer.from(first.data, "base64")) !== tarballSha256) problems.push({ rule: "attachment_mismatch", where: "$._attachments" });
	return problems;
}

/** A local registry that answers the publish PUT and keeps its JSON body; nothing leaves this Mac. */
export function startCapture(): Capture {
	const documents: Record<string, unknown>[] = [];
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		async fetch(req) {
			if (req.method !== "PUT") return Response.json({}, { status: 404 });
			documents.push(await req.json() as Record<string, unknown>);
			return Response.json({ ok: true }, { status: 201 });
		},
	});
	return { registry: `http://127.0.0.1:${server.port}/`, documents, stop: () => server.stop(true) };
}

function npmArgs(registry: string | null): string[] {
	return ["npm", "publish", "--ignore-scripts", "--access", "public", "--tag", "latest", ...(registry === null ? [] : ["--registry", registry])];
}

function lines(problems: readonly Problem[]): string[] {
	return problems.map((p) => `${p.rule} ${p.where}`);
}

/**
 * Reads the published version until the registry shows it, then checks its metadata and `dist.shasum` (bug 444: a 404 or
 * a failed read only means "not shown yet"; the result says which one came last and how long it waited by the clock).
 */
export async function checkRegistry(deps: Deps, version: string, bytes: Uint8Array, set: PrivateSet, name: string = PACKAGE_NAME): Promise<RegistryCheck> {
	const started = deps.now().getTime();
	let lastStatus: number | "fetch_error" = "fetch_error";
	for (let tries = 1; tries <= REGISTRY_TRIES; tries++) {
		const response = await deps.fetchVersion(name, version).catch(() => null);
		if (response?.status === 200) {
			const problems = manifestProblems(response.body, version, set);
			const dist = record(response.body) && record(response.body.dist) ? response.body.dist : {};
			if (dist.shasum !== sha1(bytes)) problems.push({ rule: "registry_shasum_mismatch", where: "$.dist.shasum" });
			return { state: "checked", tries, problems: lines(problems) };
		}
		lastStatus = response?.status ?? "fetch_error";
		if (tries < REGISTRY_TRIES) await deps.sleep(REGISTRY_INTERVAL_MS);
	}
	return { state: "pending", tries: REGISTRY_TRIES, waitedMs: deps.now().getTime() - started, lastStatus, problems: [] };
}

function subjectOf(root: string, engine: boolean): Subject | null {
	if (!engine) {
		const version = String((JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version?: unknown }).version);
		return { name: PACKAGE_NAME, version, evidence: version, packCommand: "bun scripts/release-pack.ts", flag: "", installGate: true };
	}
	const pin = enginePin(root);
	return pin && { name: ENGINE_NAME, version: pin.version, evidence: `${ENGINE_NAME}-${pin.version}`, packCommand: "bun scripts/engine-pack.ts <engine file>", flag: "--engine ", installGate: false };
}

export async function releasePublish(deps: Deps, options: Options): Promise<number> {
	const { root, exec, out, err } = deps;
	const fail = (items: readonly string[]): number => {
		for (const item of items) err(`release-publish: ${item}`);
		return 1;
	};
	const set = deps.privateSet;
	if (set === null) return fail(["private_list_missing: 게이트웨이 기준(~/.zigmini/secrets/security-baseline.json 또는 ZGW_SECURITY_BASELINE_FILE)과 옛 목록(~/.zigmini-release/private-strings 또는 ZIGMINI_PRIVATE_STRINGS)이 없습니다"]);
	if (deps.legacyList) err("release-publish: legacy_private_list: using the legacy private list; import it into the gateway baseline");
	const subject = subjectOf(root, options.engine === true);
	if (subject === null) return fail(["engine_not_built_by_zigmini: 고정한 엔진은 직접 묶은 파일이 아닙니다"]);
	const { name, version } = subject;
	const evidenceDir = join(root, EVIDENCE_DIR, subject.evidence);
	const packFile = join(evidenceDir, "pack.json");
	if (!existsSync(packFile)) return fail([`pack_missing: ${relative(root, packFile)} (${subject.packCommand} 먼저)`]);
	const pack = JSON.parse(readFileSync(packFile, "utf8")) as { ok?: unknown; version?: unknown; tarball?: { file?: unknown; sha256?: unknown } };
	const tarball = join(root, String(pack.tarball?.file ?? `${PACK_DIR}/${name}-${version}.tgz`));
	if (pack.ok !== true || pack.version !== version) return fail(["pack_not_ok: pack.json이 이 버전의 통과 기록이 아닙니다"]);
	if (!existsSync(tarball)) return fail([`tarball_missing: ${relative(root, tarball)}`]);
	const bytes = readFileSync(tarball);
	const tarballSha256 = sha256(bytes);
	if (tarballSha256 !== pack.tarball?.sha256) return fail(["tarball_changed: tarball sha256이 pack.json과 다릅니다"]);
	/** Bug 444: the after-publish result. Exit 3 keeps "published, not shown yet" apart from a failed publish or check. */
	const registryOutcome = (check: RegistryCheck, afterPublish: boolean): number => {
		if (check.state === "pending") {
			err(`release-publish: ${afterPublish ? "발행은 끝났습니다(npm이 발행을 받아들였습니다). " : ""}레지스트리가 약 ${Math.round(check.waitedMs / 60_000)}분 동안 ${name}@${version}을 보여 주지 않아 발행 뒤 검사를 끝내지 못했습니다(마지막 응답 ${check.lastStatus})`);
			err("release-publish: registry_pending $");
			err(`release-publish: 다시 발행하지 마세요. 몇 분 뒤 bun scripts/release-publish.ts ${subject.flag}--verify-published 로 발행 뒤 검사만 다시 하세요`);
			return EXIT_REGISTRY_PENDING;
		}
		if (check.problems.length > 0) return fail([afterPublish ? "발행은 끝났습니다. 레지스트리 메타데이터 검사가 실패했습니다" : "레지스트리 메타데이터 검사가 실패했습니다", ...check.problems]);
		out(`release-publish: ${name}@${version} ${afterPublish ? "발행, " : ""}레지스트리 메타데이터 검사 통과`);
		return 0;
	};
	if (options.verifyPublished) {
		// Bug 444: only the after-publish check; publish.json of the publish run stays as it is.
		const check = await checkRegistry(deps, version, bytes, set, name);
		mkdirSync(evidenceDir, { recursive: true });
		writeFileSync(join(evidenceDir, "verify.json"), tildeHome(`${JSON.stringify({ package: name, version, createdAt: deps.now().toISOString(), tarballSha256, registry: check }, null, 2)}\n`));
		return registryOutcome(check, false);
	}

	const scratch = mkdtempSync(join(tmpdir(), "zgw-release-publish-"));
	const capture = deps.capture();
	const report: Record<string, unknown> = { package: name, version, createdAt: deps.now().toISOString(), tarballSha256 };
	try {
		const untar = await exec(["tar", "-xzf", tarball, "-C", scratch], root);
		if (untar.code !== 0) return fail([`untar_failed: ${untar.stderr.trim().split("\n")[0] ?? ""}`]);
		const packageDir = join(scratch, "package");
		const captureHost = capture.registry.replace(/^http:/, "");
		const dry = await exec(npmArgs(capture.registry), packageDir, { [`npm_config_${captureHost}:_authToken`]: "capture-only" });
		const doc = capture.documents.at(-1);
		if (dry.code !== 0 || doc === undefined) return fail([`capture_publish_failed: ${dry.stderr.trim().split("\n").at(-1) ?? ""}`]);
		const before = publishDocumentProblems(doc, version, tarballSha256, set);
		report.capture = { problems: lines(before) };
		if (before.length > 0) return fail(lines(before));
		out(`release-publish: 발행 메타데이터 검사 통과(로컬 캡처, 위치 필드·개인 문자열 0건, 업로드 바이트 = 검사한 tarball)`);
		if (!options.publish) {
			out(`발행: bun scripts/release-publish.ts ${subject.flag}--publish --otp <코드>`);
			return 0;
		}
		if (subject.installGate) {
			out("release-publish: 발행 전 설치·업데이트 검사를 시작합니다(새 설치, 직전 정상 버전에서 업데이트)");
			const gate = await deps.installGate(tarball);
			report.installGate = { ok: gate.ok, evidence: relative(root, gate.evidence), problems: gate.problems };
			if (!gate.ok) return fail([`install_gate_failed: 발행하지 않았습니다. 기록 ${relative(root, gate.evidence)}`, ...gate.problems]);
			out(`release-publish: 발행 전 설치·업데이트 검사 통과(기록 ${relative(root, gate.evidence)})`);
		}
		const real = await exec([...npmArgs(deps.registry), ...(options.otp === null ? [] : ["--otp", options.otp])], packageDir);
		report.published = real.code === 0;
		if (real.code !== 0) return fail([`npm_publish_failed: ${real.stderr.trim().split("\n").at(-1) ?? ""}`]);
		const check = await checkRegistry(deps, version, bytes, set, name);
		report.registry = check;
		return registryOutcome(check, true);
	} finally {
		capture.stop();
		rmSync(scratch, { recursive: true, force: true });
		mkdirSync(evidenceDir, { recursive: true });
		writeFileSync(join(evidenceDir, "publish.json"), tildeHome(`${JSON.stringify(report, null, 2)}\n`));
	}
}

export async function defaultExec(cmd: readonly string[], cwd: string, env: Readonly<Record<string, string>> = {}): Promise<Run> {
	const child = Bun.spawn([...cmd], { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env }, timeout: COMMAND_LIMIT_MS });
	const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	return { code, stdout, stderr };
}

export function defaultDeps(root: string, env: Env = process.env): Deps {
	const registry = env.ZIGMINI_REGISTRY_URL || null;
	const source = resolveBaselineSource({ env });
	const base = (registry ?? "https://registry.npmjs.org/").replace(/\/?$/, "/");
	return {
		root,
		exec: defaultExec,
		capture: startCapture,
		installGate: async (tarball) => {
			const { runReleaseGate } = await import("./fresh-install-check.ts");
			return await runReleaseGate({ mode: "release-gate", candidate: tarball, out: null });
		},
		fetchVersion: async (name, version) => {
			const response = await fetch(`${base}${name}/${version}`);
			return { status: response.status, body: response.status === 200 ? await response.json() : null };
		},
		sleep: (ms) => Bun.sleep(ms),
		privateSet: source.kind === "missing" ? null : loadPrivateSet(source, join(root, "scripts/private-strings.hashes.json")),
		legacyList: source.kind === "legacy-list",
		registry,
		now: () => new Date(),
		out: (text) => console.log(text),
		err: (text) => console.error(text),
	};
}

if (import.meta.main) {
	const options = parseArgs(process.argv.slice(2));
	if (typeof options === "string") {
		console.error(`release-publish: ${options}\n사용법: bun scripts/release-publish.ts [--engine] [--publish [--otp <코드>] | --verify-published]`);
		process.exit(2);
	}
	process.exit(await releasePublish(defaultDeps(join(import.meta.dir, "..")), options));
}
