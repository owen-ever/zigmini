import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseNotice, type PermissionNotice } from "../consent/consent.ts";
import type { Env } from "../runtime/paths.ts";
import { parseVersion, registryUrl } from "./check.ts";
import { HANDOFF_STRATEGY } from "./strategy.ts";
import { engineRevision } from "../engine/build-id.ts";

/**
 * The version an update installs, read before anything changes (plan Todo 23): its permission notice (re-consent when
 * the version differs) and its engine pin (schema warning when the engine changes). The package document of the
 * registry has the notice but not the engine pin, so the tarball itself is fetched and read: from the registry with
 * its sha512 integrity checked, or from ZIGMINI_UPDATE_SOURCE (a local tarball, tests only).
 */

export interface EnginePinInfo { readonly omo: string; readonly revision?: number; readonly threadSchema: number | null }

export interface TargetInfo {
	readonly version: string;
	readonly notice: PermissionNotice;
	readonly engine: EnginePinInfo | null;
	/** The `bun add -g` argument the helper installs. */
	readonly source: string;
	/** Improvement 77: the target offers the generation handoff, so a busy gateway is no reason to refuse. */
	readonly handoff?: boolean;
}

export class TargetError extends Error {}

export interface TargetDeps {
	readonly env: Env;
	readonly fetch: typeof fetch;
	/** One file of a .tgz (`package/<path>`), or null when it is not there. */
	readonly readEntry: (tarball: string, entry: string) => string | null;
	/** Where a downloaded tarball is kept for reading. */
	readonly dir: string;
}

export function parseTarget(pkgText: string | null, compatText: string | null, source: string, manifestText?: string | null): TargetInfo {
	if (pkgText === null) throw new TargetError("대상 패키지에 package.json이 없습니다");
	let pkg: { name?: unknown; version?: unknown; zigmini?: { permissionNotice?: unknown; updateStrategies?: unknown } };
	try {
		pkg = JSON.parse(pkgText);
	} catch {
		throw new TargetError("대상 패키지의 package.json을 읽지 못했습니다");
	}
	if (pkg.name !== "zigmini") throw new TargetError("대상 패키지가 zigmini가 아닙니다");
	if (typeof pkg.version !== "string" || parseVersion(pkg.version) === null) throw new TargetError("대상 패키지의 버전이 올바르지 않습니다");
	let notice: PermissionNotice;
	try {
		notice = parseNotice(pkg.zigmini?.permissionNotice);
	} catch {
		throw new TargetError("대상 패키지에 권한 안내문이 없습니다");
	}
	let engine = parseEnginePin(compatText);
	if (engine !== null && manifestText != null) {
		try {
			engine = { ...engine, revision: engineRevision(JSON.parse(manifestText).revision) };
		} catch {
			throw new TargetError("대상 패키지의 엔진 리비전이 올바르지 않습니다");
		}
	}
	const strategies = pkg.zigmini?.updateStrategies;
	const handoff = Array.isArray(strategies) && strategies.includes(HANDOFF_STRATEGY);
	return { version: pkg.version, notice: { version: notice.version, text: notice.text }, engine, source, handoff };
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
	return parseTarget(deps.readEntry(tarball, "package/package.json"), compat, source, manifest);
}

/** `sha512-<base64>` as npm writes `dist.integrity`. */
export function integrityMatches(bytes: Uint8Array, integrity: string): boolean {
	if (!integrity.startsWith("sha512-")) return false;
	return createHash("sha512").update(bytes).digest("base64") === integrity.slice("sha512-".length);
}

export async function resolveTarget(requested: string, deps: TargetDeps): Promise<TargetInfo> {
	if (requested !== "latest" && parseVersion(requested) === null) throw new TargetError(`버전 형식이 아닙니다: ${requested}`);
	const local = deps.env.ZIGMINI_UPDATE_SOURCE;
	if (local) {
		const target = inspect(local, local, deps);
		if (requested !== "latest" && requested !== target.version) throw new TargetError(`ZIGMINI_UPDATE_SOURCE의 버전 ${target.version}이 요청 ${requested}와 다릅니다`);
		return target;
	}
	const url = registryUrl(deps.env);
	const res = await deps.fetch(url, { signal: AbortSignal.timeout(15_000) }).catch((error: unknown) => {
		throw new TargetError(`레지스트리에 연결하지 못했습니다: ${error instanceof Error ? error.message : String(error)}`);
	});
	if (!res.ok) throw new TargetError(`레지스트리 HTTP ${res.status}`);
	const doc = await res.json().catch(() => null) as { "dist-tags"?: { latest?: unknown }; versions?: Record<string, { dist?: { tarball?: unknown; integrity?: unknown } }> } | null;
	const version = requested === "latest" ? doc?.["dist-tags"]?.latest : requested;
	if (typeof version !== "string" || parseVersion(version) === null) throw new TargetError("레지스트리에 latest 버전이 없습니다");
	const dist = doc?.versions?.[version]?.dist;
	if (typeof dist?.tarball !== "string" || typeof dist.integrity !== "string") throw new TargetError(`레지스트리에 ${version}이 없습니다`);
	const download = await deps.fetch(dist.tarball, { signal: AbortSignal.timeout(120_000) }).catch(() => null);
	if (download === null || !download.ok) throw new TargetError(`${version} 패키지를 받지 못했습니다`);
	const bytes = new Uint8Array(await download.arrayBuffer());
	if (!integrityMatches(bytes, dist.integrity)) throw new TargetError(`${version} 패키지의 무결성 값이 맞지 않습니다`);
	mkdirSync(deps.dir, { recursive: true });
	const file = join(deps.dir, `target-${version}.tgz`);
	writeFileSync(file, bytes);
	const target = inspect(file, `zigmini@${version}`, deps);
	if (target.version !== version) throw new TargetError(`받은 패키지의 버전 ${target.version}이 ${version}과 다릅니다`);
	return target;
}

/** Reads one entry with the system tar (macOS /usr/bin/tar); no node or npm needed. */
export function tarEntry(tarball: string, entry: string): string | null {
	const out = Bun.spawnSync(["/usr/bin/tar", "-xzOf", tarball, entry], { stdout: "pipe", stderr: "pipe" });
	return out.exitCode === 0 ? out.stdout.toString() : null;
}
