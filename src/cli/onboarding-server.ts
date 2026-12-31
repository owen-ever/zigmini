import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { acceptConsent, CONSENT_WORD, type ConsentContext } from "../consent/consent.ts";
import type { EnginePhase } from "../engine/install.ts";
import { macOnly } from "../owner-guard.ts";
import { fromOtherSite, ownFramesOnly } from "../page-origin.ts";
import { isLanguage, type Language, localize } from "./messages.ts";

/**
 * Plan web-onboarding-login todo 6: the setup page `zigmini setup` opens instead of asking in the terminal. It serves
 * web/onboarding-bootstrap/ (and the default font of web/) on 127.0.0.1 with a free port (never the gateway's web port) and takes the language, the
 * permission consent (`동의`, the same record `zigmini consent` writes), the engine license and the engine install with
 * progress; the start step runs the rest of setup in the CLI. Nothing is written under the install home before the consent
 * (G1); the one-setup-at-a-time lock lives in the OS temp folder. Access: the opened URL carries a one-time token that is
 * exchanged for an HttpOnly SameSite=Strict cookie `zgw_setup`. Every request passes macOnly (loopback Host, no proxy header)
 * and the page's own owner proof: Host and Origin exactly this port, Sec-Fetch-Site same-origin (none for a typed or `open`ed
 * page), the cookie, and on /api/ the custom header.
 */

export const SETUP_COOKIE = "zgw_setup";
export const SETUP_HEADER = "x-zigmini-setup";
const WEB_DIR = join(import.meta.dir, "../../web");
const PAGE_DIR = join(WEB_DIR, "onboarding-bootstrap");
/** The default font is the web page's own copy, under the same paths. */
const FONT_CSS = "/vendor/pretendard-1.3.9/pretendardvariable.css";
const FONT_FILE = "/vendor/pretendard-1.3.9/woff2/PretendardVariable.woff2";
const ASSETS: Readonly<Record<string, { readonly file: string; readonly type: string }>> = {
	"/": { file: join(PAGE_DIR, "index.html"), type: "text/html; charset=utf-8" },
	"/app.js": { file: join(PAGE_DIR, "app.js"), type: "text/javascript; charset=utf-8" },
	"/style.css": { file: join(PAGE_DIR, "style.css"), type: "text/css; charset=utf-8" },
	// The page wears the web app's own colours, shapes, icons, logo and step list, so the installer and the setup steps of /setup read as one flow.
	"/theme.css": { file: join(WEB_DIR, "theme.css"), type: "text/css; charset=utf-8" },
	"/icons.css": { file: join(WEB_DIR, "icons.css"), type: "text/css; charset=utf-8" },
	"/logo.css": { file: join(WEB_DIR, "logo.css"), type: "text/css; charset=utf-8" },
	"/setup-steps.css": { file: join(WEB_DIR, "setup-steps.css"), type: "text/css; charset=utf-8" },
	"/autocopy.js": { file: join(WEB_DIR, "autocopy.js"), type: "text/javascript; charset=utf-8" },
	"/i18n/autocopy.js": { file: join(WEB_DIR, "i18n/autocopy.js"), type: "text/javascript; charset=utf-8" },
	"/logo.js": { file: join(WEB_DIR, "logo.js"), type: "text/javascript; charset=utf-8" },
	"/logo-bi.js": { file: join(WEB_DIR, "logo-bi.js"), type: "text/javascript; charset=utf-8" },
	"/zig.js": { file: join(WEB_DIR, "zig.js"), type: "text/javascript; charset=utf-8" },
	"/font.css": { file: join(WEB_DIR, "font.css"), type: "text/css; charset=utf-8" },
	"/zigmini-tab.svg": { file: join(WEB_DIR, "zigmini-tab.svg"), type: "image/svg+xml" },
	[FONT_CSS]: { file: join(WEB_DIR, FONT_CSS), type: "text/css; charset=utf-8" },
	[FONT_FILE]: { file: join(WEB_DIR, FONT_FILE), type: "font/woff2" },
};
const NO_STORE = { "Cache-Control": "no-store" };

export type SetupStep = "language" | "consent" | "license" | "install" | "start" | "starting" | "done" | "stopped";
export type DoneStep = "consent" | "license" | "engine";

/** `lang` is the page's language at the end, so the terminal's last lines match what the person chose on the page. */
export type OnboardingOutcome =
	| { readonly kind: "finished"; readonly code: number; readonly lang: Language }
	| { readonly kind: "declined"; readonly lang: Language }
	| { readonly kind: "license_declined"; readonly lang: Language }
	| { readonly kind: "stopped"; readonly done: readonly DoneStep[]; readonly lang: Language };

export interface InstallRequest {
	readonly acceptLicense: boolean;
	readonly onPhase: (phase: EnginePhase) => void;
	readonly signal: AbortSignal;
}

