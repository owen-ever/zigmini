import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { acceptConsent, CONSENT_WORD, type ConsentContext } from "../consent/consent.ts";
import type { EnginePhase } from "../engine/install.ts";
import { removeLeftovers } from "../engine/install-folder.ts";
import { localRequest } from "../local-request.ts";
import { macOnly } from "../owner-guard.ts";
import { fromOtherSite, ownFramesOnly } from "../page-origin.ts";
import { isLanguage, type Language, localize } from "./messages.ts";
import { problemOf } from "./setup-problem.ts";

/**
 * Plan web-onboarding-login todo 6: the setup page `zigmini setup` opens instead of asking in the terminal. It serves
 * web/onboarding-bootstrap/ (and the default font of web/) on 127.0.0.1 with a free port (never the gateway's web port) and takes the language, the
 * permission consent (`동의`, the same record `zigmini consent` writes), the engine license and the engine install with
 * progress; the start step runs the rest of setup in the CLI. Nothing is written under the install home before the consent
 * (G1); the one-setup-at-a-time lock lives in the OS temp folder. Access: the opened URL carries a one-time token that is
 * exchanged for an HttpOnly SameSite=Strict cookie `zgw_setup`. Every request passes macOnly (loopback Host, no proxy header)
 * and the page's own owner proof: Host and Origin exactly this port, Sec-Fetch-Site same-origin (none for a typed or `open`ed
 * page), the cookie, and on /api/ the custom header.
 *
 * Improvement 1026: the page lives in a process of its own (setup-window.ts), so it goes on when the window that started it is closed.
 * The lock file then also holds the page's port and a key, with which a setup that is started again gets a new one-time address of the
 * same page or stops it. What the person has answered is saved at once, so a setup after a restart of the computer goes on behind it.
 */

export const SETUP_COOKIE = "zgw_setup";
export const SETUP_HEADER = "x-zigmini-setup";
export const SETUP_KEY_HEADER = "x-zigmini-setup-key";
/** A page that nobody has looked at for this long ends by itself. An open tab asks for the state every POLL of app.js, so this is a closed one. */
export const IDLE_MS = 60 * 60_000;
const ASK_MS = 10_000;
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
	// The guide that says at every state whether to press, to wait, or that it is done, with the spotlight it draws and its texts.
	"/setup-guide.css": { file: join(WEB_DIR, "setup-guide.css"), type: "text/css; charset=utf-8" },
	"/setup-guide.js": { file: join(WEB_DIR, "setup-guide.js"), type: "text/javascript; charset=utf-8" },
	"/spotlight.js": { file: join(WEB_DIR, "spotlight.js"), type: "text/javascript; charset=utf-8" },
	"/i18n/setup-guide.js": { file: join(WEB_DIR, "i18n/setup-guide.js"), type: "text/javascript; charset=utf-8" },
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

/** Git comes before the engine, on a computer that has none (src/engine/own-git.ts). */
export type SetupPhase = "git" | EnginePhase;

export interface InstallRequest {
	readonly acceptLicense: boolean;
	readonly onPhase: (phase: SetupPhase) => void;
	readonly signal: AbortSignal;
}

export interface OnboardingSpec {
	readonly home: string;
	readonly lang: Language;
	/** Null when no consent step is shown: a checkout install (startRefusal is null) or a valid record. */
	readonly consent: ConsentContext | null;
	readonly licenseNeeded: boolean;
	/** An earlier setup has saved the language, so the page does not ask again. */
	readonly languageKnown: boolean;
	/** Called only after the consent, because nothing is written before it. */
	readonly saveLanguage: (lang: Language) => void;
	readonly saveLicense: () => void;
	readonly licenseSummary: (lang: Language) => string;
	readonly licenseText: () => string;
	readonly install: (request: InstallRequest) => Promise<string>;
	readonly finish: (lang: Language) => Promise<number>;
	readonly webUrl: string;
	/** Improvement 700: the last step names Windows' own start at sign-in instead of launchd. */
	readonly windows?: boolean;
	/** This setup brings Git, so the page lists that phase too. */
	readonly git?: boolean;
	readonly randomToken: () => string;
	readonly lock: { readonly dir: string; readonly pid: number; readonly alive: (pid: number) => boolean };
	/** Calls `expired` after `ms` unless the returned function is called before. */
	readonly watch?: (expired: () => void, ms: number) => () => void;
}

