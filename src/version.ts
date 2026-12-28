import { readFileSync } from "node:fs";
import { CORE_NAME, ENGINE_PACKAGE, PLUGIN, OMO_REGISTRY_URL, readEnginePin, formatEnginePin, type EnginePin } from "./engine/index.ts";
import { isWindows } from "./runtime/platform.ts";
import { engineOmo } from "./engine/build-id.ts";
import { manifestOf } from "./engine/install.ts";
import { say, type Text } from "./server-text.ts";
export { OMO_REGISTRY_URL } from "./engine/index.ts";

/** `/version`: the gateway answers it with a notice and never forwards it to omo. */
const VERSION_DESCRIPTION: Text = { en: "View gateway and engine versions (answered by the gateway)", ko: "게이트웨이·엔진 버전 보기 (게이트웨이가 바로 답함)" };
export const VERSION_COMMAND = { name: "version", get description() { return say(VERSION_DESCRIPTION); }, source: "extension" };

const VERSION_TEXT = {
	title: { en: "Version information", ko: "버전 정보" },
	unknown: { en: "Unknown", ko: "알 수 없음" },
	build: { en: "Build commit {value}", ko: "빌드 커밋 {value}" },
	buildUnknown: { en: "Build commit unknown", ko: "빌드 커밋 알 수 없음" },
	gateway: { en: "· Gateway: {version} ({build})", ko: "· 게이트웨이: {version} ({build})" },
	omoDisconnected: { en: "· Engine: check failed (engine connection status {status}){pin}", ko: "· 엔진: 확인 실패 (엔진 연결 상태 {status}){pin}" },
	omoReady: { en: "· Engine: {install}{based}{engine}{pin}", ko: "· 엔진: {install}{based}{engine}{pin}" },
	basedOn: { en: ", based on OMO {version}", ko: ", OMO {version} 기반" },
	installUnknown: { en: "Install path unavailable", ko: "설치 경로 확인 실패" },
	engineVersion: { en: " ({name} {version})", ko: " ({name} {version})" },
	pinned: { en: " · Repository-pinned engine {version}", ko: " · 저장소 고정 엔진 {version}" },
	pinUnavailable: { en: " · Failed to read repository-pinned version", ko: " · 저장소 고정 버전 읽기 실패" },
	latest: { en: "· Latest engine: {version} (npm {package})", ko: "· 최신 엔진: {version} (npm {package})" },
	update: { en: "Update available: {current} → {latest} (will not update automatically)", ko: "업데이트 가능: {current} → {latest} (자동으로 업데이트하지 않습니다)" },
	latestFailed: { en: "· Latest engine: check failed ({detail})", ko: "· 최신 엔진: 확인 실패 ({detail})" },
	registryHttp: { en: "npm registry HTTP {status}", ko: "npm 레지스트리 HTTP {status}" },
	registryMissing: { en: "Version missing from npm registry response", ko: "npm 레지스트리 응답에 버전이 없음" },
	timeout: { en: "Timed out ({seconds} seconds)", ko: "시간 초과 ({seconds}초)" },
	networkFailure: { en: "Registry request failed", ko: "레지스트리 요청 실패" },
} satisfies Record<string, Text>;

export function isVersionCommand(text: string): boolean {
	return /^\/version$/i.test(text.trim());
}

export interface OmoRuntime {
	/** The engine folder the bridge launched, e.g. `0.0.1-beta` for `<home>/omo/0.0.1-beta` (home from src/runtime/paths.ts). */
	install: string | null;
	/** The OMO release that engine is based on. */
	omo: string | null;
	engine: string | null;
}

/** Reads the running omo from get_protocol_info: launch_profile lists the real path of the omo-ai plugin it loaded. */
export function omoRuntime(info: unknown, platform: string = process.platform): OmoRuntime {
	const data = (info ?? {}) as { engineVersion?: unknown; serverVersion?: unknown; launch_profile?: { core?: { extensions?: unknown } } };
	const engine = typeof data.engineVersion === "string" ? data.engineVersion : typeof data.serverVersion === "string" ? data.serverVersion : null;
	const extensions = data.launch_profile?.core?.extensions;
	let install: string | null = null;
	let omo: string | null = null;
	if (Array.isArray(extensions)) {
		for (const path of extensions) {
			// Improvement 700: a Windows plugin path has backslashes; PLUGIN and the install name below read forward slashes.
			const match = typeof path === "string" ? PLUGIN.exec(isWindows(platform) ? path.replaceAll("\\", "/") : path) : null;
			if (match?.[1]) {
				install = match[1].split("/").pop() || null;
				omo = engineOmo(match[1]);
				break;
			}
		}
	}
	return { install, omo, engine };
}

