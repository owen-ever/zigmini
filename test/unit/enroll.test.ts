import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import * as devices from "../../src/devices.ts";
import * as approval from "../../src/enroll-approval.ts";
import * as enroll from "../../src/enroll.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./enroll.guards.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`todo 14 guard: ${guard.name}`, () => guard.run({ enroll, approval, devices, store }));

const ROOT = join(import.meta.dir, "../..");
const APP_UA = "zigmini-android/0.9.0 (Android 16; Enroll test)";
const VERSION = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }).version;

function freePort(): number {
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const port = server.port!;
	server.stop(true);
	return port;
}

let root = "";
let gateway: Subprocess<"ignore", "pipe", "pipe"> | null = null;
let web = "";
let app = "";
let output = "";
const seeded = { app: "", browser: "" };

async function read(stream: ReadableStream<Uint8Array>, ready: (text: string) => void): Promise<void> {
	const decoder = new TextDecoder();
	for await (const chunk of stream) {
		output += decoder.decode(chunk, { stream: true });
		ready(output);
	}
}

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-enroll-gateway-")));
	const home = join(root, "home");
	const data = join(home, "data");
	mkdirSync(join(home, "secrets"), { recursive: true });
	writeFileSync(join(home, "secrets", "omo-ws-token"), "enroll-test-token\n");
	const db = new store.Store(data);
	const seed = (name: string) => {
		const cred = devices.newDeviceCredentials();
		db.addDevice({ id: cred.id, name, model: null, secretHash: devices.hashSecret(cred.secret), code: cred.code, encrypted: false, replaces: null, now: Date.now() });
		return `zgw_device=${cred.id}.${cred.secret}`;
	};
	seeded.app = seed(devices.APP_DEVICE_NAME);
	seeded.browser = seed("iPhone · Safari");
	db.close();
	const port = freePort();
	const lanPort = freePort();
	web = `http://127.0.0.1:${port}`;
	app = `http://127.0.0.1:${lanPort}`;
	writeFileSync(join(home, "access.json"), JSON.stringify({ url: app }));
	gateway = Bun.spawn(["bun", join(ROOT, "src/main.ts")], {
		cwd: root,
		stdin: "ignore", stdout: "pipe", stderr: "pipe",
		env: {
			PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: root, ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_DATA_DIR: data,
			ZGW_PORT: String(port), ZGW_LAN_PORT: String(lanPort), ZGW_LAN_HOST: "127.0.0.1",
			ZGW_OMO_URL: `ws://127.0.0.1:${freePort()}`, ZGW_HEAVY_SLOTS: "off", ZGW_REMINDER_TICK_MS: "3600000",
			...testTrashEnv(join(root, "test-trash")),
		},
	});
	const { promise, resolve, reject } = Promise.withResolvers<void>();
	const check = (text: string) => { if (text.includes("zigmini-gateway listening")) resolve(); };
	void read(gateway.stdout, check);
	void read(gateway.stderr, check);
	void gateway.exited.then((code) => reject(new Error(`gateway exited ${code}: ${output}`)));
	const timer = setTimeout(() => reject(new Error(`gateway did not start: ${output}`)), 15_000);
	await promise.finally(() => clearTimeout(timer));
}, 20_000);

afterAll(async () => {
	gateway?.kill("SIGTERM");
	await gateway?.exited;
	rmSync(root, { recursive: true, force: true });
});

const appGet = (path: string, headers: Record<string, string> = {}) =>
	fetch(`${app}${path}`, { headers: { "user-agent": APP_UA, ...headers }, signal: AbortSignal.timeout(10_000) });

async function mint(): Promise<{ token: string; payload: string; expiresAt: string }> {
	const res = await fetch(`${web}/api/enroll/tokens`, { method: "POST", signal: AbortSignal.timeout(10_000) });
	expect(res.status).toBe(200);
	return await res.json() as { token: string; payload: string; expiresAt: string };
}

const exchange = (token: string, ua = APP_UA) => fetch(`${app}/api/enroll/exchange`, {
	method: "POST",
	headers: { "user-agent": ua, "content-type": "application/json" },
	body: JSON.stringify({ token, deviceName: "Pixel 9", model: "Pixel 9 Pro" }),
	signal: AbortSignal.timeout(10_000),
});

const credentials: string[] = [];
const tokens: string[] = [];

async function observeDeviceList() {
	const socket = new WebSocket(`${web.replace("http:", "ws:")}/ws`);
	const opened = Promise.withResolvers<void>();
	const timer = setTimeout(() => opened.reject(new Error("trusted socket did not open")), 5000);
	socket.addEventListener("open", () => opened.resolve(), { once: true });
	socket.addEventListener("error", () => opened.reject(new Error("trusted socket error")), { once: true });
	try {
		await opened.promise;
	} catch (error) {
		socket.close();
		throw error;
	} finally {
		clearTimeout(timer);
	}
	return {
		next: (matches: (devices: { id: string; status: string }[]) => boolean) => new Promise<{ id: string; status: string }[]>((resolve, reject) => {
			const timer = setTimeout(() => { cleanup(); reject(new Error("device.list was not published")); }, 2000);
			const receive = (event: MessageEvent) => {
				const frame = JSON.parse(String(event.data));
				if (frame.type === "device.list" && matches(frame.data)) { cleanup(); resolve(frame.data); }
			};
			const cleanup = () => { clearTimeout(timer); socket.removeEventListener("message", receive); };
			socket.addEventListener("message", receive);
		}),
		close: () => socket.close(),
	};
}

