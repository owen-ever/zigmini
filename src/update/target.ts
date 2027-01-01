import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join, win32 } from "node:path";
import { parseNotice, type PermissionNotice } from "../consent/consent.ts";
import type { Env } from "../runtime/paths.ts";
import { isWindows } from "../runtime/platform.ts";
import { say, type Text } from "../server-text.ts";
import { parseVersion, registryUrl } from "./check.ts";
import { HANDOFF_STRATEGY } from "./strategy.ts";
import { fetchTo, timer } from "../engine/artifact-install.ts";
import { type EngineBuild, engineBuild } from "../engine/build-id.ts";
import { lineDied } from "../engine/idle-line.ts";
import { sha256 } from "../engine/artifact.ts";
import { PACKED_LICENSE } from "../engine/license-receipt.ts";

/**
 * The version an update installs, read before anything changes (plan Todo 23): its permission notice (re-consent when
 * the version differs), its engine pin (schema warning when the engine changes) and its engine license (consent when the
 * text differs). The package document of the registry has only the notice, so the tarball itself is fetched and read: from the
 * registry with its sha512 integrity checked, or from ZIGMINI_UPDATE_SOURCE (a local tarball, tests only).
 */

export interface EnginePinInfo extends EngineBuild { readonly omo: string; readonly threadSchema: number | null }

export interface EngineLicense { readonly sha256: string; readonly text: string }

export interface TargetInfo {
	readonly version: string;
	readonly notice: PermissionNotice;
	readonly engine: EnginePinInfo | null;
	/** Bug 983: absent when the package has no license file. */
	readonly license?: EngineLicense;
	/** The `bun add -g` argument the helper installs. */
	readonly source: string;
	/** Improvement 77: the target offers the generation handoff, so a busy gateway is no reason to refuse. */
	readonly handoff?: boolean;
}

export class TargetError extends Error {}

const NO_PACKAGE_JSON: Text = { en: "The target package has no package.json", ko: "대상 패키지에 package.json이 없습니다" };
const PACKAGE_JSON_UNREADABLE: Text = { en: "Could not read the target package's package.json", ko: "대상 패키지의 package.json을 읽지 못했습니다" };
const NOT_ZIGMINI: Text = { en: "The target package is not zigmini", ko: "대상 패키지가 zigmini가 아닙니다" };
const BAD_VERSION: Text = { en: "The target package's version is not valid", ko: "대상 패키지의 버전이 올바르지 않습니다" };
const NO_NOTICE: Text = { en: "The target package has no permission notice", ko: "대상 패키지에 권한 안내문이 없습니다" };
const BAD_REVISION: Text = { en: "The target package's engine revision is not valid", ko: "대상 패키지의 엔진 리비전이 올바르지 않습니다" };
const NOT_A_VERSION: Text = { en: "Not a version format: {requested}", ko: "버전 형식이 아닙니다: {requested}" };
const SOURCE_MISMATCH: Text = { en: "Version {actual} of ZIGMINI_UPDATE_SOURCE differs from the requested {requested}", ko: "ZIGMINI_UPDATE_SOURCE의 {actual} 버전이 요청한 {requested} 버전과 다릅니다" };
const REGISTRY_UNREACHABLE: Text = { en: "Could not connect to the registry: {error}", ko: "레지스트리에 연결하지 못했습니다: {error}" };
const REGISTRY_HTTP: Text = { en: "Registry HTTP {status}", ko: "레지스트리 HTTP {status}" };
const NO_LATEST: Text = { en: "The registry has no latest version", ko: "레지스트리에 latest 버전이 없습니다" };
const NO_SUCH_VERSION: Text = { en: "The registry has no {version}", ko: "레지스트리에 {version} 버전이 없습니다" };
const LINE_DIED: Text = {
	en: "The new version could not be loaded because the internet connection did not answer. Nothing changed. Check the internet connection, then update again.",
	ko: "인터넷이 응답하지 않아 새 버전을 받지 못했습니다. 바뀐 것은 없습니다. 인터넷 연결을 확인한 뒤 다시 업데이트하세요.",
};
const DOWNLOAD_FAILED: Text = { en: "Could not download the {version} package", ko: "{version} 패키지를 받지 못했습니다" };
const BAD_INTEGRITY: Text = { en: "The integrity value of the {version} package does not match", ko: "{version} 패키지의 무결성 값이 맞지 않습니다" };
const DOWNLOAD_MISMATCH: Text = { en: "The downloaded package's version {actual} differs from {version}", ko: "받은 패키지의 {actual} 버전이 요청한 {version} 버전과 다릅니다" };

export interface TargetDeps {
	readonly env: Env;
	readonly fetch: typeof fetch;
	/** One file of a .tgz (`package/<path>`), or null when it is not there. */
	readonly readEntry: (tarball: string, entry: string) => string | null;
	/** Where a downloaded tarball is kept for reading. */
	readonly dir: string;
	/** Tests replace the clock of the download (fetchTo). */
	readonly watch?: typeof timer;
}

