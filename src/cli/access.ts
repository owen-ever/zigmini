import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { APP_IDENTITY_FILE, AppIdentityError, readAppIdentity, trustOnly } from "../app-tls.ts";
import { isPrivateIPv4, type Network } from "../enroll.ts";
import { encryptedUrl, enrollsEncrypted, phoneUrl } from "../phone-ports.ts";
import { type Env, runtimePaths } from "../runtime/paths.ts";
import { ConfigEnvError, parseConfigEnv } from "./launchd.ts";
import { type Language, message, resolveLanguage } from "./messages.ts";

/**
 * External access choice (plan Todo 27). Setup and the web 설정 panel pick how the phone reaches the app port:
 * (a) Tailscale, (c1) home Wi-Fi only, (c2) the owner's own HTTPS domain behind a reverse proxy. The result is
 * `<home>/access.json`, which `accessUrl()` (src/enroll.ts) puts into the enrollment and download QR codes.
 * Nothing here changes Tailscale, router or proxy settings; it only reads them and prints guidance.
 */

export const ACCESS_CHOICES = ["tailscale", "lan", "domain"] as const;
export type AccessChoice = (typeof ACCESS_CHOICES)[number];
export const ACCESS_FILE = "access.json";
export const ACCESS_PATH = "/api/access";
export const PING_TIMEOUT_MS = 5000;

export interface AccessRecord { readonly choice: AccessChoice; readonly url: string }

/** `tailscale status --json` run result; null when no tailscale CLI was found. */
export type TailscaleRun = { readonly code: number; readonly stdout: string } | null;

export interface ResolveDeps {
	readonly network: Network;
	readonly tailscale: () => TailscaleRun;
}

export type Resolved = { readonly ok: true; readonly record: AccessRecord } | { readonly ok: false; readonly message: string };

export const TAILSCALE_GUIDE = message("ko", "tailscaleGuide");

export function isAccessChoice(value: unknown): value is AccessChoice {
	return (ACCESS_CHOICES as readonly unknown[]).includes(value);
}

/** The owner's domain: only `https://host[:port]` with no path, query, fragment or user info (89 security note 3: TLS required). */
export function parseDomain(text: string, lang: Language = "ko"): { readonly url: string } | { readonly error: string } {
	let url: URL;
	try {
		url = new URL(text.trim());
	} catch {
		return { error: message(lang, "domainUrl", { text }) };
	}
	if (url.protocol !== "https:") return { error: message(lang, "domainTls") };
	if (url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "" || url.pathname !== "/") {
		return { error: message(lang, "domainFormat") };
	}
	return { url: url.origin };
}

export function parseTailscale(stdout: string, appPort: number, lang: Language = "ko"): { readonly url: string } | { readonly error: string } {
	let status: { BackendState?: unknown; Self?: { DNSName?: unknown; TailscaleIPs?: unknown } } | null;
	try {
		status = JSON.parse(stdout) as typeof status;
	} catch {
		return { error: message(lang, "tailscaleJson") };
	}
	if (status?.BackendState !== "Running") {
		return { error: message(lang, "tailscaleState", { state: String(status?.BackendState ?? "?") }) };
	}
	const name = typeof status.Self?.DNSName === "string" ? status.Self.DNSName.replace(/\.$/, "") : "";
	const ips = Array.isArray(status.Self?.TailscaleIPs) ? status.Self.TailscaleIPs : [];
	const ip = ips.find((value): value is string => typeof value === "string" && /^100\.\d+\.\d+\.\d+$/.test(value));
	const host = name !== "" ? name : ip;
	if (host === undefined) return { error: message(lang, "tailscaleHost") };
	return { url: `http://${host}:${appPort}` };
}

export function lanUrl(network: Network, appPort: number): string | null {
	const name = network.defaultInterface();
	const address = (name === null ? [] : network.interfaces()[name] ?? []).find((i) => i.family === "IPv4" && !i.internal && isPrivateIPv4(i.address))?.address;
	return address === undefined ? null : `http://${address}:${appPort}`;
}