test("the app port answers 401 to /api/*, /ws and the removed 4-digit request without a credential, even with the app user agent", async () => {
	for (const path of ["/api/gateway", "/api/health", "/api/device/status", "/ws", "/"]) {
		expect((await appGet(path)).status).toBe(401);
		expect((await appGet(path, { "user-agent": "curl/8.7.1" })).status).toBe(401);
	}
	const request = await fetch(`${app}/api/device/request`, { method: "POST", headers: { "user-agent": APP_UA }, signal: AbortSignal.timeout(10_000) });
	expect(request.status).toBe(401);
	expect(request.headers.get("set-cookie")).toBeNull();
	const ping = await fetch(`${app}/api/enroll/ping`, { signal: AbortSignal.timeout(10_000) });
	expect([ping.status, await ping.json()]).toEqual([200, { ok: true }]);
	expect(await (await fetch(`${web}/api/device/status`)).json()).toEqual({ state: "trusted" });
});

test("of two concurrent exchanges of one token exactly one enrolls; the credential opens /api/gateway and /api/device/status", async () => {
	const minted = await mint();
	tokens.push(minted.token);
	const payload = new URL(minted.payload);
	expect(payload.protocol).toBe("zigmini:");
	expect(payload.searchParams.get("u")).toBe(app);
	expect(payload.searchParams.get("t")).toBe(minted.token);
	const observer = await observeDeviceList();
	const published = observer.next((list) => list.length === 3);
	try {
		const results = await Promise.all([exchange(minted.token), exchange(minted.token)]);
		expect(results.map((r) => r.status).sort()).toEqual([200, 410]);
		const winner = await results.find((r) => r.status === 200)!.json() as { deviceId: string; credential: string; gatewayId: string };
		credentials.push(winner.credential);
		expect(await published).toContainEqual(expect.objectContaining({ id: winner.deviceId, status: "approved" }));
		expect(winner.gatewayId).toBe(payload.searchParams.get("g")!);
		const info = await appGet("/api/gateway", { authorization: `Bearer ${winner.credential}` });
		expect([info.status, await info.json()]).toEqual([200, { gatewayId: winner.gatewayId, agentName: "Zig", agentIcon: null, version: VERSION }]);
		const status = await appGet("/api/device/status", { cookie: `zgw_device=${winner.credential}` });
		expect([status.status, await status.json()]).toEqual([200, { state: "approved" }]);
		expect((await appGet("/api/gateway", { authorization: `Bearer ${winner.credential}`, origin: "http://evil.example" })).status).toBe(403);
		expect((await exchange(minted.token)).status).toBe(410);
	} finally {
		observer.close();
	}
});

test("a cookie from a 4-digit app pairing still works and a browser-paired cookie is still refused", async () => {
	const status = await appGet("/api/device/status", { cookie: seeded.app });
	expect([status.status, await status.json()]).toEqual([200, { state: "approved" }]);
	expect((await appGet("/api/gateway", { cookie: seeded.app })).status).toBe(200);
	expect((await appGet("/api/device/status", { cookie: seeded.browser })).status).toBe(403);
});

test("removing an enrolled device on the web port closes its socket at once", async () => {
	const minted = await mint();
	tokens.push(minted.token);
	const enrolled = await (await exchange(minted.token)).json() as { deviceId: string; credential: string };
	credentials.push(enrolled.credential);
	const socket = new WebSocket(`${app.replace("http:", "ws:")}/ws`, { headers: { "user-agent": APP_UA, authorization: `Bearer ${enrolled.credential}` } } as unknown as string[]);
	await new Promise<void>((resolve, reject) => {
		socket.onopen = () => resolve();
		socket.onerror = () => reject(new Error("socket error"));
	});
	const closed = new Promise<number>((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error("revoked socket did not close")), 5000);
		socket.onclose = (event) => { clearTimeout(timer); resolve(event.code); };
	});
	const observer = await observeDeviceList();
	const published = observer.next((list) => !list.some((d) => d.id === enrolled.deviceId));
	try {
		const removed = await fetch(`${web}/api/devices/${enrolled.deviceId}`, { method: "DELETE", signal: AbortSignal.timeout(10_000) });
		expect(removed.status).toBe(200);
		await published;
		const code = await closed;
		expect(code).toBe(4401);
		expect((await appGet("/api/gateway", { authorization: `Bearer ${enrolled.credential}` })).status).toBe(401);
	} finally {
		observer.close();
		socket.close();
	}
});

test("exchange is limited to 10 calls per IP per minute with 429, and the log never shows a token or credential", async () => {
	const statuses: number[] = [];
	for (let i = 0; i < 12; i++) statuses.push((await exchange("z".repeat(43))).status);
	// Earlier tests in this file already made 4 exchanges from 127.0.0.1 within the minute.
	expect(statuses).toEqual([401, 401, 401, 401, 401, 401, 429, 429, 429, 429, 429, 429]);
	const limited = await exchange("z".repeat(43));
	expect(await limited.json()).toEqual({ error: "rate_limited" });
	expect(tokens.length).toBe(2);
	for (const secret of [...tokens, ...credentials, ...credentials.map((c) => c.split(".")[1]!)]) expect(output).not.toContain(secret);
});
