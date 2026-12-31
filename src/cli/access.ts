import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, win32 } from "node:path";
import { APP_IDENTITY_FILE, AppIdentityError, readAppIdentity, trustOnly } from "../app-tls.ts";
import { ENROLL_PING_PATH, isPrivateIPv4, type Network } from "../enroll.ts";
import { pageOrigin } from "../page-origin.ts";
import { choseHomeWifi, encryptedUrl, enrollsEncrypted, phoneUrl, type SavedAccess } from "../phone-ports.ts";
import { DEFAULT_PORTS, type RuntimePorts } from "../runtime/paths.ts";
import { insideFolder, isWindows } from "../runtime/platform.ts";
import { endTree, envValue } from "../runtime/windows-process.ts";
import { askApproval, type FirewallDeps, type FirewallGate, type FirewallLook, firewallState, type FirewallView, judgeFirewall, keptPublicPort } from "./windows-firewall.ts";
import { ConfigEnvError, parseConfigEnv } from "./launchd.ts";
import { type Language, message, type MessageKey, resolveLanguage } from "./messages.ts";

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

export function parseTailscale(stdout: string, appPort: number, lang: Language = "ko", platform: string = process.platform): { readonly url: string } | { readonly error: string } {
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
	if (host === undefined) return { error: message(lang, isWindows(platform) ? "tailscaleHostWindows" : "tailscaleHost") };
	return { url: `http://${host}:${appPort}` };
}

export function lanUrl(network: Network, appPort: number): string | null {
	const name = network.defaultInterface();
	const address = (name === null ? [] : network.interfaces()[name] ?? []).find((i) => i.family === "IPv4" && !i.internal && isPrivateIPv4(i.address))?.address;
	return address === undefined ? null : `http://${address}:${appPort}`;
}