export interface OnboardingSpec {
	readonly home: string;
	readonly lang: Language;
	/** Null when no consent step is shown: a checkout install (startRefusal is null) or a valid record. */
	readonly consent: ConsentContext | null;
	readonly licenseNeeded: boolean;
	readonly licenseSummary: (lang: Language) => string;
	readonly licenseText: () => string;
	readonly install: (request: InstallRequest) => Promise<string>;
	readonly finish: (lang: Language) => Promise<number>;
	readonly webUrl: string;
	/** Improvement 700: the last step names Windows' own start at sign-in instead of launchd. */
	readonly windows?: boolean;
	readonly randomToken: () => string;
	readonly lock: { readonly dir: string; readonly pid: number; readonly alive: (pid: number) => boolean };
}

export interface Onboarding {
	readonly url: string;
	readonly port: number;
	readonly outcome: Promise<OnboardingOutcome>;
	readonly handle: (req: Request) => Promise<Response>;
	/** SIGINT/SIGTERM: stops the install, removes its leftovers and ends with a "stopped" outcome. */
	stop(): Promise<void>;
	close(): Promise<void>;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export function setupLockFile(dir: string, home: string): string {
	return join(dir, `zigmini-setup-${sha256(resolve(home)).slice(0, 16)}.pid`);
}

/** The pid in a lock file; null for a missing lock or one that holds no pid. */
function lockHolder(file: string): number | null {
	let text = "";
	try {
		text = readFileSync(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
	const pid = Number(text.trim());
	return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
}

export function pidAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

/**
 * One setup page per install home: the lock file holds this pid. A lock whose process is gone (or that cannot be read) is
 * removed and taken again; another setup that takes it in between is then the live holder on the next pass.
 */
export function acquireSetupLock(dir: string, home: string, pid: number, alive: (pid: number) => boolean): { readonly release: () => void } | { readonly holder: number } {
	const file = setupLockFile(dir, home);
	for (;;) {
		try {
			writeFileSync(file, `${pid}\n`, { flag: "wx", mode: 0o600 });
			return { release: () => { if (lockHolder(file) === pid) rmSync(file); } };
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		}
		const holder = lockHolder(file);
		if (holder !== null && alive(holder)) return { holder };
		rmSync(file, { force: true });
	}
}

export function removeInstallLeftovers(home: string): void {
	const dir = join(home, "omo");
	if (!existsSync(dir)) return;
	for (const name of readdirSync(dir)) if (name.startsWith(".smoke-") || name.includes("-install-")) rmSync(join(dir, name), { recursive: true });
}

function refuse(code: string, status = 403): Response {
	return Response.json({ ok: false, code }, { status, headers: NO_STORE });
}

function cookieValue(headers: Headers): string | null {
	for (const part of (headers.get("cookie") ?? "").split(";")) {
		const at = part.indexOf("=");
		if (at > 0 && part.slice(0, at).trim() === SETUP_COOKIE) return part.slice(at + 1).trim();
	}
	return null;
}

function sameSecret(given: string, expected: string): boolean {
	const a = Buffer.from(sha256(given));
	const b = Buffer.from(sha256(expected));
	return timingSafeEqual(a, b);
}

async function body(req: Request): Promise<Record<string, unknown>> {
	const value: unknown = await req.json().catch(() => null);
	return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}

export function startOnboarding(spec: OnboardingSpec): Onboarding | { readonly busy: number } {
	const lock = acquireSetupLock(spec.lock.dir, spec.home, spec.lock.pid, spec.lock.alive);
	if ("holder" in lock) return { busy: lock.holder };
	let token: string | null = spec.randomToken();
	let session: string | null = null;
	let lang = spec.lang;
	let languageChosen = false;
	let consented = spec.consent === null;
	let licensed = !spec.licenseNeeded;
	let installed = false;
	let installing: Promise<void> | null = null;
	let phase: EnginePhase | null = null;
	let error: string | null = null;
	let ended = false;
	let starting = false;
	const done: DoneStep[] = [];
	const controller = new AbortController();
	const result = Promise.withResolvers<OnboardingOutcome>();
	const end = (outcome: OnboardingOutcome) => {
		ended = true;
		result.resolve(outcome);
	};

	const step = (): SetupStep => {
		if (ended) return starting ? "done" : "stopped";
		if (!languageChosen) return "language";
		if (!consented) return "consent";
		if (!licensed) return "license";
		if (!installed) return "install";
		return starting ? "starting" : "start";
	};

	const state = () => ({
		step: step(), lang, phase, error, installing: installing !== null,
		consent: spec.consent === null ? null : { version: spec.consent.notice().version, text: localize(spec.consent.notice().text, lang), word: CONSENT_WORD },
		license: spec.licenseNeeded ? { summary: spec.licenseSummary(lang) } : null,
		...(spec.windows ? { windows: true } : {}),
	});

	let port = 0;
	const origins = () => [`http://127.0.0.1:${port}`, `http://localhost:${port}`];

	/** The page's owner proof; `page` is a top-level page load, which may come from a typed address or `open` (Sec-Fetch-Site none). */
	const ownerRefusal = (req: Request, kind: "token" | "page" | "api"): Response | null => {
		if (!origins().some((origin) => req.headers.get("host") === origin.slice("http://".length))) return refuse("forbidden_host");
		if (fromOtherSite(req.headers) && !(kind !== "api" && req.headers.get("sec-fetch-site") === "none")) return refuse("forbidden_site");
		const origin = req.headers.get("origin");
		if (origin !== null && !origins().includes(origin)) return refuse("forbidden_origin");
		if (kind === "token") return null;
		const cookie = cookieValue(req.headers);
		if (session === null || cookie === null || !sameSecret(cookie, session)) return refuse("setup_session_required");
		if (kind === "api" && req.headers.get(SETUP_HEADER) !== "1") return refuse("custom_header_required");
		return null;
	};

	const runInstall = () => {
		error = null;
		installing = spec.install({ acceptLicense: licensed && spec.licenseNeeded, onPhase: (next) => { phase = next; }, signal: controller.signal }).then(() => {
			installed = true;
			done.push("engine");
		}, (failure: unknown) => {
			phase = null;
			error = localize(failure instanceof Error ? failure.message : String(failure), lang);
		}).finally(() => { installing = null; });
	};

	const api = async (req: Request, path: string): Promise<Response> => {
		if (req.method === "GET" && path === "/api/setup/state") return Response.json(state(), { headers: NO_STORE });
		if (req.method !== "POST") return refuse("not_found", 404);
		if (ended) return refuse("setup_ended", 409);
		const input = await body(req);
		if (path === "/api/setup/language") {
			if (!isLanguage(input.lang)) return refuse("language_invalid", 400);
			lang = input.lang;
			languageChosen = true;
			return Response.json(state(), { headers: NO_STORE });
		}
		if (!languageChosen) return refuse("language_required", 409);
		if (path === "/api/setup/consent") {
			if (spec.consent === null || consented) return refuse("consent_not_needed", 409);
			if (typeof input.answer !== "string" || input.answer.normalize("NFC") !== CONSENT_WORD) {
				end({ kind: "declined", lang });
				return Response.json({ ok: false, code: "declined" }, { headers: NO_STORE });
			}
			acceptConsent(spec.consent);
			consented = true;
			done.push("consent");
			return Response.json(state(), { headers: NO_STORE });
		}
		if (!consented) return refuse("consent_required", 409);
		if (path === "/api/setup/license") {
			if (licensed) return refuse("license_not_needed", 409);
			if (input.accept !== true) {
				end({ kind: "license_declined", lang });
				return Response.json({ ok: false, code: "license_declined" }, { headers: NO_STORE });
			}
			licensed = true;
			done.push("license");
			return Response.json(state(), { headers: NO_STORE });
		}
		if (!licensed) return refuse("license_required", 409);
		if (path === "/api/setup/install") {
			if (installed || installing !== null) return refuse("install_not_needed", 409);
			runInstall();
			return Response.json(state(), { status: 202, headers: NO_STORE });
		}
		if (path === "/api/setup/start") {
			if (!installed || starting) return refuse("install_required", 409);
			starting = true;
			const code = await spec.finish(lang);
			end({ kind: "finished", code, lang });
			return Response.json({ ok: code === 0, code, url: spec.webUrl }, { headers: NO_STORE });
		}
		return refuse("not_found", 404);
	};

	const answer = async (req: Request): Promise<Response> => {
		// macOnly (todo 3) refuses a non-loopback Host and proxied requests; the page's owner proof follows for every request.
		const mac = await macOnly(req, true, { ownerRefusal: () => null });
		if (mac !== null) return mac;
		const url = new URL(req.url);
		if (url.pathname === "/start") {
			const denied = ownerRefusal(req, "token");
			if (denied !== null) return denied;
			const given = url.searchParams.get("token");
			if (req.method !== "GET" || token === null || given === null || !sameSecret(given, token)) return refuse("setup_token_invalid");
			token = null;
			session = randomBytes(32).toString("hex");
			return new Response(null, { status: 303, headers: { ...NO_STORE, Location: "/", "Set-Cookie": `${SETUP_COOKIE}=${session}; Path=/; HttpOnly; SameSite=Strict` } });
		}
		const kind = url.pathname.startsWith("/api/") ? "api" : "page";
		const denied = ownerRefusal(req, kind);
		if (denied !== null) return denied;
		if (kind === "api") return await api(req, url.pathname);
		if (req.method === "GET" && url.pathname === "/license") return new Response(spec.licenseText(), { headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });
		const asset = req.method === "GET" ? ASSETS[url.pathname] : undefined;
		if (asset === undefined) return refuse("not_found", 404);
		return new Response(Bun.file(asset.file), { headers: { ...NO_STORE, "Content-Type": asset.type } });
	};

	const handle = async (req: Request): Promise<Response> => ownFramesOnly(await answer(req));
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: handle });
	port = server.port ?? 0;
	return {
		url: `http://127.0.0.1:${port}/start?token=${token}`,
		port,
		outcome: result.promise,
		handle,
		async stop() {
			if (ended) return;
			ended = true;
			controller.abort(new Error("setup_stopped"));
			await installing;
			removeInstallLeftovers(spec.home);
			result.resolve({ kind: "stopped", done: [...done], lang });
		},
		async close() {
			await server.stop();
			lock.release();
		},
	};
}
