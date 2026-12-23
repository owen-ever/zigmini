import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { hashSecret } from "./devices.ts";
import { isWindows } from "./runtime/platform.ts";

/**
 * The gateway serves the Android app it ships (plan Todo 20, improvement 88). The package carries
 * `assets/android/zigmini.apk` and `zigmini.apk.json` (`versionCode`, `versionName`, `sha256`); without both, or when the
 * file does not match its sha256, the feature is off. A download needs a link token: valid 10 minutes, usable many times
 * inside that time, kept only as a hash in memory (a restart ends every link).
 */
export const APK_DIR = join(import.meta.dir, "../assets/android");
export const APK_FILE = "zigmini.apk";
export const APK_MANIFEST = "zigmini.apk.json";
export const APK_PATH = "/app/zigmini.apk";
export const APP_DOWNLOAD_LINK_PATH = "/api/app/download-link";
export const APP_VERSION_PATH = "/api/app/version";
export const APK_LINK_TTL_MS = 10 * 60 * 1000;
/** Expired links are remembered this long so a late download answers 410 (expired) rather than 403 (unknown). */
export const EXPIRED_KEEP_MS = 24 * 60 * 60 * 1000;
export const APK_MIME = "application/vnd.android.package-archive";
export const INSTALL_HINT = "출처를 알 수 없는 앱 설치 허가가 필요합니다";

export interface ApkManifest {
	readonly versionCode: number;
	readonly versionName: string;
	readonly sha256: string;
}

export interface ApkInfo extends ApkManifest {
	readonly file: string;
	readonly size: number;
}

export type ApkOff = "missing" | "manifest_invalid" | "sha256_mismatch";

/** The manifest fields, or null: a positive integer code, a file-name-safe version name and a lowercase hex sha256. */
export function parseApkManifest(body: unknown): ApkManifest | null {
	if (typeof body !== "object" || body === null) return null;
	const { versionCode, versionName, sha256 } = body as Record<string, unknown>;
	if (typeof versionCode !== "number" || !Number.isSafeInteger(versionCode) || versionCode < 1) return null;
	if (typeof versionName !== "string" || !/^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/.test(versionName)) return null;
	if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256)) return null;
	return { versionCode, versionName, sha256 };
}

export function sha256File(file: string): string {
	return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/** Reads the shipped APK on every call; the file hash is computed once per file size and modification time. */
export class ApkSource {
	private hashed: { key: string; sha256: string } | null = null;

	constructor(private readonly dir: string, private readonly hash: (file: string) => string = sha256File) {}

	info(): ApkInfo | { readonly off: ApkOff } {
		const file = join(this.dir, APK_FILE);
		const manifestFile = join(this.dir, APK_MANIFEST);
		if (!existsSync(file) || !existsSync(manifestFile)) return { off: "missing" };
		let manifest: ApkManifest | null;
		try {
			manifest = parseApkManifest(JSON.parse(readFileSync(manifestFile, "utf8")));
		} catch {
			manifest = null;
		}
		if (manifest === null) return { off: "manifest_invalid" };
		const stat = statSync(file);
		const key = `${stat.size}:${stat.mtimeMs}`;
		if (this.hashed?.key !== key) this.hashed = { key, sha256: this.hash(file) };
		if (this.hashed.sha256 !== manifest.sha256) return { off: "sha256_mismatch" };
		return { ...manifest, file, size: stat.size };
	}
}

export type LinkCheck = "ok" | "missing" | "unknown" | "expired";

/** Download link tokens by hash. Each check of a valid token leaves it valid until it expires. */
export class DownloadLinks {
	private readonly expiries = new Map<string, number>();

	constructor(private readonly now: () => number, private readonly ttlMs: number = APK_LINK_TTL_MS) {}

	mint(): { readonly token: string; readonly expiresAt: number } {
		const now = this.now();
		for (const [hash, at] of this.expiries) if (now - at > EXPIRED_KEEP_MS) this.expiries.delete(hash);
		const token = randomBytes(32).toString("base64url");
		const expiresAt = now + this.ttlMs;
		this.expiries.set(hashSecret(token), expiresAt);
		return { token, expiresAt };
	}

	check(token: string | null): LinkCheck {
		if (token === null || token === "") return "missing";
		const expiresAt = this.expiries.get(hashSecret(token));
		if (expiresAt === undefined) return "unknown";
		return this.now() < expiresAt ? "ok" : "expired";
	}
}

export interface LinkDeps {
	readonly source: Pick<ApkSource, "info">;
	readonly links: Pick<DownloadLinks, "mint">;
	/** The address the phone reaches the app port at; null when unknown. */
	readonly baseUrl: () => string | null;
	/** The web port needs the full address for its QR; the app joins `path` to the address it already uses. */
	readonly requireUrl: boolean;
}

export function versionBody(info: ApkInfo | { readonly off: ApkOff }): Record<string, unknown> {
	if ("off" in info) return { available: false, reason: info.off };
	return { available: true, versionCode: info.versionCode, versionName: info.versionName, sha256: info.sha256, size: info.size };
}

/** `POST /api/app/download-link`: a new link token as `path` (and `url` when the address is known). */
export function createDownloadLink(req: Request, deps: LinkDeps, platform: string = process.platform): Response {
	if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
	const info = deps.source.info();
	if ("off" in info) return Response.json({ error: "apk_unavailable", reason: info.off }, { status: 404 });
	const base = deps.baseUrl();
	// `windows`: the page then says PC where its text says Mac.
	if (base === null && deps.requireUrl) return Response.json({ error: "access_url_unknown", ...(isWindows(platform) ? { windows: true } : {}) }, { status: 503 });
	const { token, expiresAt } = deps.links.mint();
	const path = `${APK_PATH}?t=${token}`;
	return Response.json({
		path, url: base === null ? null : `${base}${path}`, expiresAt: new Date(expiresAt).toISOString(),
		versionCode: info.versionCode, versionName: info.versionName, sha256: info.sha256,
	});
}

/** `GET /api/app/version` (credential needed): what the gateway serves, or why it serves nothing. */
export function appVersion(req: Request, source: Pick<ApkSource, "info">): Response {
	if (req.method !== "GET") return Response.json({ error: "method_not_allowed" }, { status: 405 });
	return Response.json(versionBody(source.info()));
}

/**
 * `GET /app/zigmini.apk?t=<token>` on the app port, the one path that needs no device credential and is open to a
 * browser (the phone's browser or download manager fetches it). No token or an unknown one: 403; an expired one: 410.
 */
export function serveApk(req: Request, url: URL, deps: { readonly source: Pick<ApkSource, "info">; readonly links: Pick<DownloadLinks, "check"> }): Response {
	if (req.method !== "GET" && req.method !== "HEAD") return Response.json({ error: "method_not_allowed" }, { status: 405 });
	const check = deps.links.check(url.searchParams.get("t"));
	if (check === "missing") return Response.json({ error: "token_required" }, { status: 403 });
	if (check === "unknown") return Response.json({ error: "invalid_token" }, { status: 403 });
	if (check === "expired") return Response.json({ error: "token_expired" }, { status: 410 });
	const info = deps.source.info();
	if ("off" in info) return Response.json({ error: "apk_unavailable", reason: info.off }, { status: 404 });
	return new Response(req.method === "HEAD" ? null : Bun.file(info.file), {
		headers: {
			"content-type": APK_MIME,
			"content-disposition": `attachment; filename="zigmini-${info.versionName}.apk"`,
			"content-length": String(info.size),
			"cache-control": "no-store",
		},
	});
}