export function resolveAccess(choice: AccessChoice, domain: string | undefined, appPort: number, deps: ResolveDeps, lang: Language = "ko", platform: string = process.platform): Resolved {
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
	if (run === null) return { ok: false, message: message(lang, isWindows(platform) ? "tailscaleGuideWindows" : "tailscaleGuide") };
	if (run.code !== 0) return { ok: false, message: message(lang, "tailscaleFailed", { code: run.code }) };
	const parsed = parseTailscale(run.stdout, appPort, lang, platform);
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

/** The app port to turn on: the configured one when it is a port, else the install default. */
export function appPortToOpen({ app }: Pick<RuntimePorts, "app">): number {
	return Number.isInteger(app) && app >= 1 && app <= 65535 ? app : DEFAULT_PORTS.app;
}

export function proxyGuide(url: string, appPort: number, lang: Language = "ko", platform: string = process.platform): string {
	return [
		message(lang, isWindows(platform) ? "proxyIntroWindows" : "proxyIntro"),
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

interface CheckListener { stop(cut: boolean): unknown }

/**
 * The check of a domain before it is saved: the gateway asks itself through the domain, whose proxy has to reach the app port. The question
 * carries a word made for this one check. Bug 1000: the port, when it is open, refuses a name that is not saved yet, so it asks `takes` whether
 * the question is the gateway's own. While home Wi-Fi keeps the port closed (a Mac), a listener of its own stands there for the time of the check.
 * It leads nowhere into the gateway: it answers the question of its check and refuses everything else, so no phone gets in without encryption.
 * The port is closed again however the check ends.
 */
export class DomainCheck {
	private listener: CheckListener | null = null;
	/** The words of the checks that run now. A proxy may log the address, so a word is gone with its first answer or with the end of its check. */
	private readonly words = new Set<string>();

	/** `listen` opens the app port for a check, or returns null while the gateway's own listener is open there. */
	constructor(private readonly listen: (answer: (req: Request) => Response) => CheckListener | null) {}

	/** Whether the request is the question of a running check (`only`: of this one). It is taken once. */
	takes(req: Request, only?: string): boolean {
		// With a broken Host the address of the request cannot be read.
		const url = req.method === "GET" ? URL.parse(req.url) : null;
		const word = url?.pathname === ENROLL_PING_PATH ? url.searchParams.get("check") : null;
		return word !== null && (only === undefined || only === word) && this.words.delete(word);
	}

	async ping(fetcher: Fetch, url: string): Promise<PingResult> {
		const word = randomBytes(32).toString("base64url");
		const answer = (req: Request): Response =>
			this.takes(req, word) ? Response.json({ ok: true }) : new Response(null, { status: 503, headers: { connection: "close" } });
		this.end();
		let mine: CheckListener | null;
		try {
			mine = this.listen(answer);
		} catch (error) {
			return { ok: false, detail: error instanceof Error ? error.message : String(error) };
		}
		this.listener = mine;
		this.words.add(word);
		try {
			const result = await pingAccess((target, init) => fetcher(`${target}?check=${word}`, init), url);
			// Some errors of fetch quote the whole address, and the web page shows them.
			return result.ok ? result : { ok: false, detail: result.detail.replaceAll(word, "...") };
		} finally {
			this.words.delete(word);
			if (this.listener === mine) this.end();
		}
	}

	/** Gives the port up at once: the check is over, another one begins, or the gateway opens the port itself. */
	end(): void {
		this.listener?.stop(true);
		this.listener = null;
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

/** The doctor's item for the address the phone really uses. The encrypted one is checked with this computer's own certificate as the only one trusted. */
export async function phoneAccessItem(home: string, tlsPort: number, lang: Language = "ko"): Promise<AccessItem> {
	const saved = readAccess(home);
	if (saved === null || saved === "invalid" || !enrollsEncrypted(saved)) return await accessItem(saved, (url) => pingAccess(fetch, url), lang);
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

/** The address the QR codes carry is changed only from the page on this computer itself; the CLI and curl name no page and stay allowed. */
export function foreignOrigin(headers: Headers, webPort: number): boolean {
	const origin = pageOrigin(headers);
	return origin !== null && origin !== `http://127.0.0.1:${webPort}` && origin !== `http://localhost:${webPort}`;
}

export interface AccessApiDeps extends ResolveDeps {
	readonly home: string;
	readonly webPort: number;
	/** The app port this gateway listens on; 0 or less while it is off. */
	readonly appPort: number;
	/** The port a choice turns on (appPortToOpen), with config.env as it is now. */
	readonly defaultAppPort: number;
	readonly ping: (url: string) => Promise<PingResult>;
	/** The encrypted port that belongs to an app port. */
	readonly tlsPort: (appPort: number) => number;
	/** Opens and closes the phone ports as the saved choice wants, with `allowed` only these; the text of why the encrypted one is closed, or null. */
	readonly openPorts: (allowed?: readonly number[]) => string | null;
	/** Restarts only the gateway so it reads the app port from config.env; resolves to an error text, or null once the job runs. */
	readonly restart: () => Promise<string | null>;
	/** Improvement 700: the Windows firewall in front of the phone ports; missing on a Mac. */
	readonly firewall?: AccessFirewall;
}

export interface AccessFirewall {
	readonly deps: FirewallDeps;
	/** The ports phones use with this choice. */
	readonly ports: (access: SavedAccess, appPort: number) => readonly number[];
	/** Whether the gateway holds one of them closed, after openPorts. */
	readonly held: () => boolean;
	/** Whether the app port is open, the one a proxy forwards to. */
	readonly appPortOpen: () => boolean;
}

/** The switch for public networks (improvement 820): what the rules of Windows say, never what was pressed. `note` says why it cannot be turned, or that it changes nothing. */
interface PublicNetwork { readonly on: boolean; readonly canChange: boolean; readonly note: string | null }

/** Ports of an earlier method that zigmini's rules still open (bug 825). Without `canClose` the approval for the ports of the method closes them, too. */
interface UnusedPorts { readonly ports: readonly number[]; readonly canClose: boolean; readonly text: string }

interface OpenedPorts {
	readonly problem: string | null;
	/** "switching": the open prompt is about the switch for public networks or an unused port, because the ports of the method are allowed already. */
	readonly firewall?: { readonly state: FirewallGate | "switching"; readonly ports: readonly number[]; readonly held: boolean; readonly text: string };
	readonly publicNetwork?: PublicNetwork;
	readonly unusedPorts?: UnusedPorts;
}

/** The saved choice with the address the phone uses. */
function shown(record: AccessRecord, deps: AccessApiDeps): AccessRecord {
	return enrollsEncrypted(record) ? { choice: record.choice, url: encryptedUrl(record.url, deps.tlsPort(Number(new URL(record.url).port))) } : record;
}

/** The switch is there with home Wi-Fi while the app port is on; with everything else only as long as a rule still opens a port, so that it can go. */
function publicNetwork(homeWifi: boolean, view: FirewallView | null, lang: Language): PublicNetwork | undefined {
	const on = view !== null && view.publicPorts.length > 0;
	if (!homeWifi && !on) return undefined;
	if (view === null) return { on, canChange: false, note: message(lang, "publicUnread") };
	return view.on === 0 ? { on, canChange: on, note: message(lang, "publicFirewallOff") } : { on, canChange: true, note: null };
}

function unusedPorts(ports: readonly number[], { allowed, unused }: FirewallLook, view: FirewallView | null, lang: Language): UnusedPorts | undefined {
	if (unused.length === 0) return undefined;
	const canClose = allowed.length === ports.length;
	const say = (key: MessageKey) => message(lang, key, { unused: unused.join(", "), port: ports.join(", ") });
	return { ports: unused, canClose, text: `${say(view?.on === 0 ? "firewallUnusedOff" : "firewallUnused")} ${say(canClose ? "firewallUnusedClose" : "firewallUnusedTogether")}` };
}

/**
 * Opens the phone ports for a choice. On Windows a look at the firewall comes first, because only the ports it lets through may open;
 * the answer then says what keeps a phone out. While nothing is chosen, it explains what the first choice will ask for.
 */
async function openPorts(saved: SavedAccess, appPort: number, lang: Language, deps: AccessApiDeps): Promise<OpenedPorts> {
	const { firewall } = deps;
	if (firewall === undefined) return { problem: deps.openPorts() };
	const access = saved === "invalid" ? null : saved;
	const ports = firewall.ports(saved, appPort);
	const now = await firewallState(firewall.deps);
	const look = judgeFirewall(ports, now, access?.choice);
	const { gate, allowed } = look;
	const problem = deps.openPorts(allowed);
	const onPublic = publicNetwork(choseHomeWifi(saved), now.view, lang);
	// Without a method nobody knows yet which ports are needed.
	const left = access === null ? undefined : unusedPorts(ports, look, now.view, lang);
	const opened = { problem, ...(onPublic === undefined ? {} : { publicNetwork: onPublic }), ...(left === undefined ? {} : { unusedPorts: left }) };
	if (gate === null) return opened;
	const state = gate === "asking" && allowed.length === ports.length ? "switching" : gate;
	const held = firewall.held();
	// An open port may let the phone in without the rule, through Tailscale's own rule or a proxy on this PC. After the next start it stays closed.
	const needed = access === null ? "firewallAsk" : held || access.choice === "lan" ? "firewallNeeded" : "firewallNextStart";
	const key = { asking: "firewallAsking", switching: "firewallSwitching", needed, public: "firewallPublic" } as const;
	return { ...opened, firewall: { state, ports, held, text: message(lang, key[state], { port: ports.join(", "), networks: message(lang, "firewallNetworks"), where: message(lang, "publicSwitchBelow") }) } };
}

/** The answer of GET: the saved choice, and what keeps a phone out. */
async function accessState(lang: Language, deps: AccessApiDeps) {
	const saved = readAccess(deps.home);
	const access = saved === "invalid" ? null : saved;
	const opened = deps.appPort > 0 ? await openPorts(saved, deps.appPort, lang, deps) : await openPorts(null, deps.defaultAppPort, lang, deps);
	return { access: access === null ? null : shown(access, deps), invalid: saved === "invalid", appPort: deps.appPort, ...opened };
}

/**
 * Improvement 820: turns the switch for public networks. An administrator has to allow it both ways, so the answer, like every GET, says
 * what the rules are now and not what was asked for. It can be turned on only with home Wi-Fi, whose port is encrypted.
 */
async function switchPublicNetwork(wanted: boolean, lang: Language, deps: AccessApiDeps, firewall: AccessFirewall): Promise<Response> {
	const refuse = (error: string, key: MessageKey) => Response.json({ error, message: message(lang, key) }, { status: 409 });
	const saved = readAccess(deps.home);
	const { asking, view } = await firewallState(firewall.deps);
	if (asking) return refuse("asking", "firewallSwitching");
	if (view === null) return refuse("firewall_unread", "publicUnread");
	if (wanted && !(deps.appPort > 0 && choseHomeWifi(saved))) return refuse("home_wifi_only", "publicNeedsHomeWifi");
	const change = wanted !== view.publicPorts.length > 0;
	if (change) {
		if (wanted && view.on === 0) return refuse("firewall_off", "publicFirewallOff");
		const appPort = deps.appPort > 0 ? deps.appPort : deps.defaultAppPort;
		await askApproval(firewall.ports(saved, appPort), wanted ? deps.tlsPort(appPort) : null, firewall.deps);
	}
	return Response.json(await accessState(lang, deps), { status: change ? 202 : 200 });
}

/**
 * `/api/access` on the web port (127.0.0.1): GET shows the saved choice, POST picks again. While the app port is on, a
 * domain is checked right away and saved only when the ping passes. Web onboarding todo 12 (improvement 170): while the
 * app port is off, POST writes the app port into config.env (the keys setup writes), saves the choice on that port,
 * answers 202 {restarting:true} and restarts only the gateway; the bridge and its OMO work keep running. A domain is then
 * saved without a ping, because the proxy cannot reach the app port before the restart (setup also checks it only after start).
 * Improvement 700: while the Windows firewall keeps a phone out, GET and POST say so in `firewall`. POST opens the administrator
 * prompt once the choice is saved and answers 202 without waiting for the user; the port opens after the answer, at the next GET or
 * by watchPhonePorts (src/cli/windows-firewall.ts). POST {ask:true} asks again for the saved choice, also when only an unused port is left to
 * close (bug 825, `unusedPorts`); nothing else asks for that. There the app port is closed with home Wi-Fi
 * and while the firewall holds it, and it opens only for a saved domain; so a domain is saved without a ping then, too.
 * The answers carry the address the phone uses, which for home Wi-Fi is the encrypted one and not the one in access.json.
 * Improvement 820: `publicNetwork` is the switch for public networks on Windows, and POST {publicNetwork:true|false} turns it.
 */
export async function handleAccessApi(req: Request, deps: AccessApiDeps, platform: string = process.platform): Promise<Response> {
	const lang = resolveLanguage(deps.home, process.env);
	if (req.method === "GET") return Response.json(await accessState(lang, deps));
	if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
	if (foreignOrigin(req.headers, deps.webPort)) return Response.json({ error: "forbidden_origin" }, { status: 403 });
	const body = await req.json().catch(() => null) as { choice?: unknown; domain?: unknown; ask?: unknown; publicNetwork?: unknown } | null;
	if (deps.firewall !== undefined && typeof body?.publicNetwork === "boolean") return await switchPublicNetwork(body.publicNetwork, lang, deps, deps.firewall);
	const saved = body?.ask === true ? readAccess(deps.home) : null;
	if (saved !== null && saved !== "invalid") return await applyAccess(saved, lang, deps, platform);
	if (!isAccessChoice(body?.choice)) return Response.json({ error: "bad_choice", message: message(lang, "apiChoice", { choices: ACCESS_CHOICES.join(", ") }) }, { status: 400 });
	return await applyAccess({ choice: body.choice, domain: typeof body.domain === "string" ? body.domain : undefined }, lang, deps, platform);
}

/** Saves a new choice, or takes the saved one (it has its url), and turns the app port on. */
async function applyAccess(wanted: AccessRecord | { readonly choice: AccessChoice; readonly domain: string | undefined }, lang: Language, deps: AccessApiDeps, platform: string): Promise<Response> {
	const running = deps.appPort > 0;
	const configFile = join(deps.home, "config.env");
	const configText = existsSync(configFile) ? readFileSync(configFile, "utf8") : "";
	const appPort = running ? deps.appPort : deps.defaultAppPort;
	if (!running) {
		try {
			parseConfigEnv(configText);
		} catch (error) {
			return Response.json({ error: "config_env", message: (error as ConfigEnvError).message }, { status: 500 });
		}
	}
	const resolved: Resolved = "url" in wanted ? { ok: true, record: wanted } : resolveAccess(wanted.choice, wanted.domain, appPort, deps, lang, platform);
	if (!resolved.ok) return Response.json({ error: "unresolved", message: resolved.message }, { status: 422 });
	if (running && !("url" in wanted) && resolved.record.choice === "domain" && deps.firewall?.appPortOpen() !== false) {
		const result = await deps.ping(resolved.record.url);
		if (!result.ok) {
			return Response.json({ error: "ping_failed", message: message(lang, "apiPing", { url: resolved.record.url, detail: result.detail, guide: proxyGuide(resolved.record.url, appPort, lang, platform) }) }, { status: 502 });
		}
	}
	const before = readAccess(deps.home);
	writeAccess(deps.home, resolved.record);
	if (!running) {
		// Loaded on use: setup.ts imports this module, so a static import would be a cycle.
		const { mergeConfigEnv } = await import("./setup.ts");
		writeFileSync(configFile, mergeConfigEnv(configText, appPortEnv(appPort)), { mode: 0o600 });
		chmodSync(configFile, 0o600);
	}
	if (deps.firewall !== undefined) {
		const ports = deps.firewall.ports(resolved.record, appPort);
		const now = await firewallState(deps.firewall.deps);
		const { gate, unused } = judgeFirewall(ports, now);
		if (gate === "needed" || ("url" in wanted && unused.length > 0)) {
			await askApproval(ports, keptPublicPort(ports, now.view, choseHomeWifi(before) && choseHomeWifi(resolved.record)), deps.firewall.deps);
		}
	}
	const access = shown(resolved.record, deps);
	if (running) {
		const opened = await openPorts(resolved.record, appPort, lang, deps);
		return Response.json({ access, ...opened }, { status: opened.firewall === undefined || opened.firewall.state === "public" ? 200 : 202 });
	}
	const failed = await deps.restart();
	if (failed !== null) return Response.json({ error: "restart_failed", message: message(lang, "appRestartFailed", { detail: failed }) }, { status: 500 });
	return Response.json({ access, restarting: true, problem: null }, { status: 202 });
}

/**
 * Where Tailscale installs its CLI (Homebrew on Apple silicon, Homebrew on Intel, the app bundle), looked up when PATH has none: launchd
 * gives the gateway only <bun dir>:/usr/bin:/bin:/usr/sbin:/sbin. ZGW_TAILSCALE_ROOT is for tests only: when set, the lookup stays inside
 * that stand-in root (PATH entries in it, these locations under it), so a test never runs this Mac's real CLI.
 */
const TAILSCALE_LOCATIONS = ["/opt/homebrew/bin/tailscale", "/usr/local/bin/tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"];

/** Windows: a PATH folder, else the folder of Tailscale's installer. The stand-in root bounds both, as on a Mac. */
function windowsTailscale(env: Record<string, string | undefined>, exists: (path: string) => boolean): string | null {
	const root = env.ZGW_TAILSCALE_ROOT ?? "";
	const programFiles = envValue(env, "ProgramFiles");
	const folders = [...(envValue(env, "PATH") ?? "").split(";"), ...(programFiles === undefined ? [] : [win32.join(programFiles, "Tailscale")])];
	return folders.filter((dir) => dir !== "" && (root === "" || insideFolder(root, dir, "win32")))
		.map((dir) => win32.join(dir, "tailscale.exe")).find(exists) ?? null;
}

export function tailscaleBin(env: Record<string, string | undefined> = process.env, platform: string = process.platform,
	exists: (path: string) => boolean = existsSync): string | null {
	if (isWindows(platform)) return windowsTailscale(env, exists);
	const root = env.ZGW_TAILSCALE_ROOT ?? "";
	// Bun.which without a PATH uses the PATH the process started with; the given one decides.
	// Tests (verifier V3-1): with a root, only stand-ins inside it, on PATH or at a standard location under it; this Mac's real CLI is never found.
	const path = root ? (env.PATH ?? "").split(":").filter((dir) => dir === root || dir.startsWith(`${root}/`)).join(":") : env.PATH ?? "";
	return (path === "" ? null : Bun.which("tailscale", { PATH: path })) ?? TAILSCALE_LOCATIONS.map((location) => `${root}${location}`).find((location) => existsSync(location)) ?? null;
}

export function systemTailscale(): TailscaleRun {
	const bin = tailscaleBin();
	if (bin === null) return null;
	const run = Bun.spawnSync([bin, "status", "--json"], { stdout: "pipe", stderr: "pipe", timeout: 10_000, windowsHide: true });
	return { code: run.exitCode ?? 1, stdout: run.stdout.toString() };
}

/**
 * Ends a helper program and everything it started. A Mac ends its process group. Windows has no groups, so the tree is ended there, and
 * only while the program runs: afterwards its number may belong to another program.
 */
export function endHelper(child: { readonly pid: number; readonly exitCode: number | null }, platform: string = process.platform, end: (pid: number) => void = endTree): void {
	if (isWindows(platform)) {
		if (child.exitCode === null) end(child.pid);
		return;
	}
	try { process.kill(-child.pid, "SIGKILL"); } catch { /* the group has already exited */ }
}

/** The same `tailscale status --json` without blocking (the gateway's Host guard): null when no CLI was found. */
export async function systemTailscaleAsync(timeoutMs = 3_000, env: Record<string, string | undefined> = process.env): Promise<TailscaleRun> {
	const bin = tailscaleBin(env);
	if (bin === null) return null;
	// Its own process group: a CLI wrapper script keeps stdout open through its child, so the limit stops the whole group.
	// A detached child on Windows gets a console window.
	const child = Bun.spawn([bin, "status", "--json"], { stdin: "ignore", stdout: "pipe", stderr: "ignore", detached: !isWindows(), env, windowsHide: true });
	const timer = setTimeout(() => endHelper(child), timeoutMs);
	try {
		const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
		return { code, stdout };
	} finally {
		clearTimeout(timer);
		endHelper(child);
	}
}