function semver(value: string | null | undefined): number[] | null {
	const match = value ? /(\d+)\.(\d+)\.(\d+)/.exec(value) : null;
	return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

export function isNewer(latest: string, current: string): boolean {
	const a = semver(latest);
	const b = semver(current);
	if (!a || !b) return false;
	for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return (a[i] ?? 0) > (b[i] ?? 0);
	return false;
}

export type LatestResult = { version: string } | { error: string };

/** npm `omo-ai` latest, fetched on request with a short timeout; a success is cached, a failure is not. */
export class LatestOmoLookup {
	private cached: { version: string; at: number } | null = null;
	private inflight: Promise<LatestResult> | null = null;
	private readonly fetcher: typeof fetch;
	private readonly now: () => number;
	private readonly ttlMs: number;
	private readonly timeoutMs: number;
	private readonly url: string;

	constructor(options: { fetch?: typeof fetch; now?: () => number; ttlMs?: number; timeoutMs?: number; url?: string } = {}) {
		this.fetcher = options.fetch ?? fetch;
		this.now = options.now ?? Date.now;
		this.ttlMs = options.ttlMs ?? 10 * 60_000;
		this.timeoutMs = options.timeoutMs ?? 3_000;
		this.url = options.url ?? OMO_REGISTRY_URL;
	}

	get(): Promise<LatestResult> {
		if (this.cached && this.now() - this.cached.at < this.ttlMs) return Promise.resolve({ version: this.cached.version });
		this.inflight ??= this.lookup().finally(() => { this.inflight = null; });
		return this.inflight;
	}

	private async lookup(): Promise<LatestResult> {
		try {
			const res = await this.fetcher(this.url, { signal: AbortSignal.timeout(this.timeoutMs), headers: { accept: "application/json" } });
			if (!res.ok) return { error: say(VERSION_TEXT.registryHttp, { status: res.status }) };
			const body = (await res.json()) as { version?: unknown };
			if (typeof body.version !== "string" || !semver(body.version)) return { error: say(VERSION_TEXT.registryMissing) };
			this.cached = { version: body.version, at: this.now() };
			return { version: body.version };
		} catch (error) {
			if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
				return { error: say(VERSION_TEXT.timeout, { seconds: this.timeoutMs / 1000 }) };
			}
			return { error: say(VERSION_TEXT.networkFailure) };
		}
	}
}

export interface VersionFacts {
	gateway: { version: string | null; build: string | null };
	/** null while omo is not connected. */
	omo: OmoRuntime | null;
	omoStatus: string;
	/** The repository's verified omo/senpi pair (src/engine/compat.json). */
	pin: EnginePin | null;
	latest: LatestResult;
}

export function formatVersionReport(facts: VersionFacts): string {
	const lines = [say(VERSION_TEXT.title)];
	const build = facts.gateway.build ? say(VERSION_TEXT.build, { value: facts.gateway.build }) : say(VERSION_TEXT.buildUnknown);
	lines.push(say(VERSION_TEXT.gateway, { version: facts.gateway.version ?? say(VERSION_TEXT.unknown), build }));
	const pin = facts.pin?.omo
		? say(VERSION_TEXT.pinned, { version: formatEnginePin(facts.pin) })
		: say(VERSION_TEXT.pinUnavailable);
	// npm knows OMO releases only, so the notice compares the one below the engine, never the engine's own version.
	let current = facts.pin?.omo ?? null;
	if (!facts.omo) lines.push(say(VERSION_TEXT.omoDisconnected, { status: facts.omoStatus, pin }));
	else {
		const { install, omo } = facts.omo;
		const own = install !== null && omo !== null && !install.startsWith(omo);
		if (install !== null) current = omo === null || own ? omo : install;
		const based = own ? say(VERSION_TEXT.basedOn, { version: omo }) : "";
		const engine = facts.omo.engine ? say(VERSION_TEXT.engineVersion, { name: CORE_NAME, version: facts.omo.engine }) : "";
		lines.push(say(VERSION_TEXT.omoReady, { install: install ?? say(VERSION_TEXT.installUnknown), based, engine, pin }));
	}
	if ("version" in facts.latest) {
		lines.push(say(VERSION_TEXT.latest, { version: facts.latest.version, package: ENGINE_PACKAGE }));
		if (current && isNewer(facts.latest.version, current)) {
			lines.push(say(VERSION_TEXT.update, { current, latest: facts.latest.version }));
		}
	} else lines.push(say(VERSION_TEXT.latestFailed, { detail: facts.latest.error }));
	return lines.join("\n");
}

function readJson(url: URL): Record<string, unknown> | null {
	try {
		const value: unknown = JSON.parse(readFileSync(url, "utf8"));
		return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

function str(value: unknown): string | undefined {
	return typeof value === "string" ? value : undefined;
}

export function createVersionReport(deps: {
	omoStatus: () => string;
	protocolInfo: () => unknown;
	latest: LatestOmoLookup;
	build?: string;
	packageUrl?: URL;
	/** assets/build.json, written into the npm package by scripts/release-pack.ts (bug 111). */
	buildUrl?: URL;
	compatUrl?: URL;
}): () => Promise<string> {
	const pkg = readJson(deps.packageUrl ?? new URL("../package.json", import.meta.url));
	const compat = readJson(deps.compatUrl ?? new URL("./engine/compat.json", import.meta.url));
	const read = compat ? readEnginePin(compat) : null;
	const pin = read?.omo ? { ...read, version: manifestOf(read.omo)?.version } : read;
	// ZGW_BUILD_SHA (Docker) wins; an npm install falls back to the packaged commit; a checkout has neither.
	const packaged = str(readJson(deps.buildUrl ?? new URL("../assets/build.json", import.meta.url))?.commit);
	const build = deps.build || (packaged && /^[0-9a-f]{40}$/.test(packaged) ? packaged : null);
	return async () => {
		const status = deps.omoStatus();
		const info = status === "ready" ? deps.protocolInfo() : null;
		return formatVersionReport({
			gateway: { version: str(pkg?.version) ?? null, build },
			omo: info ? omoRuntime(info) : null,
			omoStatus: status,
			pin,
			latest: await deps.latest.get(),
		});
	};
}
