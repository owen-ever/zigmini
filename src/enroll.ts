import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { networkInterfaces, type NetworkInterfaceInfo } from "node:os";
import { join, win32 } from "node:path";
import { APP_DEVICE_NAME, hashSecret, identifyRequestDevice, isAppUserAgent, newDeviceCredentials } from "./devices.ts";
import type { DeviceRecord, Store } from "./store.ts";
import { isWindows } from "./runtime/platform.ts";

/**
 * QR device enrollment (improvement 89, plan Todo 14). The web port (127.0.0.1) makes one-time tokens; the app port
 * trades a token for a device credential and otherwise answers only requests carrying that credential.
 */
export const ENROLL_TOKEN_TTL_MS = 10 * 60 * 1000;
export const EXCHANGE_LIMIT = 10;
export const EXCHANGE_WINDOW_MS = 60 * 1000;
export const GATEWAY_ID_SETTING = "gateway.id";
export const ENROLL_TOKENS_PATH = "/api/enroll/tokens";
export const ENROLL_EXCHANGE_PATH = "/api/enroll/exchange";
export const ENROLL_PING_PATH = "/api/enroll/ping";
export const GATEWAY_INFO_PATH = "/api/gateway";
const NAME_MAX = 64;

export function gatewayId(store: Pick<Store, "getSetting" | "setSetting">): string {
	const existing = store.getSetting(GATEWAY_ID_SETTING);
	if (existing) return existing;
	const id = randomBytes(16).toString("hex");
	store.setSetting(GATEWAY_ID_SETTING, id);
	return id;
}

export function enrollPayload(p: { url: string; token: string; gatewayId: string; agentName: string }): string {
	return `zigmini://enroll?${new URLSearchParams({ v: "1", u: p.url, t: p.token, g: p.gatewayId, n: p.agentName })}`;
}

/** At most `limit` calls per key in any `windowMs`; no lockout, so the owner can always enroll once the window passes. */
export class RateLimiter {
	private readonly hits = new Map<string, number[]>();

	constructor(private readonly limit: number, private readonly windowMs: number) {}

	allow(key: string, now: number): boolean {
		if (this.hits.size > 1000) for (const [k, v] of this.hits) if (v.every((at) => now - at >= this.windowMs)) this.hits.delete(k);
		const recent = (this.hits.get(key) ?? []).filter((at) => now - at < this.windowMs);
		const allowed = recent.length < this.limit;
		if (allowed) recent.push(now);
		this.hits.set(key, recent);
		return allowed;
	}
}