export function resolveAccess(choice: AccessChoice, domain: string | undefined, appPort: number, deps: ResolveDeps, lang: Language = "ko"): Resolved {
	if (choice === "domain") {
		const parsed = parseDomain(domain ?? "", lang);
		return "error" in parsed ? { ok: false, message: parsed.error } : { ok: true, record: { choice, url: parsed.url } };
	}
	if (choice === "lan") {
		const url = lanUrl(deps.network, appPort);
		return url === null
			? { ok: false, message: message(lang, "lanMissing") }
			: { ok: true, record: { choice, url } };
	}
	const run = deps.tailscale();
	if (run === null) return { ok: false, message: message(lang, "tailscaleGuide") };
	if (run.code !== 0) return { ok: false, message: message(lang, "tailscaleFailed", { code: run.code }) };
	const parsed = parseTailscale(run.stdout, appPort, lang);
	return "error" in parsed ? { ok: false, message: parsed.error } : { ok: true, record: { choice, url: parsed.url } };
}

/** The saved choice; null when there is none, "invalid" when the file is not a choice with an http(s) url. */
export function readAccess(home: string): AccessRecord | null | "invalid" {
	const file = join(home, ACCESS_FILE);
	if (!existsSync(file)) return null;
	try {
		const { choice, url } = JSON.parse(readFileSync(file, "utf8")) as { choice?: unknown; url?: unknown };
		return isAccessChoice(choice) && typeof url === "string" && /^https?:\/\/\S+$/.test(url) ? { choice, url } : "invalid";
	} catch {
		return "invalid";
	}
}

/** Writes only when the content changes, so a rerun of setup leaves the file as it was. */
export function writeAccess(home: string, record: AccessRecord): void {
	const file = join(home, ACCESS_FILE);
	const text = `${JSON.stringify({ choice: record.choice, url: record.url })}\n`;
	if (existsSync(file) && readFileSync(file, "utf8") === text) return;
	writeFileSync(file, text);
}

export function appPortEnv(appPort: number): Record<string, string> {
	return { ZGW_LAN_PORT: String(appPort), ZGW_LAN_HOST: "0.0.0.0" };
}

/** The app port to turn on: ZGW_LAN_PORT in config.env when it names a port, else the install default. Throws ConfigEnvError for a broken file. */
export function configuredAppPort(configText: string | null, fallback: number): number {
	const port = Number(parseConfigEnv(configText ?? "").ZGW_LAN_PORT ?? Number.NaN);
	return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : fallback;
}

