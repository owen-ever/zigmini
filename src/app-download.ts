import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { hashSecret } from "./devices.ts";
import { message } from "./cli/messages.ts";
import { type Language, serverLanguage } from "./server-text.ts";
import type { RefusalReason } from "../web/install-steps.js";

/**
 * The gateway serves the Android app it ships (plan Todo 20, improvement 88). The package carries
 * `assets/android/zigmini.apk` and `zigmini.apk.json` (`versionCode`, `versionName`, `sha256`); without both, or when the
 * file does not match its sha256, the feature is off. A download needs a link token: valid 10 minutes, usable many times
 * inside that time, kept only as a hash in memory (a restart ends every link).
 * Work 47ca2c5d: a phone that scans the download QR code first gets a page under the same token, with one button for the app and
 * the windows the phone shows during the installation. People who are not developers stopped at those windows.
 */
export const APK_DIR = join(import.meta.dir, "../assets/android");
export const APK_FILE = "zigmini.apk";
export const APK_MANIFEST = "zigmini.apk.json";
export const APK_PATH = "/app/zigmini.apk";
export const APK_PAGE_PATH = "/app/install";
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

/** Texts of the refusals (src/cli/messages.ts); `zigmini pair --apk` shows the same ones in its own language. */
export const RELEASE_PROBLEMS = {
	apk_release_missing: "apkReleaseMissing",
	apk_release_differs: "apkReleaseDiffers",
	apk_release_unreachable: "apkReleaseUnreachable",
} as const;
export type ReleaseProblem = keyof typeof RELEASE_PROBLEMS;
export type ReleaseAnswer = { readonly url: string } | { readonly error: ReleaseProblem };
export const RELEASE_TIMEOUT_MS = 10_000;

/** `<owner>/<name>` of package.json's `repository.url`. */
export function githubRepository(url: string): string {
	return new URL(url.replace(/^git\+/, "")).pathname.replace(/^\/|\.git$/g, "");
}

/**
 * With home Wi-Fi the phone's browser gets the app from the GitHub release: it does not know this computer's certificate, and the app
 * must not come over http. The address is given only after GitHub names the same file (its sha256) as the one in this package.
 */
export class GithubRelease {
	private matched: string | null = null;

	constructor(private readonly repository: string, private readonly fetcher: (url: string, init: RequestInit) => Promise<Response> = fetch) {}

	async find(info: ApkManifest): Promise<ReleaseAnswer> {
		const url = `https://github.com/${this.repository}/releases/download/v${info.versionName}/${APK_FILE}`;
		if (this.matched === `${url} ${info.sha256}`) return { url };
		let assets: { name?: unknown; digest?: unknown }[] | undefined;
		try {
			const answer = await this.fetcher(`https://api.github.com/repos/${this.repository}/releases/tags/v${info.versionName}`,
				{ headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(RELEASE_TIMEOUT_MS) });
			if (answer.status === 404) return { error: "apk_release_missing" };
			if (!answer.ok) return { error: "apk_release_unreachable" };
			assets = (await answer.json() as { assets?: typeof assets }).assets;
		} catch {
			return { error: "apk_release_unreachable" };
		}
		if (!Array.isArray(assets)) return { error: "apk_release_unreachable" };
		const asset = assets.find((a) => a.name === APK_FILE);
		if (asset === undefined) return { error: "apk_release_missing" };
		if (asset.digest !== `sha256:${info.sha256}`) return { error: "apk_release_differs" };
		this.matched = `${url} ${info.sha256}`;
		return { url };
	}
}

export interface LinkDeps {
	readonly source: Pick<ApkSource, "info">;
	readonly links: Pick<DownloadLinks, "mint">;
	/** The address the phone reaches the app port at; null when unknown. */
	readonly baseUrl: () => string | null;
	/** The web port needs the full address for its QR; the app joins `path` to the address it already uses. */
	readonly requireUrl: boolean;
	/** Set for a phone that uses the encrypted port: `url` is then the GitHub release and nothing else. */
	readonly release: Pick<GithubRelease, "find"> | null;
}

export function versionBody(info: ApkInfo | { readonly off: ApkOff }): Record<string, unknown> {
	if ("off" in info) return { available: false, reason: info.off };
	return { available: true, versionCode: info.versionCode, versionName: info.versionName, sha256: info.sha256, size: info.size };
}

