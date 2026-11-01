import { PROTOCOL_VERSION, type Envelope } from "../protocol.ts";
import type { InstallKind } from "../runtime/install-kind.ts";
import type { Env } from "../runtime/paths.ts";
import { say, type Text } from "../server-text.ts";

/**
 * New version notice (plan Todo 22). The gateway reads `dist-tags.latest` of the `zigmini` package from the npm registry
 * every 6 hours and publishes `version.available` once per newer version. A failed lookup publishes nothing; it is tried
 * again after RETRY_MS, and GET /api/update/status carries the error to the 설정 area and `zigmini doctor`. POST
 * /api/update/check (the 설정 "지금 확인" button) looks up now. Only an npm install can update itself, so a checkout
 * (this Mac's Docker run) gets the notice with `updatable: false` and no update button.
 */

export const PACKAGE_NAME = "zigmini";
export const DEFAULT_REGISTRY = "https://registry.npmjs.org";
export const CHECK_INTERVAL_MS = 6 * 60 * 60_000;
export const LOOKUP_TIMEOUT_MS = 15_000;
const REGISTRY_HTTP: Text = { en: "Registry HTTP {status}", ko: "레지스트리 HTTP {status}" };
const NO_LATEST: Text = { en: "The registry response has no dist-tags.latest version", ko: "레지스트리 응답에 dist-tags.latest 버전이 없음" };
const TIMED_OUT: Text = { en: "Timed out ({seconds} s)", ko: "시간 초과 ({seconds}초)" };
export const RETRY_MS = 5 * 60_000;
export const UPDATE_STATUS_PATH = "/api/update/status";
export const UPDATE_CHECK_PATH = "/api/update/check";
export const VERSION_AVAILABLE = "version.available";

/** The package document URL: ZIGMINI_REGISTRY_URL (a test registry) or the public npm registry. */
export function registryUrl(env: Env = process.env): string {
	const base = env.ZIGMINI_REGISTRY_URL || DEFAULT_REGISTRY;
	return `${base.replace(/\/+$/, "")}/${PACKAGE_NAME}`;
}

/** The release notes link, only for the public registry: a test registry's versions have no public page. */
export function changelogUrl(url: string, latest: string): string | null {
	return url === `${DEFAULT_REGISTRY}/${PACKAGE_NAME}` ? `https://www.npmjs.com/package/${PACKAGE_NAME}/v/${latest}` : null;
}

interface Parsed {
	readonly core: readonly [number, number, number];
	readonly pre: readonly string[];
}

/** A SemVer 2.0 version (`1.2.3`, `0.7.0-beta.15`, build metadata ignored), or null. */
export function parseVersion(value: string): Parsed | null {
	const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value.trim());
	if (!match) return null;
	return { core: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4] ? match[4].split(".") : [] };
}

function compareIdentifier(a: string, b: string): number {
	const aNumber = /^\d+$/.test(a);
	const bNumber = /^\d+$/.test(b);
	if (aNumber && bNumber) return Math.sign(Number(a) - Number(b));
	if (aNumber !== bNumber) return aNumber ? -1 : 1;
	return a < b ? -1 : a > b ? 1 : 0;
}

/** SemVer precedence: -1, 0 or 1; null when either side is not a version. `0.7.0-beta.15` > `0.7.0-beta.14`, `0.7.0` > `0.7.0-beta.15`. */
export function compareVersions(a: string, b: string): number | null {
	const x = parseVersion(a);
	const y = parseVersion(b);
	if (x === null || y === null) return null;
	for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i]! > y.core[i]! ? 1 : -1;
	if (x.pre.length === 0 && y.pre.length === 0) return 0;
	if (x.pre.length === 0) return 1;
	if (y.pre.length === 0) return -1;
	const shared = Math.min(x.pre.length, y.pre.length);
	for (let i = 0; i < shared; i++) {
		const order = compareIdentifier(x.pre[i]!, y.pre[i]!);
		if (order !== 0) return order;
	}
	return Math.sign(x.pre.length - y.pre.length);
}

export function isNewerVersion(latest: string, current: string): boolean {
	return compareVersions(latest, current) === 1;
}

export type LookupResult = { readonly ok: true; readonly latest: string } | { readonly ok: false; readonly error: string };

/** `dist-tags.latest` of the package document; any failure is a result, never a throw. */
export async function lookupLatest(url: string, fetcher: typeof fetch, timeoutMs: number): Promise<LookupResult> {
	try {
		const res = await fetcher(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: "application/vnd.npm.install-v1+json, application/json" } });
		if (!res.ok) return { ok: false, error: say(REGISTRY_HTTP, { status: res.status }) };
		const body = (await res.json()) as { "dist-tags"?: { latest?: unknown } } | null;
		const latest = body?.["dist-tags"]?.latest;
		if (typeof latest !== "string" || parseVersion(latest) === null) return { ok: false, error: say(NO_LATEST) };
		return { ok: true, latest };
	} catch (error) {
		if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return { ok: false, error: say(TIMED_OUT, { seconds: timeoutMs / 1000 }) };
		return { ok: false, error: error instanceof Error ? error.message : String(error) };
	}
}