/** A setup page that runs, as its lock file tells it. */
export interface RunningPage { readonly pid: number; readonly port: number; readonly key: string }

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

/** A lock file holds the pid and, once the page is up, its port and key. `pid` is null for a missing lock or one that holds no pid. */
function readLock(file: string): { readonly pid: number | null; readonly port: number; readonly key: string } {
	let text = "";
	try {
		text = readFileSync(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
	const [pid, port, key = ""] = text.trim().split(" ");
	const holder = Number(pid);
	return { pid: Number.isSafeInteger(holder) && holder > 0 ? holder : null, port: Number(port), key };
}

/** The page of this install home that runs now, or null: none does, or it is not up yet. */
export function runningPage(dir: string, home: string, alive: (pid: number) => boolean): RunningPage | null {
	const { pid, port, key } = readLock(setupLockFile(dir, home));
	return pid !== null && key !== "" && alive(pid) ? { pid, port, key } : null;
}

/** Asks a running page for a new one-time address, or to stop. Null when it does not answer or has ended. */
export async function askPage(page: RunningPage, action: "reopen" | "stop"): Promise<string | null> {
	try {
		const response = await localRequest(`http://127.0.0.1:${page.port}/${action}`, { method: "POST", headers: { [SETUP_KEY_HEADER]: page.key }, signal: AbortSignal.timeout(ASK_MS) });
		const { url } = await response.json() as { readonly url?: unknown };
		return response.ok && typeof url === "string" ? url : null;
	} catch {
		return null;
	}
}

/**
 * One setup page per install home: the lock file holds this pid. A lock whose process is gone (or that cannot be read) is
 * removed and taken again; another setup that takes it in between is then the live holder on the next pass.
 */
export function acquireSetupLock(dir: string, home: string, pid: number, alive: (pid: number) => boolean):
	{ readonly release: () => void; readonly announce: (port: number, key: string) => void } | { readonly holder: number } {
	const file = setupLockFile(dir, home);
	for (;;) {
		try {
			writeFileSync(file, `${pid}\n`, { flag: "wx", mode: 0o600 });
			return {
				release: () => { if (readLock(file).pid === pid) rmSync(file); },
				announce: (port, key) => writeFileSync(file, `${pid} ${port} ${key}\n`, { mode: 0o600 }),
			};
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		}
		const holder = readLock(file).pid;
		if (holder !== null && alive(holder)) return { holder };
		rmSync(file, { force: true });
	}
}

export async function removeInstallLeftovers(home: string): Promise<void> {
	const dir = join(home, "omo");
	if (!existsSync(dir)) return;
	for (const name of readdirSync(dir)) if (name.startsWith(".smoke-")) rmSync(join(dir, name), { recursive: true });
	await removeLeftovers(dir);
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

function timer(expired: () => void, ms: number): () => void {
	const id = setTimeout(expired, ms);
	return () => clearTimeout(id);
}

async function body(req: Request): Promise<Record<string, unknown>> {
	const value: unknown = await req.json().catch(() => null);
	return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}

export function startOnboarding(spec: OnboardingSpec): Onboarding | { readonly busy: number } {
	const lock = acquireSetupLock(spec.lock.dir, spec.home, spec.lock.pid, spec.lock.alive);
	if ("holder" in lock) return { busy: lock.holder };
	let token: string | null = spec.randomToken();
	const key = randomBytes(32).toString("hex");
	let session: string | null = null;
	let lang = spec.lang;
	let languageChosen = spec.languageKnown;
	let consented = spec.consent === null;
	let licensed = !spec.licenseNeeded;
	let installed = false;
	let installing: Promise<void> | null = null;
	let phase: SetupPhase | null = null;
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
		step: step(), lang, phase, error, problem: error === null ? null : problemOf(error), installing: installing !== null,
		consent: spec.consent === null ? null : { version: spec.consent.notice().version, text: localize(spec.consent.notice().text, lang), word: CONSENT_WORD },
		license: spec.licenseNeeded ? { summary: spec.licenseSummary(lang) } : null,
		...(spec.windows ? { windows: true } : {}),
		...(spec.git ? { git: true } : {}),
		url: spec.webUrl,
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
			if (consented) spec.saveLanguage(lang);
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
			spec.saveLanguage(lang);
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
			spec.saveLicense();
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
			// The page stays for another try; what was wrong is in the output of `finish`.
			if (code !== 0 && !ended) starting = false;
			else end({ kind: "finished", code, lang });
			return Response.json({ ok: code === 0, code, url: spec.webUrl }, { headers: NO_STORE });
		}
		return refuse("not_found", 404);
	};

	const address = (oneTime: string) => `http://127.0.0.1:${port}/start?token=${oneTime}`;

	const stop = async (): Promise<void> => {
		if (ended) return;
		ended = true;
		controller.abort(new Error("setup_stopped"));
		await installing;
		await removeInstallLeftovers(spec.home);
		result.resolve({ kind: "stopped", done: [...done], lang });
	};

	/** The setup that is started again while this page runs: no cookie, but the key of the lock file, which only this account can read. */
	const keyed = (req: Request, path: string): Response => {
		const denied = ownerRefusal(req, "token");
		if (denied !== null) return denied;
		if (req.method !== "POST" || !sameSecret(req.headers.get(SETUP_KEY_HEADER) ?? "", key)) return refuse("setup_key_invalid");
		if (ended) return refuse("setup_ended", 409);
		if (path === "/reopen") token = spec.randomToken();
		else void stop();
		return Response.json({ ok: true, url: address(token ?? "") }, { headers: NO_STORE });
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
			// One session for all tabs, so a page that is opened again does not end the tab that is open already.
			session ??= randomBytes(32).toString("hex");
			return new Response(null, { status: 303, headers: { ...NO_STORE, Location: "/", "Set-Cookie": `${SETUP_COOKIE}=${session}; Path=/; HttpOnly; SameSite=Strict` } });
		}
		if (url.pathname === "/reopen" || url.pathname === "/stop") return keyed(req, url.pathname);
		const kind = url.pathname.startsWith("/api/") ? "api" : "page";
		const denied = ownerRefusal(req, kind);
		if (denied !== null) return denied;
		if (kind === "api") return await api(req, url.pathname);
		if (req.method === "GET" && url.pathname === "/license") return new Response(spec.licenseText(), { headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" } });
		const asset = req.method === "GET" ? ASSETS[url.pathname] : undefined;
		if (asset === undefined) return refuse("not_found", 404);
		return new Response(Bun.file(asset.file), { headers: { ...NO_STORE, "Content-Type": asset.type } });
	};

	const watch = spec.watch ?? timer;
	let unwatch = () => {};
	const seen = () => {
		unwatch();
		unwatch = watch(() => {
			if (installing !== null || starting) seen();
			else void stop();
		}, IDLE_MS);
	};

	const handle = async (req: Request): Promise<Response> => {
		seen();
		return ownFramesOnly(await answer(req));
	};
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: handle });
	port = server.port ?? 0;
	lock.announce(port, key);
	seen();
	return {
		url: address(token),
		port,
		outcome: result.promise,
		handle,
		stop,
		async close() {
			unwatch();
			await server.stop();
			lock.release();
		},
	};
}