/**
 * `POST /api/app/download-link`. On this gateway's own address: a new link token as `path`, which the app of an own domain or Tailscale joins to
 * the address it uses, and as `url` when the address is known. `page` is the page of that token, which the QR code of the web shows to a
 * phone's camera; `url` stays the app itself for `zigmini pair --apk`. With the encrypted port: the GitHub release as `url`, and no `path`.
 */
export async function createDownloadLink(req: Request, deps: LinkDeps): Promise<Response> {
	if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
	const info = deps.source.info();
	if ("off" in info) return Response.json({ error: "apk_unavailable", reason: info.off }, { status: 404 });
	const found = deps.release === null ? null : await deps.release.find(info);
	if (found !== null && "error" in found) {
		return Response.json({ error: found.error, message: message(serverLanguage(), RELEASE_PROBLEMS[found.error]) }, { status: 503 });
	}
	const base = deps.baseUrl();
	if (found === null && base === null && deps.requireUrl) return Response.json({ error: "access_url_unknown" }, { status: 503 });
	const { token, expiresAt } = deps.links.mint();
	const path = `${APK_PATH}?t=${token}`;
	const own = { path, url: base === null ? null : `${base}${path}`, page: base === null ? null : `${base}${APK_PAGE_PATH}?t=${token}` };
	return Response.json({
		...(found === null ? own : { url: found.url }), expiresAt: new Date(expiresAt).toISOString(),
		versionCode: info.versionCode, versionName: info.versionName, sha256: info.sha256,
	});
}

/** `GET /api/app/version` (credential needed): what the gateway serves, or why it serves nothing. */
export function appVersion(req: Request, source: Pick<ApkSource, "info">): Response {
	if (req.method !== "GET") return Response.json({ error: "method_not_allowed" }, { status: 405 });
	return Response.json(versionBody(source.info()));
}

export interface ServeDeps {
	readonly source: Pick<ApkSource, "info">;
	readonly links: Pick<DownloadLinks, "check">;
}

type Refused = { readonly status: 405; readonly error: "method_not_allowed" } | { readonly status: 403; readonly error: "token_required" | "invalid_token" }
	| { readonly status: 410; readonly error: "token_expired" } | { readonly status: 404; readonly error: "apk_unavailable"; readonly reason: ApkOff };

/** What the app and its page ask of a request alike: GET or HEAD, a link token that is known and not over, and an app to give. */
function admit(req: Request, url: URL, deps: ServeDeps): ApkInfo | Refused {
	if (req.method !== "GET" && req.method !== "HEAD") return { status: 405, error: "method_not_allowed" };
	const check = deps.links.check(url.searchParams.get("t"));
	if (check === "missing") return { status: 403, error: "token_required" };
	if (check === "unknown") return { status: 403, error: "invalid_token" };
	if (check === "expired") return { status: 410, error: "token_expired" };
	const info = deps.source.info();
	return "off" in info ? { status: 404, error: "apk_unavailable", reason: info.off } : info;
}

function refusal({ status, ...body }: Refused): Response {
	return Response.json(body, { status });
}

/**
 * `GET /app/zigmini.apk?t=<token>` on the app port. It and its page (`serveApkPage`) are the paths that need no device credential and
 * are open to a browser (the phone's browser or download manager fetches it). No token or an unknown one: 403; an expired one: 410.
 */
export function serveApk(req: Request, url: URL, deps: ServeDeps): Response {
	const info = admit(req, url, deps);
	if ("error" in info) return refusal(info);
	return new Response(req.method === "HEAD" ? null : Bun.file(info.file), {
		headers: {
			"content-type": APK_MIME,
			"content-disposition": `attachment; filename="zigmini-${info.versionName}.apk"`,
			"content-length": String(info.size),
			"cache-control": "no-store",
		},
	});
}

/** The language of the phone's page: the first of the phone's own languages that zigmini writes, else the gateway's. */
export function pageLanguage(accept: string | null, fallback: Language): Language {
	for (const range of (accept ?? "").split(",")) {
		const tag = range.split(/[-;]/)[0]!.trim().toLowerCase();
		if (tag === "ko" || tag === "en") return tag;
	}
	return fallback;
}

/**
 * The names of the web's sheets (`sheets`: theme.css, icons.css and font.css) that `css` uses, with their values: the light one, and the
 * dark one for a phone in its dark scheme. The page has no other sheet, and a phone's browser that does not know light-dark() would show
 * no colours.
 */
