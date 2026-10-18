import { readFileSync } from "node:fs";
import { CORE_NAME, ENGINE_PACKAGE, PLUGIN, OMO_REGISTRY_URL, readEnginePin, formatEnginePin, type EnginePin } from "./engine/index.ts";
export { OMO_REGISTRY_URL } from "./engine/index.ts";

/** `/version`: the gateway answers it with a notice and never forwards it to omo. */
export const VERSION_COMMAND = { name: "version", description: "게이트웨이·OMO 버전 보기 (게이트웨이가 바로 답함)", source: "extension" };

export function isVersionCommand(text: string): boolean {
	return /^\/version$/i.test(text.trim());
}

export interface OmoRuntime {
	/** The omo install the bridge launched, e.g. `5.1.10-zgw` for `<home>/omo/5.1.10-zgw` (home from src/runtime/paths.ts). */
	install: string | null;
	engine: string | null;
}

/** Reads the running omo from get_protocol_info: launch_profile lists the real path of the omo-ai plugin it loaded. */
export function omoRuntime(info: unknown): OmoRuntime {
	const data = (info ?? {}) as { engineVersion?: unknown; serverVersion?: unknown; launch_profile?: { core?: { extensions?: unknown } } };
	const engine = typeof data.engineVersion === "string" ? data.engineVersion : typeof data.serverVersion === "string" ? data.serverVersion : null;
	const extensions = data.launch_profile?.core?.extensions;
	let install: string | null = null;
	if (Array.isArray(extensions)) {
		for (const path of extensions) {
			const match = typeof path === "string" ? PLUGIN.exec(path) : null;
			if (match?.[1]) {
				install = match[1].split("/").pop() || null;
				break;
			}
		}
	}
	return { install, engine };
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
			if (!res.ok) return { error: `npm 레지스트리 HTTP ${res.status}` };
			const body = (await res.json()) as { version?: unknown };
			if (typeof body.version !== "string" || !semver(body.version)) return { error: "npm 레지스트리 응답에 버전이 없음" };
			this.cached = { version: body.version, at: this.now() };
			return { version: body.version };
		} catch (error) {
			if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
				return { error: `시간 초과 (${this.timeoutMs / 1000}초)` };
			}
			return { error: error instanceof Error ? error.message : String(error) };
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
	const lines = ["버전 정보"];
	const build = facts.gateway.build ? `빌드 커밋 ${facts.gateway.build}` : "빌드 커밋 알 수 없음";
	lines.push(`· 게이트웨이: ${facts.gateway.version ?? "알 수 없음"} (${build})`);
	const pin = facts.pin?.omo
		? ` · 저장소 고정 omo ${formatEnginePin(facts.pin)}`
		: " · 저장소 고정 버전 읽기 실패";
	let running: string | null = null;
	if (!facts.omo) lines.push(`· 게이트웨이 OMO: 확인 실패 (OMO 연결 상태 ${facts.omoStatus})${pin}`);
	else {
		running = facts.omo.install;
		const engine = facts.omo.engine ? ` (${CORE_NAME} ${facts.omo.engine})` : "";
		lines.push(`· 게이트웨이 OMO: ${facts.omo.install ?? "설치 경로 확인 실패"}${engine}${pin}`);
	}
	if ("version" in facts.latest) {
		lines.push(`· 최신 OMO: ${facts.latest.version} (npm ${ENGINE_PACKAGE})`);
		const current = running ?? facts.pin?.omo ?? null;
		if (current && isNewer(facts.latest.version, current)) {
			lines.push(`업데이트 가능: ${current} → ${facts.latest.version} (자동으로 업데이트하지 않습니다)`);
		}
	} else lines.push(`· 최신 OMO: 확인 실패 (${facts.latest.error})`);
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
			pin: compat ? readEnginePin(compat) : null,
			latest: await deps.latest.get(),
		});
	};
}