export function parseTarget(pkgText: string | null, compatText: string | null, source: string, manifestText?: string | null, licenseText?: string | null): TargetInfo {
	if (pkgText === null) throw new TargetError(say(NO_PACKAGE_JSON));
	let pkg: { name?: unknown; version?: unknown; zigmini?: { permissionNotice?: unknown; updateStrategies?: unknown } };
	try {
		pkg = JSON.parse(pkgText);
	} catch {
		throw new TargetError(say(PACKAGE_JSON_UNREADABLE));
	}
	if (pkg.name !== "zigmini") throw new TargetError(say(NOT_ZIGMINI));
	if (typeof pkg.version !== "string" || parseVersion(pkg.version) === null) throw new TargetError(say(BAD_VERSION));
	let notice: PermissionNotice;
	try {
		notice = parseNotice(pkg.zigmini?.permissionNotice);
	} catch {
		throw new TargetError(say(NO_NOTICE));
	}
	let engine = parseEnginePin(compatText);
	if (engine !== null && manifestText != null) {
		try {
			engine = { ...engine, ...engineBuild(JSON.parse(manifestText)) };
		} catch {
			throw new TargetError(say(BAD_REVISION));
		}
	}
	const strategies = pkg.zigmini?.updateStrategies;
	const handoff = Array.isArray(strategies) && strategies.includes(HANDOFF_STRATEGY);
	return { version: pkg.version, notice: { version: notice.version, text: notice.text }, engine, ...(licenseText == null ? {} : { license: { sha256: sha256(licenseText), text: licenseText } }), source, handoff };
}

export function parseEnginePin(text: string | null): EnginePinInfo | null {
	if (text === null) return null;
	try {
		const pin = JSON.parse(text) as { omo?: unknown; threadSchema?: unknown };
		if (typeof pin.omo !== "string") return null;
		return { omo: pin.omo, threadSchema: typeof pin.threadSchema === "number" && Number.isInteger(pin.threadSchema) ? pin.threadSchema : null };
	} catch {
		return null;
	}
}

function inspect(tarball: string, source: string, deps: TargetDeps): TargetInfo {
	const compat = deps.readEntry(tarball, "package/src/engine/compat.json");
	const pin = parseEnginePin(compat);
	const manifest = pin === null ? null : deps.readEntry(tarball, `package/host/omo-check/patches/omo-${pin.omo}-gateway-port.manifest.json`);
	return parseTarget(deps.readEntry(tarball, "package/package.json"), compat, source, manifest, deps.readEntry(tarball, PACKED_LICENSE));
}

/** `sha512-<base64>` as npm writes `dist.integrity`. */
export function integrityMatches(bytes: Uint8Array, integrity: string): boolean {
	if (!integrity.startsWith("sha512-")) return false;
	return createHash("sha512").update(bytes).digest("base64") === integrity.slice("sha512-".length);
}

export async function resolveTarget(requested: string, deps: TargetDeps): Promise<TargetInfo> {
	if (requested !== "latest" && parseVersion(requested) === null) throw new TargetError(say(NOT_A_VERSION, { requested }));
	const local = deps.env.ZIGMINI_UPDATE_SOURCE;
	if (local) {
		const target = inspect(local, local, deps);
		if (requested !== "latest" && requested !== target.version) throw new TargetError(say(SOURCE_MISMATCH, { actual: target.version, requested }));
		return target;
	}
	const url = registryUrl(deps.env);
	const limit = AbortSignal.timeout(15_000);
	const late = () => { if (limit.aborted) throw new TargetError(say(LINE_DIED)); };
	const res = await deps.fetch(url, { signal: limit }).catch((error: unknown) => {
		late();
		throw new TargetError(say(REGISTRY_UNREACHABLE, { error: error instanceof Error ? error.message : String(error) }));
	});
	if (!res.ok) throw new TargetError(say(REGISTRY_HTTP, { status: res.status }));
	const doc = await res.json().catch(late) as { "dist-tags"?: { latest?: unknown }; versions?: Record<string, { dist?: { tarball?: unknown; integrity?: unknown } }> } | null | undefined;
	const version = requested === "latest" ? doc?.["dist-tags"]?.latest : requested;
	if (typeof version !== "string" || parseVersion(version) === null) throw new TargetError(say(NO_LATEST));
	const dist = doc?.versions?.[version]?.dist;
	if (typeof dist?.tarball !== "string" || typeof dist.integrity !== "string") throw new TargetError(say(NO_SUCH_VERSION, { version }));
	mkdirSync(deps.dir, { recursive: true });
	const file = join(deps.dir, `target-${version}.tgz`);
	try {
		// Bug 1038: no limit in all. The package has 24 MB, so the two minutes it had here failed every line under 1.6 Mbit/s.
		await fetchTo(new URL(dist.tarball), file, Infinity, deps.watch ?? timer, undefined, deps.fetch);
		if (!integrityMatches(readFileSync(file), dist.integrity)) throw new TargetError(say(BAD_INTEGRITY, { version }));
	} catch (error) {
		rmSync(file, { force: true });
		if (error instanceof TargetError) throw error;
		throw new TargetError(lineDied(String(error)) ? say(LINE_DIED) : say(DOWNLOAD_FAILED, { version }));
	}
	const target = inspect(file, `zigmini@${version}`, deps);
	if (target.version !== version) throw new TargetError(say(DOWNLOAD_MISMATCH, { actual: target.version, version }));
	return target;
}

/** Reads one entry with the system tar; no node or npm needed. Windows has one since 10 1803, and its full path keeps out Git's, which reads `C:` as a host. */
export function tarEntry(tarball: string, entry: string): string | null {
	const out = Bun.spawnSync([isWindows() ? win32.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "/usr/bin/tar", "-xzOf", tarball, entry], { stdout: "pipe", stderr: "pipe", windowsHide: true });
	return out.exitCode === 0 ? out.stdout.toString() : null;
}