export function pageTokens(sheets: string, css: string): string {
	// A name keeps its first value: the page's own, before the ones a button or the low-spec switch gives it.
	const given = new Map<string, string>();
	for (const [, name, value] of sheets.matchAll(/^\t(--[\w-]+): (.+);$/gm)) if (!given.has(name!)) given.set(name!, value!);
	const names = new Map<string, string>();
	/** What a text asks for, and what those values ask for in turn: the font of the page names the default font. */
	const take = (text: string): void => {
		for (const [, name] of text.matchAll(/var\((--[\w-]+)/g)) {
			const value = given.get(name!);
			if (value === undefined || names.has(name!)) continue;
			names.set(name!, value);
			take(value);
		}
	};
	take(css);
	const side = (value: string, dark: boolean) => value.replace(/light-dark\(((?:[^()]|\([^()]*\))*)\)/g, (_all, both: string) => both.split(/,(?![^(]*\))/)[dark ? 1 : 0]!.trim());
	const block = (dark: boolean) => [...names].filter(([, value]) => !dark || value.includes("light-dark(")).map(([name, value]) => `${name}:${side(value, dark)}`).join(";");
	return `:root{color-scheme:light dark;${block(false)}}@media (prefers-color-scheme:dark){:root{${block(true)}}}`;
}

const WEB_DIR = join(import.meta.dir, "../web");
let sheet: { readonly css: string; readonly icon: string } | null = null;

/** What the page carries inside itself, read once: the sheet of the steps with the values of its names, and the app's icon. */
function pageSheet(): { readonly css: string; readonly icon: string } {
	if (sheet !== null) return sheet;
	const read = (name: string) => readFileSync(join(WEB_DIR, name), "utf8");
	const steps = read("install-steps.css");
	sheet = { css: pageTokens(["theme.css", "icons.css", "font.css"].map(read).join("\n"), steps) + steps, icon: `data:image/svg+xml;base64,${Buffer.from(read("zigmini-tab.svg")).toString("base64")}` };
	return sheet;
}

/** No script runs, nothing comes from another address, and no other site learns the page's address, which carries the link token. */
const PAGE_HEADERS = {
	"content-type": "text/html; charset=utf-8",
	"cache-control": "no-store",
	"referrer-policy": "no-referrer",
	"content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'",
	"x-content-type-options": "nosniff",
} as const;
const PAGE_REASONS: Readonly<Record<Exclude<Refused["error"], "method_not_allowed">, RefusalReason>> = {
	token_required: "invalid", invalid_token: "invalid", token_expired: "expired", apk_unavailable: "unavailable",
};

/**
 * `GET /app/install?t=<token>` on the app port: the page the download QR code opens in a phone's browser, under the token and the rules of
 * the app itself (`admit`). It is one document with its sheet and its icon inside, it sets no cookie, and its one button leads to the app
 * under the same token. A link that gives no app answers with the same status as the app would, and with a page that says what to do.
 * The page's module is loaded with the first page, not with this file: the commands load this file too, also from a generation snapshot,
 * which has no web/ (src/runtime/generations.ts).
 */
export async function serveApkPage(req: Request, url: URL, deps: ServeDeps): Promise<Response> {
	const admitted = admit(req, url, deps);
	if ("error" in admitted && admitted.error === "method_not_allowed") return refusal(admitted);
	const { installPage, refusalPage, toHtml, wordsIn } = await import("../web/install-steps.js");
	const lang = pageLanguage(req.headers.get("accept-language"), serverLanguage());
	const words = wordsIn(lang);
	const { css, icon } = pageSheet();
	// The app stands beside its page in the address, so the button works behind any address that leads to this gateway.
	const href = `${APK_PATH.slice(APK_PATH.lastIndexOf("/") + 1)}?t=${encodeURIComponent(url.searchParams.get("t") ?? "")}`;
	const main = "error" in admitted ? refusalPage(words, { icon, reason: PAGE_REASONS[admitted.error] }) : installPage(words, { icon, version: admitted.versionName, href });
	const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
		+ `<title>${toHtml(words.say("installPage.title"))}</title><style>${css}</style></head><body class="install-sheet">${toHtml(main)}</body></html>`;
	return new Response(req.method === "HEAD" ? null : html, { status: "error" in admitted ? admitted.status : 200, headers: PAGE_HEADERS });
}