export function isPrivateIPv4(address: string): boolean {
	const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(address);
	if (!m) return false;
	const a = Number(m[1]);
	const b = Number(m[2]);
	return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export interface Network {
	readonly defaultInterface: () => string | null;
	readonly interfaces: () => NodeJS.Dict<NetworkInterfaceInfo[]>;
}

/**
 * The interface of the default route; null when there is none. macOS names it (`route -n get default`). Windows (improvement 700)
 * prints a table of numbers: destination, mask, gateway, the interface's own address, and the metric with the interface's metric
 * added. The lowest metric wins. A route without a gateway address ("On-link", in the display language) is a VPN's, and a phone at
 * home reaches only a private address, so neither a tunnel nor a virtual adapter, which has no default route, is chosen.
 */
export function defaultRouteInterface(platform: string = process.platform, route: () => string = () => defaultRoute(platform),
	interfaces: Network["interfaces"] = networkInterfaces): string | null {
	if (!isWindows(platform)) return /^\s*interface: (\S+)$/m.exec(route())?.[1] ?? null;
	const routes = [...route().matchAll(/^[ \t]*0\.0\.0\.0[ \t]+0\.0\.0\.0[ \t]+[\d.]+[ \t]+(\d+\.\d+\.\d+\.\d+)[ \t]+(\d+)\s*$/gm)]
		.sort((a, b) => Number(a[2]) - Number(b[2]));
	const adapters = Object.entries(interfaces());
	for (const [, address] of routes) {
		const name = adapters.find(([, list]) => list?.some((i) => i.address === address && isPrivateIPv4(i.address)))?.[0];
		if (name !== undefined) return name;
	}
	return null;
}

/** route.exe and not Get-NetRoute: that one asks WMI, which Windows refuses in an SSH session of a normal account. */
export function routeCommand(platform: string = process.platform, systemRoot = process.env.SystemRoot ?? "C:\\Windows"): string[] {
	return isWindows(platform) ? [win32.join(systemRoot, "System32", "route.exe"), "print", "-4"] : ["/sbin/route", "-n", "get", "default"];
}

function defaultRoute(platform: string): string {
	return Bun.spawnSync(routeCommand(platform), { stdout: "pipe", stderr: "pipe", windowsHide: true }).stdout.toString();
}

export const SYSTEM_NETWORK: Network = { defaultInterface: () => defaultRouteInterface(), interfaces: networkInterfaces };

/**
 * The address the QR tells the app to use: `url` in `<home>/access.json` (written by setup), else the private IPv4
 * address of the default-route interface with the app port. Null when neither is known.
 */
export function accessUrl(home: string, appPort: number, network: Network = SYSTEM_NETWORK): string | null {
	const file = join(home, "access.json");
	if (existsSync(file)) {
		let url: unknown;
		try {
			url = (JSON.parse(readFileSync(file, "utf8")) as { url?: unknown } | null)?.url;
		} catch (error) {
			console.error(`enroll: ${file} is not JSON: ${error instanceof Error ? error.message : String(error)}`);
			return null;
		}
		if (typeof url === "string" && /^https?:\/\/[^\s/]+(?:\/\S*)?$/.test(url)) return url.replace(/\/+$/, "");
		console.error(`enroll: ${file} has no http(s) url`);
		return null;
	}
	if (appPort <= 0) return null;
	const name = network.defaultInterface();
	const address = name
		? (network.interfaces()[name] ?? []).find((i) => i.family === "IPv4" && !i.internal && isPrivateIPv4(i.address))?.address
		: undefined;
	return address ? `http://${address}:${appPort}` : null;
}

export interface TokenDeps {
	readonly store: Pick<Store, "createEnrollToken">;
	readonly now: () => number;
	readonly gatewayId: string;
	readonly agentName: () => string;
	readonly accessUrl: () => string | null;
}

/** `POST /api/enroll/tokens`, web port only. The response is the only place the token appears. */
export async function createEnrollToken(req: Request, deps: TokenDeps, platform: string = process.platform): Promise<Response> {
	if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
	const url = deps.accessUrl();
	// `windows`: the page then says PC where its text says Mac.
	if (!url) return Response.json({ error: "access_url_unknown", ...(isWindows(platform) ? { windows: true } : {}) }, { status: 503 });
	const body = (await req.json().catch(() => null)) as { createdBy?: unknown } | null;
	const createdBy = typeof body?.createdBy === "string" && /^[a-z-]{1,16}$/.test(body.createdBy) ? body.createdBy : "web";
	const token = randomBytes(32).toString("base64url");
	const expiresAt = deps.store.createEnrollToken({
		id: randomBytes(8).toString("hex"), tokenHash: hashSecret(token), createdBy, now: deps.now(), ttlMs: ENROLL_TOKEN_TTL_MS,
	});
	return Response.json({ token, expiresAt, payload: enrollPayload({ url, token, gatewayId: deps.gatewayId, agentName: deps.agentName() }) });
}

export function parseExchange(body: unknown): { token: string; deviceName: string; model: string } | null {
	if (typeof body !== "object" || body === null) return null;
	const { token, deviceName, model } = body as Record<string, unknown>;
	if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
	if (typeof deviceName !== "string" || typeof model !== "string") return null;
	const name = deviceName.trim();
	const kind = model.trim();
	if (!name || name.length > NAME_MAX || kind.length > NAME_MAX) return null;
	return { token, deviceName: name, model: kind };
}

/** Browsers send Origin on every POST and websocket upgrade and cannot set User-Agent from a page; the app never sends Origin. */
export function refusedAsBrowser(headers: Headers): boolean {
	return headers.has("origin") || !isAppUserAgent(headers.get("user-agent"));
}

export interface ExchangeDeps {
	readonly store: Pick<Store, "enrollDevice">;
	readonly limiter: RateLimiter;
	readonly now: () => number;
	readonly gatewayId: string;
	readonly onEnrolled: () => void;
}

/** `POST /api/enroll/exchange`, app port, no credential: one valid token becomes one approved device. */
export async function exchangeEnrollToken(req: Request, ip: string, deps: ExchangeDeps): Promise<Response> {
	if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
	if (refusedAsBrowser(req.headers)) return Response.json({ error: "app_only" }, { status: 403 });
	if (!deps.limiter.allow(ip, deps.now())) return Response.json({ error: "rate_limited" }, { status: 429 });
	const body = parseExchange(await req.json().catch(() => null));
	if (!body) return Response.json({ error: "invalid_body" }, { status: 400 });
	const cred = newDeviceCredentials();
	const result = deps.store.enrollDevice(hashSecret(body.token), deps.now(), {
		id: cred.id, name: body.deviceName, model: body.model, secretHash: hashSecret(cred.secret), code: cred.code,
	});
	switch (result) {
		case "enrolled":
			deps.onEnrolled();
			return Response.json({ deviceId: cred.id, credential: `${cred.id}.${cred.secret}`, gatewayId: deps.gatewayId });
		case "unknown": return Response.json({ error: "invalid_token" }, { status: 401 });
		case "used": return Response.json({ error: "token_used" }, { status: 410 });
		case "expired": return Response.json({ error: "token_expired" }, { status: 410 });
	}
}

/**
 * Every other app-port request: a valid credential of an approved device first (401), then the app-only header rule
 * (403). Devices paired from a browser before the app-only rule keep a valid cookie; they have no model and a browser name.
 */
export function appPortGate(store: Store, headers: Headers): { readonly device: DeviceRecord } | { readonly status: 401 | 403; readonly error: string } {
	const device = identifyRequestDevice(store, headers);
	if (device?.status !== "approved") return { status: 401, error: "device_not_approved" };
	if (refusedAsBrowser(headers)) return { status: 403, error: "app_only" };
	if (device.model === null && device.name !== APP_DEVICE_NAME) return { status: 403, error: "app_only" };
	return { device };
}