export interface VersionAvailable {
	readonly current: string;
	readonly latest: string;
	readonly updatable: boolean;
	readonly changelogUrl?: string;
}

export interface UpdateStatus {
	readonly current: string;
	readonly kind: InstallKind;
	readonly updatable: boolean;
	/** The last version the registry answered; null before the first successful lookup. */
	readonly latest: string | null;
	readonly available: boolean;
	readonly changelogUrl: string | null;
	readonly checkedAt: string | null;
	/** The last lookup's failure; null after a success. Only doctor shows it. */
	readonly error: string | null;
}

export function versionAvailableEnvelope(data: VersionAvailable, now = new Date()): Envelope<typeof VERSION_AVAILABLE, VersionAvailable> {
	return { v: PROTOCOL_VERSION, id: `u${now.getTime().toString(36)}`, ts: now.toISOString(), conv: "*", type: VERSION_AVAILABLE, data };
}

export interface UpdateCheckerDeps {
	readonly current: string;
	readonly kind: InstallKind;
	readonly url: string;
	readonly publish: (data: VersionAvailable) => void;
	readonly fetch?: typeof fetch;
	readonly now?: () => number;
	readonly timeoutMs?: number;
	readonly intervalMs?: number;
	readonly setInterval?: (fn: () => void, ms: number) => unknown;
	readonly clearInterval?: (handle: unknown) => void;
	readonly setTimeout?: (fn: () => void, ms: number) => unknown;
	readonly clearTimeout?: (handle: unknown) => void;
}

export class UpdateChecker {
	private latest: string | null = null;
	private checkedAt: number | null = null;
	private error: string | null = null;
	private announced: string | null = null;
	private inflight: Promise<void> | null = null;
	private timer: unknown = null;
	private retry: unknown = null;

	constructor(private readonly deps: UpdateCheckerDeps) {}

	check(): Promise<void> {
		this.inflight ??= this.lookup().finally(() => { this.inflight = null; });
		return this.inflight;
	}

	private async lookup(): Promise<void> {
		const result = await lookupLatest(this.deps.url, this.deps.fetch ?? fetch, this.deps.timeoutMs ?? LOOKUP_TIMEOUT_MS);
		this.checkedAt = (this.deps.now ?? Date.now)();
		if (!result.ok) {
			this.error = result.error;
			if (this.timer !== null) this.scheduleRetry();
			return;
		}
		this.error = null;
		this.cancelRetry();
		this.latest = result.latest;
		const available = this.available();
		if (available === null || this.announced === available.latest) return;
		this.announced = available.latest;
		this.deps.publish(available);
	}

	/** One pending retry at most; started only by start(), so a lone check() (tests, the button) leaves no timer. */
	private scheduleRetry(): void {
		if (this.retry !== null) return;
		const later = this.deps.setTimeout ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
		this.retry = later(() => {
			this.retry = null;
			void this.check();
		}, RETRY_MS);
	}

	private cancelRetry(): void {
		if (this.retry === null) return;
		(this.deps.clearTimeout ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>)))(this.retry);
		this.retry = null;
	}

	private available(): VersionAvailable | null {
		if (this.latest === null || !isNewerVersion(this.latest, this.deps.current)) return null;
		const link = changelogUrl(this.deps.url, this.latest);
		return { current: this.deps.current, latest: this.latest, updatable: this.deps.kind === "npm", ...(link === null ? {} : { changelogUrl: link }) };
	}

	status(): UpdateStatus {
		const available = this.available();
		return {
			current: this.deps.current,
			kind: this.deps.kind,
			updatable: this.deps.kind === "npm",
			latest: this.latest,
			available: available !== null,
			changelogUrl: available?.changelogUrl ?? null,
			checkedAt: this.checkedAt === null ? null : new Date(this.checkedAt).toISOString(),
			error: this.error,
		};
	}

	start(): void {
		if (this.timer !== null) return;
		const every = this.deps.setInterval ?? ((fn: () => void, ms: number) => setInterval(fn, ms));
		this.timer = every(() => void this.check(), this.deps.intervalMs ?? CHECK_INTERVAL_MS);
		void this.check();
	}

	stop(): void {
		this.cancelRetry();
		if (this.timer === null) return;
		(this.deps.clearInterval ?? ((handle: unknown) => clearInterval(handle as ReturnType<typeof setInterval>)))(this.timer);
		this.timer = null;
	}
}

/** A GET /api/update/status body as doctor reads it; null for any other shape. */
export function parseUpdateStatus(body: unknown): UpdateStatus | null {
	if (typeof body !== "object" || body === null) return null;
	const b = body as Record<string, unknown>;
	const text = (value: unknown) => typeof value === "string" ? value : null;
	if (typeof b.current !== "string" || (b.kind !== "npm" && b.kind !== "checkout") || typeof b.available !== "boolean" || typeof b.updatable !== "boolean") return null;
	return { current: b.current, kind: b.kind, updatable: b.updatable, latest: text(b.latest), available: b.available,
		changelogUrl: text(b.changelogUrl), checkedAt: text(b.checkedAt), error: text(b.error) };
}