export function proxyGuide(url: string, appPort: number, lang: Language = "ko"): string {
	return [
		message(lang, "proxyIntro"),
		`  ${new URL(url).host} {`,
		`  \treverse_proxy 127.0.0.1:${appPort}`,
		"  }",
		message(lang, "proxyEnd"),
	].join("\n");
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export type PingResult = { readonly ok: true } | { readonly ok: false; readonly detail: string };

/** `GET <url>/api/enroll/ping` must answer 200 `{ ok: true }` through the proxy and its certificate. */
export async function pingAccess(fetcher: Fetch, url: string, timeoutMs = PING_TIMEOUT_MS, lang: Language = "ko"): Promise<PingResult> {
	try {
		const response = await fetcher(`${url}/api/enroll/ping`, { signal: AbortSignal.timeout(timeoutMs) });
		if (response.status !== 200) return { ok: false, detail: `HTTP ${response.status}` };
		const body = await response.json().catch(() => null) as { ok?: unknown } | null;
		return body?.ok === true ? { ok: true } : { ok: false, detail: message(lang, "pingBody") };
	} catch (error) {
		return { ok: false, detail: error instanceof Error ? error.message : String(error) };
	}
}

export interface AccessItem { readonly id: "access"; readonly label: string; readonly status: "ok" | "bad" | "off"; readonly detail: string }

export async function accessItem(record: AccessRecord | null | "invalid", ping: (url: string) => Promise<PingResult>, lang: Language = "ko"): Promise<AccessItem> {
	const label = message(lang, "accessLabel");
	if (record === null) return { id: "access", label, status: "off", detail: message(lang, "accessOff") };
	if (record === "invalid") return { id: "access", label, status: "bad", detail: message(lang, "accessRead", { file: ACCESS_FILE }) };
	const result = await ping(record.url);
	return result.ok
		? { id: "access", label, status: "ok", detail: `${record.choice} ${record.url}` }
		: { id: "access", label, status: "bad", detail: message(lang, "accessCheck", { ...record, detail: result.detail }) };
}

/** Why the encrypted port of the phones is closed (PhoneListeners.problem), for the web page, `zigmini pair` and the doctor. */
export function encryptedPortProblem(error: unknown, port: number, lang: Language): string {
	const detail = (e: unknown) => e instanceof Error ? e.message : String(e);
	return error instanceof AppIdentityError
		? message(lang, "identityBroken", { file: `secrets/${APP_IDENTITY_FILE}`, detail: detail(error.cause) })
		: message(lang, "encryptedPortClosed", { port, detail: detail(error) });
}

/**
 * The encrypted port of the installed gateway, for a command in a terminal: config.env wins over the terminal's environment, as in
 * serviceEnvironment. A broken config.env counts as none here; `zigmini start` names its line.
 */
export function serviceTlsPort(home: string, env: Env): number {
	const file = join(home, "config.env");
	let config: Record<string, string> = {};
	try {
		if (existsSync(file)) config = parseConfigEnv(readFileSync(file, "utf8"));
	} catch (error) {
		if (!(error instanceof ConfigEnvError)) throw error;
	}
	return runtimePaths({ ...env, ...config }).ports.appTls;
}

/** The doctor's item for the address the phone really uses. The encrypted one is checked with this computer's own certificate as the only one trusted. */
export async function phoneAccessItem(home: string, env: Env, lang: Language = "ko"): Promise<AccessItem> {
	const saved = readAccess(home);
	if (saved === null || saved === "invalid" || !enrollsEncrypted(saved)) return await accessItem(saved, (url) => pingAccess(fetch, url), lang);
	const tlsPort = serviceTlsPort(home, env);
	return await accessItem({ ...saved, url: phoneUrl(saved, tlsPort) }, async (url) => {
		try {
			const identity = readAppIdentity(join(home, "secrets"));
			if (identity === null) return { ok: false, detail: message(lang, "identityMissing", { file: `secrets/${APP_IDENTITY_FILE}` }) };
			return await pingAccess((target, init) => fetch(target, { ...init, tls: trustOnly(identity) }), url);
		} catch (error) {
			return { ok: false, detail: encryptedPortProblem(error, tlsPort, lang) };
		}
	}, lang);
}

/**
 * A page from another site open in the owner's browser could otherwise move the address the QR codes carry. Browsers
 * send Origin (or Referer) on these requests; the CLI and curl send neither and stay allowed.
 */
export function foreignOrigin(headers: Headers, webPort: number): boolean {
	const source = headers.get("origin") ?? headers.get("referer");
	if (source === null) return false;
	const origin = URL.canParse(source) ? new URL(source).origin : null;
	return origin !== `http://127.0.0.1:${webPort}` && origin !== `http://localhost:${webPort}`;
}

export interface AccessApiDeps extends ResolveDeps {
	readonly home: string;
	readonly webPort: number;
	/** The app port this gateway listens on; 0 or less while it is off. */
	readonly appPort: number;
	/** The port setup would turn on (the install's ZGW_LAN_PORT default), used when config.env names none. */
	readonly defaultAppPort: number;
	readonly ping: (url: string) => Promise<PingResult>;
	/** The encrypted port that belongs to an app port. */
	readonly tlsPort: (appPort: number) => number;
	/** Opens and closes the phone ports as the saved choice wants; the text of why the encrypted one is closed, or null. */
	readonly openPorts: () => string | null;
	/** Restarts only the gateway so it reads the app port from config.env; resolves to an error text, or null once the job runs. */
	readonly restart: () => Promise<string | null>;
}

/**
 * `/api/access` on the web port (127.0.0.1): GET shows the saved choice, POST picks again. While the app port is on, a
 * domain is checked right away and saved only when the ping passes. Web onboarding todo 12 (improvement 170): while the
 * app port is off, POST writes the app port into config.env (the keys setup writes), saves the choice on that port,
 * answers 202 {restarting:true} and restarts only the gateway; the bridge and its OMO work keep running. A domain is then
 * saved without a ping, because the proxy cannot reach the app port before the restart (setup also checks it only after start).
 * The answers carry the address the phone uses, which for home Wi-Fi is the encrypted one and not the one in access.json.
 */
export async function handleAccessApi(req: Request, deps: AccessApiDeps): Promise<Response> {
	const lang = resolveLanguage(deps.home, process.env);
	const shown = (record: AccessRecord): AccessRecord => enrollsEncrypted(record)
		? { choice: record.choice, url: encryptedUrl(record.url, deps.tlsPort(Number(new URL(record.url).port))) } : record;
	if (req.method === "GET") {
		const saved = readAccess(deps.home);
		return Response.json({ access: saved === "invalid" || saved === null ? null : shown(saved), invalid: saved === "invalid", appPort: deps.appPort, problem: deps.openPorts() });
	}
	if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
	if (foreignOrigin(req.headers, deps.webPort)) return Response.json({ error: "forbidden_origin" }, { status: 403 });
	const body = await req.json().catch(() => null) as { choice?: unknown; domain?: unknown } | null;
	if (!isAccessChoice(body?.choice)) return Response.json({ error: "bad_choice", message: message(lang, "apiChoice", { choices: ACCESS_CHOICES.join(", ") }) }, { status: 400 });
	const running = deps.appPort > 0;
	const configFile = join(deps.home, "config.env");
	const configText = existsSync(configFile) ? readFileSync(configFile, "utf8") : "";
	let appPort = deps.appPort;
	if (!running) {
		try {
			appPort = configuredAppPort(configText, deps.defaultAppPort);
		} catch (error) {
			return Response.json({ error: "config_env", message: (error as ConfigEnvError).message }, { status: 500 });
		}
	}
	const domain = typeof body.domain === "string" ? body.domain : undefined;
	const resolved = resolveAccess(body.choice, domain, appPort, deps, lang);
	if (!resolved.ok) return Response.json({ error: "unresolved", message: resolved.message }, { status: 422 });
	if (running && resolved.record.choice === "domain") {
		const result = await deps.ping(resolved.record.url);
		if (!result.ok) {
			return Response.json({ error: "ping_failed", message: message(lang, "apiPing", { url: resolved.record.url, detail: result.detail, guide: proxyGuide(resolved.record.url, appPort, lang) }) }, { status: 502 });
		}
	}
	writeAccess(deps.home, resolved.record);
	if (running) return Response.json({ access: shown(resolved.record), problem: deps.openPorts() });
	// Loaded on use: setup.ts imports this module, so a static import would be a cycle.
	const { mergeConfigEnv } = await import("./setup.ts");
	writeFileSync(configFile, mergeConfigEnv(configText, appPortEnv(appPort)), { mode: 0o600 });
	chmodSync(configFile, 0o600);
	const failed = await deps.restart();
	if (failed !== null) return Response.json({ error: "restart_failed", message: message(lang, "appRestartFailed", { detail: failed }) }, { status: 500 });
	return Response.json({ access: shown(resolved.record), restarting: true, problem: null }, { status: 202 });
}

/**
 * Where Tailscale installs its CLI (Homebrew on Apple silicon, Homebrew on Intel, the app bundle), looked up when PATH has none: launchd
 * gives the gateway only <bun dir>:/usr/bin:/bin:/usr/sbin:/sbin. ZGW_TAILSCALE_ROOT is for tests only: when set, the lookup stays inside
 * that stand-in root (PATH entries in it, these locations under it), so a test never runs this Mac's real CLI.
 */
const TAILSCALE_LOCATIONS = ["/opt/homebrew/bin/tailscale", "/usr/local/bin/tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"];

export function tailscaleBin(env: Record<string, string | undefined> = process.env): string | null {
	const root = env.ZGW_TAILSCALE_ROOT ?? "";
	// Bun.which without a PATH uses the PATH the process started with; the given one decides.
	// Tests (verifier V3-1): with a root, only stand-ins inside it, on PATH or at a standard location under it; this Mac's real CLI is never found.
	const path = root ? (env.PATH ?? "").split(":").filter((dir) => dir === root || dir.startsWith(`${root}/`)).join(":") : env.PATH ?? "";
	return (path === "" ? null : Bun.which("tailscale", { PATH: path })) ?? TAILSCALE_LOCATIONS.map((location) => `${root}${location}`).find((location) => existsSync(location)) ?? null;
}

export function systemTailscale(): TailscaleRun {
	const bin = tailscaleBin();
	if (bin === null) return null;
	const run = Bun.spawnSync([bin, "status", "--json"], { stdout: "pipe", stderr: "pipe", timeout: 10_000 });
	return { code: run.exitCode ?? 1, stdout: run.stdout.toString() };
}

/** The same `tailscale status --json` without blocking (the gateway's Host guard): null when no CLI was found. */
export async function systemTailscaleAsync(timeoutMs = 3_000, env: Record<string, string | undefined> = process.env): Promise<TailscaleRun> {
	const bin = tailscaleBin(env);
	if (bin === null) return null;
	// Its own process group: a CLI wrapper script keeps stdout open through its child, so the limit stops the whole group.
	const child = Bun.spawn([bin, "status", "--json"], { stdin: "ignore", stdout: "pipe", stderr: "ignore", detached: true, env });
	const stop = () => {
		try { process.kill(-child.pid, "SIGKILL"); } catch { /* the group has already exited */ }
	};
	const timer = setTimeout(stop, timeoutMs);
	try {
		const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
		return { code, stdout };
	} finally {
		clearTimeout(timer);
		stop();
	}
}
