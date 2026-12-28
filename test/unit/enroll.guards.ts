import { Database } from "bun:sqlite";
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { NetworkInterfaceInfo } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as DevicesModule from "../../src/devices.ts";
import type * as EnrollModule from "../../src/enroll.ts";
import type * as ApprovalModule from "../../src/enroll-approval.ts";
import type * as StoreModule from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { storeDeviceStatus } from "../fixtures/device-status.ts";

// Mutation guard tests for QR enrollment (plan Todo 14, improvement 89). They take the modules as a parameter so the
// mutation run can execute them against a mutated copy of src/. node:assert is used so a killed mutant does not fail
// the test. Limits are written as literals on purpose: a mutated constant must not move the expectation with it.

export type Modules = { enroll: typeof EnrollModule; approval: typeof ApprovalModule; devices: typeof DevicesModule; store: typeof StoreModule };
type Store = StoreModule.Store;

const APP_UA = "zigmini-android/0.9.0 (Android 16; Guard)";
const T0 = Date.parse("2026-10-15T00:00:00.000Z");
const TTL = 600_000;
const DAY = 86_400_000;
const GATEWAY = "a".repeat(32);
const LAN_URL = "http://192.168.0.7:8701";
const TLS_URL = "https://192.168.0.7:8702";
const PIN = "p".repeat(43);

async function withStore<T>(m: Modules, fn: (store: Store, dir: string) => T | Promise<T>): Promise<T> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-enroll-guard-"));
	const store = new m.store.Store(dir);
	try {
		return await fn(store, dir);
	} finally {
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

async function mint(m: Modules, store: Store, now = T0, body?: unknown, access: EnrollModule.PhoneAccess = { url: LAN_URL, pin: null, problem: null }) {
	const res = await m.enroll.createEnrollToken(
		new Request("http://127.0.0.1:8700/api/enroll/tokens", { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) }),
		{ store, now: () => now, gatewayId: GATEWAY, agentName: () => "자비스 봇", access: () => access },
	);
	return { status: res.status, json: await res.json() as { token: string; enrollmentId: string; expiresAt: string; payload: string; error?: string; message?: string } };
}

const mintEncrypted = (m: Modules, store: Store, now = T0) => mint(m, store, now, undefined, { url: TLS_URL, pin: PIN, problem: null });

async function exchange(m: Modules, store: Store, body: unknown, opts: { now?: number; headers?: Record<string, string>; limiter?: EnrollModule.RateLimiter; method?: string; encrypted?: boolean; approval?: ApprovalModule.EnrollRequests; onEnrolled?: () => void } = {}) {
	const res = await m.enroll.exchangeEnrollToken(
		new Request("http://127.0.0.1:8701/api/enroll/exchange", {
			method: opts.method ?? "POST",
			headers: { "user-agent": APP_UA, "content-type": "application/json", ...opts.headers },
			body: (opts.method ?? "POST") === "POST" ? JSON.stringify(body) : undefined,
		}),
		"10.0.0.2",
		{ store, limiter: opts.limiter ?? new m.enroll.RateLimiter(1000, 60_000), now: () => opts.now ?? T0, gatewayId: GATEWAY, encrypted: opts.encrypted ?? false, approval: opts.approval ?? null, onEnrolled: opts.onEnrolled ?? (() => {}) },
	);
	return { status: res.status, json: await res.json() as { deviceId?: string; credential?: string; gatewayId?: string; error?: string; state?: string; claim?: string; code?: string } };
}

/** Requests on the clock of the test, and the phone's question about its request. */
function approvalWorld(m: Modules, store: Store) {
	const state = { now: T0 };
	const published: string[][] = [];
	const publish = () => { published.push(store.listDevices().map((device) => device.id)); };
	const requests = new m.approval.EnrollRequests({ now: () => state.now, schedule: () => {}, changed: () => {} });
	const ask = async (claim: string | null, extra: Record<string, string> = {}, method = "GET") => {
		const res = m.enroll.enrollRequestState(new Request("https://192.168.0.7:8702/api/enroll/request", { method, headers: { "user-agent": APP_UA, ...(claim === null ? {} : { authorization: `Bearer ${claim}` }), ...extra } }),
			{ store, approval: requests, now: () => state.now, gatewayId: GATEWAY, onEnrolled: publish, removeDevice: (id) => { store.deleteDevice(id); publish(); } });
		return { status: res.status, json: await res.json() as Record<string, unknown> };
	};
	return { state, published, requests, ask };
}

const phone = (token: string) => ({ token, deviceName: "  Pixel 9  ", model: " Pixel 9 Pro " });

function headers(init: Record<string, string>): Headers {
	return new Headers(init);
}

function network(defaultName: string | null, list: Partial<NetworkInterfaceInfo>[]): EnrollModule.Network {
	return { defaultInterface: () => defaultName, interfaces: () => ({ en0: list as NetworkInterfaceInfo[], lo0: [{ address: "127.0.0.1", family: "IPv4", internal: true } as NetworkInterfaceInfo] }) };
}

type TokenRow = { id: string; token_hash: string; created_by: string; expires_at: string; used_at: string | null };

function tokenRow(dir: string): TokenRow[] {
	const db = new Database(join(dir, "gateway.sqlite"), { readonly: true });
	try {
		return db.query<TokenRow, []>("SELECT id, token_hash, created_by, expires_at, used_at FROM enroll_tokens ORDER BY created_at").all();
	} finally {
		db.close();
	}
}

function accessGuard(m: Modules): void {
	const home = mkdtempSync(join(tmpdir(), "zgw-enroll-home-"));
	const errors = console.error;
	const logged: string[] = [];
	console.error = (line: string) => { logged.push(line); };
	try {
		const lan = network("en0", [
			{ address: "fe80::1", family: "IPv6", internal: false },
			{ address: "10.9.9.9", family: "IPv4", internal: true },
			{ address: "203.0.113.5", family: "IPv4", internal: false },
			{ address: "192.168.1.20", family: "IPv4", internal: false },
		]);
		strictEqual(m.enroll.accessUrl(home, 8701, lan), "http://192.168.1.20:8701");
		strictEqual(m.enroll.accessUrl(home, 0, lan), null);
		strictEqual(m.enroll.accessUrl(home, 1, lan), "http://192.168.1.20:1");
		strictEqual(m.enroll.accessUrl(home, 8701, network(null, [{ address: "192.168.1.20", family: "IPv4", internal: false }])), null);
		strictEqual(m.enroll.accessUrl(home, 8701, network("en0", [{ address: "100.64.0.1", family: "IPv4", internal: false }])), null);
		const file = join(home, "access.json");
		writeFileSync(file, JSON.stringify({ url: "https://dm.example.com/" }));
		strictEqual(m.enroll.accessUrl(home, 8701, lan), "https://dm.example.com");
		writeFileSync(file, JSON.stringify({ url: "http://100.100.1.2:8701" }));
		strictEqual(m.enroll.accessUrl(home, 0, lan), "http://100.100.1.2:8701");
		for (const bad of ['{"url":"ftp://x"}', '{"url":7}', "{}", "null", "{nope"]) {
			writeFileSync(file, bad);
			logged.length = 0;
			strictEqual(m.enroll.accessUrl(home, 8701, lan), null, bad);
			strictEqual(logged.length, 1, bad);
			ok(logged[0]!.includes(bad === "{nope" ? "is not JSON" : "has no http(s) url"), String(logged[0]));
		}
		const priv = ["10.0.0.1", "172.16.0.1", "172.31.255.255", "192.168.0.1"];
		const pub = ["11.0.0.1", "9.0.0.1", "172.15.0.1", "172.32.0.1", "192.169.0.1", "193.168.0.1", "173.16.0.1", "fd00::1", "192.168.1"];
		for (const a of priv) strictEqual(m.enroll.isPrivateIPv4(a), true, a);
		for (const a of pub) strictEqual(m.enroll.isPrivateIPv4(a), false, a);
	} finally {
		console.error = errors;
		rmSync(home, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "enrollment-notification-fires-once-after-the-approved-device-is-stored", run: (m) => withStore(m, async (store) => {
		const { json: minted } = await mint(m, store);
		const published: StoreModule.DeviceRecord[][] = [];
		const result = await exchange(m, store, phone(minted.token), { onEnrolled: () => published.push(store.listDevices()) });
		strictEqual(result.status, 200);
		strictEqual(published.length, 1);
		deepStrictEqual(published[0]?.map((d) => [d.id, d.status]), [[result.json.deviceId, "approved"]]);
	}) },
	...(["unknown", "used", "expired", "rate-limited", "invalid-body"] as const).map((scenario): Guard<Modules> => ({
		name: `enrollment-notification-does-not-fire-for-${scenario}`,
		run: (m) => withStore(m, async (store) => {
			const { json: minted } = await mint(m, store);
			if (scenario === "used") await exchange(m, store, phone(minted.token));
			let calls = 0;
			const result = await exchange(m, store,
				scenario === "invalid-body" ? {} : phone(scenario === "unknown" ? "x".repeat(43) : minted.token), {
					now: scenario === "expired" ? T0 + TTL : T0,
					limiter: new m.enroll.RateLimiter(scenario === "rate-limited" ? 0 : 10, 60_000),
					onEnrolled: () => { calls++; },
				});
			strictEqual(result.status, { unknown: 401, used: 410, expired: 410, "rate-limited": 429, "invalid-body": 400 }[scenario]);
			strictEqual(calls, 0);
		}),
	})),
	{ name: "a-minted-token-is-43-chars-valid-ten-minutes-stored-only-as-its-hash-and-put-in-the-payload", run: (m) => withStore(m, async (store, dir) => {
		const { status, json } = await mint(m, store);
		strictEqual(status, 200);
		ok(/^[A-Za-z0-9_-]{43}$/.test(json.token), json.token.slice(0, 4));
		strictEqual(json.expiresAt, new Date(T0 + TTL).toISOString());
		const q = new URLSearchParams({ v: "1", u: LAN_URL, t: json.token, g: GATEWAY, n: "자비스 봇" });
		strictEqual(json.payload, `zigmini://enroll?${q}`);
		const url = new URL(json.payload);
		strictEqual(url.searchParams.get("v"), "1");
		const rows = tokenRow(dir);
		strictEqual(rows.length, 1);
		ok(/^[0-9a-f]{16}$/.test(rows[0]!.id), rows[0]!.id);
		strictEqual(rows[0]!.token_hash, m.devices.hashSecret(json.token));
		strictEqual(rows[0]!.created_by, "web");
		strictEqual(rows[0]!.used_at, null);
		ok(!JSON.stringify(rows).includes(json.token), "the raw token is not stored");
	}) },
	{ name: "token-creation-needs-post-and-a-known-access-url-and-checks-createdBy", run: (m) => withStore(m, async (store, dir) => {
		const get = await m.enroll.createEnrollToken(new Request("http://127.0.0.1:8700/api/enroll/tokens"), {
			store, now: () => T0, gatewayId: GATEWAY, agentName: () => "지그", access: () => ({ url: LAN_URL, pin: null, problem: null }),
		});
		strictEqual(get.status, 405);
		const unknown = await mint(m, store, T0, undefined, { url: null, pin: null, problem: null });
		deepStrictEqual([unknown.status, unknown.json.error], [503, "access_url_unknown"]);
		const closed = await mint(m, store, T0, undefined, { url: TLS_URL, pin: null, problem: "port 8702 is in use" });
		deepStrictEqual([closed.status, closed.json], [503, { error: "encrypted_port_unavailable", message: "port 8702 is in use" }]);
		strictEqual(tokenRow(dir).length, 0, "no token without an address");
		await mint(m, store, T0, { createdBy: "a" });
		await mint(m, store, T0 + 1, { createdBy: "p".repeat(16) });
		await mint(m, store, T0 + 2, { createdBy: "p".repeat(17) });
		await mint(m, store, T0 + 3, { createdBy: "Pair" });
		deepStrictEqual(tokenRow(dir).map((r) => r.created_by), ["a", "p".repeat(16), "web", "web"]);
	}) },
	{ name: "a-token-enrolls-exactly-one-approved-device-whose-bearer-credential-works", run: (m) => withStore(m, async (store) => {
		const { json: minted } = await mint(m, store);
		const first = await exchange(m, store, phone(minted.token));
		strictEqual(first.status, 200);
		strictEqual(first.json.gatewayId, GATEWAY);
		ok(/^[0-9a-f]{16}\.[0-9a-f]{64}$/.test(first.json.credential!), "credential shape");
		strictEqual(first.json.credential!.split(".")[0], first.json.deviceId);
		const device = store.getDevice(first.json.deviceId!)!;
		deepStrictEqual([device.status, device.name, device.model], ["approved", "Pixel 9", "Pixel 9 Pro"]);
		strictEqual(device.secretHash, m.devices.hashSecret(first.json.credential!.split(".")[1]!));
		const gate = m.enroll.appPortGate(store, headers({ authorization: `Bearer ${first.json.credential}`, "user-agent": APP_UA }), false);
		strictEqual("device" in gate && gate.device.id, first.json.deviceId);
		const again = await exchange(m, store, phone(minted.token));
		deepStrictEqual([again.status, again.json.error], [410, "token_used"]);
		strictEqual(store.listDevices().length, 1);
		const late = await exchange(m, store, phone(minted.token), { now: T0 + TTL + 5 });
		deepStrictEqual([late.status, late.json.error], [410, "token_used"], "a used token stays used after expiry");
	}) },
	{ name: "a-token-expires-exactly-ten-minutes-after-it-was-made", run: (m) => withStore(m, async (store) => {
		const { json: a } = await mint(m, store);
		const expired = await exchange(m, store, phone(a.token), { now: T0 + TTL });
		deepStrictEqual([expired.status, expired.json.error], [410, "token_expired"]);
		strictEqual(store.listDevices().length, 0);
		const { json: b } = await mint(m, store, T0 + 1);
		strictEqual((await exchange(m, store, phone(b.token), { now: T0 + TTL })).status, 200);
	}) },
	{ name: "unknown-malformed-browser-and-wrong-method-exchanges-create-nothing", run: (m) => withStore(m, async (store) => {
		const { json: minted } = await mint(m, store);
		const unknown = await exchange(m, store, phone("x".repeat(43)));
		deepStrictEqual([unknown.status, unknown.json.error], [401, "invalid_token"]);
		for (const body of [null, "t", { ...phone(minted.token), token: "x".repeat(42) }, { ...phone(minted.token), token: "x".repeat(44) },
			{ ...phone(minted.token), deviceName: "   " }, { ...phone(minted.token), deviceName: 7 }, { ...phone(minted.token), model: null },
			{ ...phone(minted.token), deviceName: "n".repeat(65) }, { ...phone(minted.token), model: "m".repeat(65) }]) {
			const r = await exchange(m, store, body);
			deepStrictEqual([r.status, r.json.error], [400, "invalid_body"], JSON.stringify(body));
		}
		deepStrictEqual([(await exchange(m, store, phone(minted.token), { headers: { origin: "http://evil.example" } })).status], [403]);
		deepStrictEqual([(await exchange(m, store, phone(minted.token), { headers: { "user-agent": "curl/8.7.1" } })).status], [403]);
		strictEqual((await exchange(m, store, phone(minted.token), { method: "GET" })).status, 405);
		strictEqual(store.listDevices().length, 0);
		const edge = await exchange(m, store, { token: minted.token, deviceName: "n".repeat(64), model: "" });
		strictEqual(edge.status, 200);
		deepStrictEqual([store.getDevice(edge.json.deviceId!)!.name, store.getDevice(edge.json.deviceId!)!.model], ["n".repeat(64), ""]);
		const { json: second } = await mint(m, store, T0 + 1);
		const wide = await exchange(m, store, { token: second.token, deviceName: "n", model: "m".repeat(64) });
		strictEqual(wide.status, 200);
		strictEqual(store.getDevice(wide.json.deviceId!)!.model, "m".repeat(64));
	}) },
	{ name: "exchange-allows-ten-calls-per-ip-per-minute-without-locking", run: (m) => withStore(m, async (store) => {
		const limiter = new m.enroll.RateLimiter(10, 60_000);
		for (let i = 0; i < 10; i++) strictEqual((await exchange(m, store, phone("y".repeat(43)), { limiter, now: T0 + i })).status, 401);
		const limited = await exchange(m, store, phone("y".repeat(43)), { limiter, now: T0 + 59_999 });
		deepStrictEqual([limited.status, limited.json.error], [429, "rate_limited"]);
		const { json: minted } = await mint(m, store, T0 + 60_000);
		strictEqual((await exchange(m, store, phone(minted.token), { limiter, now: T0 + 60_000 })).status, 200, "the window slides; no lockout");
		const own = new m.enroll.RateLimiter(10, 60_000);
		for (let i = 0; i < 10; i++) strictEqual(own.allow("1.1.1.1", T0), true);
		strictEqual(own.allow("1.1.1.1", T0), false);
		strictEqual(own.allow("2.2.2.2", T0), true, "another IP has its own budget");
	}) },
	{ name: "the-app-port-gate-wants-an-approved-credential-then-the-app-headers", run: (m) => withStore(m, async (store) => {
		const { json: minted } = await mint(m, store);
		const { json: enrolled } = await exchange(m, store, phone(minted.token));
		const bearer = `Bearer ${enrolled.credential}`;
		const id = (h: Record<string, string>) => {
			const g = m.enroll.appPortGate(store, headers(h), false);
			return "device" in g ? g.device.id : `${g.status}:${g.error}`;
		};
		strictEqual(m.devices.identifyRequestDevice(store, headers({})), null);
		strictEqual(m.devices.identifyRequestDevice(store, headers({ authorization: `Bearer ${"f".repeat(16)}.${"0".repeat(64)}` })), null);
		strictEqual(m.devices.identifyRequestDevice(store, headers({ cookie: `zgw_device=${enrolled.credential}` }))?.id, enrolled.deviceId);
		strictEqual(id({ "user-agent": APP_UA }), "401:device_not_approved");
		strictEqual(id({ "user-agent": APP_UA, authorization: "Bearer nope" }), "401:device_not_approved");
		strictEqual(id({ "user-agent": APP_UA, authorization: `Bearer ${enrolled.deviceId}.${"0".repeat(64)}` }), "401:device_not_approved");
		strictEqual(id({ "user-agent": "curl/8.7.1" }), "401:device_not_approved", "a missing credential is 401 even for a browser");
		strictEqual(id({ "user-agent": APP_UA, authorization: bearer }), enrolled.deviceId);
		strictEqual(id({ "user-agent": APP_UA, authorization: `bearer ${enrolled.credential}` }), enrolled.deviceId);
		strictEqual(id({ "user-agent": APP_UA, authorization: `Bearer  ${enrolled.credential}` }), "401:device_not_approved");
		strictEqual(id({ "user-agent": APP_UA, cookie: `zgw_device=${enrolled.credential}` }), enrolled.deviceId);
		strictEqual(id({ "user-agent": APP_UA, authorization: bearer, origin: "http://x" }), "403:app_only");
		strictEqual(id({ "user-agent": "Mozilla/5.0", authorization: bearer }), "403:app_only");
		storeDeviceStatus(store, enrolled.deviceId!, "denied");
		strictEqual(id({ "user-agent": APP_UA, authorization: bearer }), "401:device_not_approved");
		storeDeviceStatus(store, enrolled.deviceId!, "approved");
		store.deleteDevice(enrolled.deviceId!);
		strictEqual(id({ "user-agent": APP_UA, authorization: bearer }), "401:device_not_approved");
	}) },
	{ name: "code-paired-app-cookies-stay-valid-and-browser-paired-ones-stay-refused", run: (m) => withStore(m, async (store) => {
		const make = (name: string, status: StoreModule.DeviceStatus) => {
			const cred = m.devices.newDeviceCredentials();
			store.addDevice({ id: cred.id, name, model: null, secretHash: m.devices.hashSecret(cred.secret), code: cred.code, encrypted: false, replaces: null, now: T0 });
			storeDeviceStatus(store, cred.id, status);
			return { id: cred.id, cookie: `zgw_device=${cred.id}.${cred.secret}` };
		};
		const app = make(m.devices.APP_DEVICE_NAME, "approved");
		const browser = make("iPhone · Safari", "approved");
		const pending = make(m.devices.APP_DEVICE_NAME, "pending");
		strictEqual(store.getDevice(app.id)!.model, null);
		const gate = (cookie: string) => {
			const g = m.enroll.appPortGate(store, headers({ "user-agent": APP_UA, cookie }), false);
			return "device" in g ? g.device.id : `${g.status}:${g.error}`;
		};
		strictEqual(gate(app.cookie), app.id);
		strictEqual(gate(browser.cookie), "403:app_only");
		strictEqual(gate(pending.cookie), "401:device_not_approved");
	}) },
	{ name: "an-encrypted-address-makes-a-version-2-text-with-the-pin", run: (m) => withStore(m, async (store) => {
		const { status, json } = await mintEncrypted(m, store);
		strictEqual(status, 200);
		strictEqual(json.payload, `zigmini://enroll?${new URLSearchParams({ v: "2", u: TLS_URL, f: PIN, t: json.token, g: GATEWAY, n: "자비스 봇" })}`);
	}) },
	{ name: "a-token-is-unknown-on-the-other-port-and-stays-unused-there", run: (m) => withStore(m, async (store) => {
		const { json: second } = await mintEncrypted(m, store);
		const plain = await exchange(m, store, phone(second.token), { encrypted: false });
		deepStrictEqual([plain.status, plain.json.error], [401, "invalid_token"]);
		const { json: first } = await mint(m, store);
		const encrypted = await exchange(m, store, phone(first.token), { encrypted: true });
		deepStrictEqual([encrypted.status, encrypted.json.error], [401, "invalid_token"]);
		strictEqual(store.listDevices().length, 0);
		strictEqual((await exchange(m, store, phone(second.token), { encrypted: true })).status, 200);
		strictEqual((await exchange(m, store, phone(first.token), { encrypted: false })).status, 200);
		deepStrictEqual(store.listDevices().map((d) => d.encrypted).sort(), [false, true]);
		deepStrictEqual([(await exchange(m, store, phone(second.token), { encrypted: true })).json.error, (await exchange(m, store, phone(second.token), { encrypted: false })).json.error],
			["token_used", "invalid_token"]);
	}) },
	{ name: "a-credential-is-refused-on-the-port-it-was-not-made-for", run: (m) => withStore(m, async (store) => {
		for (const encrypted of [true, false]) {
			const { json: minted } = encrypted ? await mintEncrypted(m, store) : await mint(m, store);
			const { json: enrolled } = await exchange(m, store, phone(minted.token), { encrypted });
			const sent = headers({ "user-agent": APP_UA, authorization: `Bearer ${enrolled.credential}` });
			const right = m.enroll.appPortGate(store, sent, encrypted);
			strictEqual("device" in right && right.device.id, enrolled.deviceId);
			deepStrictEqual(m.enroll.appPortGate(store, sent, !encrypted), { status: 401, error: "device_not_approved" });
		}
	}) },
	{ name: "a-phone-that-enrolls-again-on-the-encrypted-port-names-the-registration-it-replaces", run: (m) => withStore(m, async (store) => {
		const { json: old } = await exchange(m, store, phone((await mint(m, store)).json.token));
		const { json: other } = await exchange(m, store, phone((await mint(m, store)).json.token));
		const again = async (replaces: unknown, encrypted = true) => {
			const { json: minted } = encrypted ? await mintEncrypted(m, store) : await mint(m, store);
			const result = await exchange(m, store, { ...phone(minted.token), replaces }, { encrypted });
			strictEqual(result.status, 200);
			return store.getDevice(result.json.deviceId!)!;
		};
		for (const device of [await again(`${old.deviceId}.${"0".repeat(64)}`), await again("nothing"), await again(7), await again(old.credential, false)]) {
			strictEqual(device.replaces, null, "only a credential that is right replaces, and only on the encrypted port");
		}
		const next = await again(old.credential);
		deepStrictEqual([next.replaces, next.encrypted], [old.deviceId, true]);
		ok(store.getDevice(old.deviceId!), "it stays until the phone uses the new one");
		ok(!("replaces" in m.devices.publicDevice(next, true)));
		const used = (await mintEncrypted(m, store)).json.token;
		await exchange(m, store, phone(used), { encrypted: true });
		strictEqual((await exchange(m, store, { ...phone(used), replaces: other.credential }, { encrypted: true })).status, 410);
		ok(store.getDevice(other.deviceId!), "a refused exchange removes nothing");
	}) },
	{ name: "the-first-use-removes-every-earlier-registration-of-the-phone-once-and-no-other", run: (m) => withStore(m, (store, dir) => {
		const add = (id: string, replaces: string | null) => store.addDevice({ id, name: id, model: null, secretHash: "h", code: "1234", encrypted: true, replaces, now: T0 });
		add("first", null);
		add("unused", "first");
		add("other", "gone");
		add("new", "unused");
		const ids = (from: Store) => from.listDevices().map((device) => device.id).sort();
		deepStrictEqual(ids(store), ["first", "new", "other", "unused"]);
		// After a restart the new registration still knows which ones it replaces.
		const reopened = new m.store.Store(dir);
		try {
			deepStrictEqual(reopened.finishReplacement(reopened.getDevice("new")!), ["unused", "first"]);
			deepStrictEqual([ids(reopened), reopened.getDevice("new")!.replaces, reopened.getDevice("other")!.replaces], [["new", "other"], null, "gone"]);
			deepStrictEqual(reopened.finishReplacement(reopened.getDevice("other")!), [], "one the user removed already is not reported");
			strictEqual(reopened.getDevice("other")!.replaces, null);
		} finally {
			reopened.close();
		}
	}) },
	{ name: "only-an-approved-phone-of-the-plain-port-is-asked-to-enroll-again-and-only-with-home-wi-fi", run: (m) => withStore(m, async (store) => {
		const { json: plain } = await exchange(m, store, phone((await mint(m, store)).json.token));
		const { json: encrypted } = await exchange(m, store, phone((await mintEncrypted(m, store)).json.token), { encrypted: true });
		const shown = (id: string | undefined, homeWifi: boolean) => m.devices.publicDevice(store.getDevice(id!)!, homeWifi).reenroll;
		deepStrictEqual([shown(plain.deviceId, true), shown(plain.deviceId, false), shown(encrypted.deviceId, true), shown(encrypted.deviceId, false)], [true, undefined, undefined, undefined]);
		storeDeviceStatus(store, plain.deviceId!, "denied");
		strictEqual(shown(plain.deviceId, true), undefined);
		ok(!("secretHash" in m.devices.publicDevice(store.getDevice(plain.deviceId!)!, true)));
	}) },
	{ name: "with-approval-the-phone-waits-and-gets-its-credential-only-after-it-was-allowed", run: (m) => withStore(m, async (store, dir) => {
		const world = approvalWorld(m, store);
		const { json: minted } = await mintEncrypted(m, store);
		const first = await exchange(m, store, phone(minted.token), { encrypted: true, approval: world.requests });
		deepStrictEqual([first.status, first.json.state, Object.keys(first.json).sort()], [202, "pending", ["claim", "code", "gatewayId", "msLeft", "state"]]);
		const claim = first.json.claim!;
		const [open] = world.requests.list();
		deepStrictEqual([open!.name, open!.model, open!.code, open!.enrollmentId], ["Pixel 9", "Pixel 9 Pro", first.json.code, minted.enrollmentId]);
		strictEqual(tokenRow(dir)[0]!.id, minted.enrollmentId);
		deepStrictEqual(await world.ask(claim), { status: 200, json: { state: "pending", code: first.json.code, msLeft: TTL } });
		strictEqual(store.listDevices().length, 0, "nothing is registered before the answer");
		const again = await exchange(m, store, phone(minted.token), { encrypted: true, approval: world.requests });
		deepStrictEqual([again.status, again.json.error], [410, "token_used"]);
		world.requests.answer(open!.id, true);
		strictEqual(store.listDevices().length, 0, "nor before the phone comes back");
		const got = await world.ask(claim);
		deepStrictEqual([got.status, got.json.state, got.json.gatewayId], [200, "approved", GATEWAY]);
		const device = store.getDevice(got.json.deviceId as string)!;
		deepStrictEqual([device.status, device.name, device.model, device.encrypted, device.code], ["approved", "Pixel 9", "Pixel 9 Pro", true, first.json.code]);
		ok("device" in m.enroll.appPortGate(store, headers({ "user-agent": APP_UA, authorization: `Bearer ${got.json.credential}` }), true));
		deepStrictEqual(await world.ask(claim), got, "a lost answer is given again");
		deepStrictEqual([store.listDevices().length, world.published], [1, [[got.json.deviceId as string]]]);
		world.state.now = T0 + TTL;
		deepStrictEqual(await world.ask(claim), { status: 410, json: { error: "request_ended" } });
		strictEqual(store.listDevices().length, 1);
	}) },
	{ name: "with-approval-a-denied-an-ended-and-an-unknown-request-register-nothing", run: (m) => withStore(m, async (store) => {
		const world = approvalWorld(m, store);
		const scan = async () => (await exchange(m, store, phone((await mintEncrypted(m, store)).json.token), { encrypted: true, approval: world.requests })).json.claim!;
		const denied = await scan();
		world.requests.answer(world.requests.list()[0]!.id, false);
		deepStrictEqual(await world.ask(denied), { status: 200, json: { state: "denied" } });
		const late = await scan();
		world.requests.answer(world.requests.list()[0]!.id, true);
		deepStrictEqual(await world.ask("x".repeat(43)), { status: 410, json: { error: "request_ended" } });
		deepStrictEqual(await world.ask(null), { status: 410, json: { error: "request_ended" } });
		deepStrictEqual(await world.ask(late, { origin: "http://x.example.com" }), { status: 403, json: { error: "app_only" } });
		strictEqual((await world.ask(late, {}, "POST")).status, 405);
		world.state.now = T0 + TTL;
		deepStrictEqual(await world.ask(late), { status: 410, json: { error: "request_ended" } });
		deepStrictEqual([store.listDevices().length, world.published], [0, []]);
	}) },
	{ name: "with-approval-the-old-registration-stays-when-the-new-one-is-handed-out-and-after-a-cancel", run: (m) => withStore(m, async (store) => {
		const world = approvalWorld(m, store);
		const { json: old } = await exchange(m, store, phone((await mint(m, store)).json.token));
		const { json: opened } = await exchange(m, store, { ...phone((await mintEncrypted(m, store)).json.token), replaces: old.credential }, { encrypted: true, approval: world.requests });
		world.requests.answer(world.requests.list()[0]!.id, true);
		ok(store.getDevice(old.deviceId!));
		const got = (await world.ask(opened.claim!)).json.deviceId as string;
		deepStrictEqual([store.getDevice(got)!.replaces, store.listDevices().length], [old.deviceId, 2]);
		deepStrictEqual(await world.ask(opened.claim!, {}, "DELETE"), { status: 200, json: { ok: true } });
		deepStrictEqual(store.listDevices().map((device) => device.id), [old.deviceId]);
		deepStrictEqual(world.published.at(-1), [old.deviceId]);
		deepStrictEqual(await world.ask(opened.claim!, {}, "DELETE"), { status: 410, json: { error: "request_ended" } });
		deepStrictEqual(await world.ask(opened.claim!), { status: 410, json: { error: "request_ended" } });
		strictEqual(world.published.length, 2);
	}) },
	{ name: "cancel-is-for-the-app-with-its-own-claim-and-removes-no-registration-before-one-was-collected", run: (m) => withStore(m, async (store) => {
		const world = approvalWorld(m, store);
		const { json: opened } = await exchange(m, store, phone((await mintEncrypted(m, store)).json.token), { encrypted: true, approval: world.requests });
		for (const claim of ["x".repeat(43), null]) deepStrictEqual(await world.ask(claim, {}, "DELETE"), { status: 410, json: { error: "request_ended" } });
		deepStrictEqual(await world.ask(opened.claim!, { origin: "http://x.example.com" }, "DELETE"), { status: 403, json: { error: "app_only" } });
		strictEqual(world.requests.list().length, 1);
		deepStrictEqual(await world.ask(opened.claim!, {}, "DELETE"), { status: 200, json: { ok: true } });
		deepStrictEqual([world.requests.list(), world.published], [[], []]);
	}) },
	{ name: "opening-a-database-drops-the-requests-an-earlier-version-left-and-keeps-the-devices", run: (m) => withStore(m, (store, dir) => {
		for (const [id, status] of [["a", "pending"], ["b", "approved"], ["c", "denied"]] as const) {
			store.addDevice({ id, name: id, model: null, secretHash: "h", code: "1234", encrypted: false, replaces: null, now: T0 });
			storeDeviceStatus(store, id, status);
		}
		const next = new m.store.Store(dir);
		try {
			deepStrictEqual(next.listDevices().map((d) => d.id).sort(), ["b", "c"]);
		} finally {
			next.close();
		}
	}) },
	{ name: "an-old-database-gets-the-encrypted-columns-and-its-tokens-and-phones-stay-plain", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-enroll-guard-"));
		try {
			const token = "o".repeat(43);
			const old = new Database(join(dir, "gateway.sqlite"), { create: true });
			old.exec("CREATE TABLE devices (id TEXT PRIMARY KEY, name TEXT NOT NULL, secret_hash TEXT NOT NULL, code TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, last_seen TEXT, model TEXT)");
			old.exec("INSERT INTO devices VALUES ('0123456789abcdef', 'Pixel', 'h', '1234', 'approved', '2026-01-01T00:00:00.000Z', NULL, 'Pixel')");
			old.exec("CREATE TABLE enroll_tokens (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT, created_by TEXT NOT NULL)");
			old.query("INSERT INTO enroll_tokens VALUES ('t', ?, ?, ?, NULL, 'web')").run(m.devices.hashSecret(token), new Date(T0).toISOString(), new Date(T0 + TTL).toISOString());
			old.close();
			new m.store.Store(dir).close();
			const store = new m.store.Store(dir);
			try {
				deepStrictEqual([store.getDevice("0123456789abcdef")!.encrypted, store.getDevice("0123456789abcdef")!.replaces], [false, null]);
				strictEqual((await exchange(m, store, phone(token), { encrypted: true })).status, 401);
				strictEqual((await exchange(m, store, phone(token))).status, 200);
			} finally {
				store.close();
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "an-old-database-gets-the-model-column-and-keeps-its-device-hashes", run: (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-enroll-guard-"));
		try {
			const old = new Database(join(dir, "gateway.sqlite"), { create: true });
			old.exec("CREATE TABLE devices (id TEXT PRIMARY KEY, name TEXT NOT NULL, secret_hash TEXT NOT NULL, code TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, last_seen TEXT)");
			const secret = "b".repeat(64);
			old.query("INSERT INTO devices VALUES ('0123456789abcdef', ?, ?, '1234', 'approved', '2026-01-01T00:00:00.000Z', NULL)").run(m.devices.APP_DEVICE_NAME, m.devices.hashSecret(secret));
			old.close();
			for (let open = 0; open < 2; open++) {
				const store = new m.store.Store(dir);
				try {
					const device = store.getDevice("0123456789abcdef")!;
					deepStrictEqual([device.secretHash, device.model], [m.devices.hashSecret(secret), null]);
					const g = m.enroll.appPortGate(store, headers({ "user-agent": APP_UA, cookie: `zgw_device=0123456789abcdef.${secret}` }), false);
					ok("device" in g, `cookie valid after open ${open}`);
				} finally {
					store.close();
				}
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "tokens-that-ended-a-day-ago-are-dropped-when-a-new-one-is-made", run: (m) => withStore(m, async (store, dir) => {
		const { json: old } = await mint(m, store);
		await mint(m, store, T0 + TTL + DAY);
		strictEqual(tokenRow(dir).length, 2, "exactly one day after expiry is kept");
		strictEqual((await exchange(m, store, phone(old.token), { now: T0 + TTL + DAY })).json.error, "token_expired");
		await mint(m, store, T0 + TTL + DAY + 1);
		strictEqual(tokenRow(dir).length, 2);
		strictEqual((await exchange(m, store, phone(old.token), { now: T0 + TTL + DAY + 1 })).json.error, "invalid_token");
	}) },
	{ name: "the-access-url-comes-from-access-json-else-the-default-route-private-ipv4", run: accessGuard },
	{ name: "the-shipped-limits-are-ten-per-minute-and-ten-minute-tokens", run: (m) => {
		deepStrictEqual([m.enroll.EXCHANGE_LIMIT, m.enroll.EXCHANGE_WINDOW_MS, m.enroll.ENROLL_TOKEN_TTL_MS], [10, 60_000, 600_000]);
	} },
	{ name: "the-gateway-id-is-made-once", run: (m) => withStore(m, (store) => {
		const id = m.enroll.gatewayId(store);
		ok(/^[0-9a-f]{32}$/.test(id), id);
		strictEqual(m.enroll.gatewayId(store), id);
		strictEqual(store.getSetting("gateway.id"), id);
		store.setSetting("gateway.id", "kept");
		strictEqual(m.enroll.gatewayId(store), "kept");
	}) },
];


export const DEVICE_LIST_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/enroll.ts", anchor: "if (result !== \"enrolled\") return refusedToken(result);", lines: 2 },
	{ file: "src/enroll.ts", anchor: "switch (refusal) {" },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/enroll.ts", anchor: "export const ENROLL_TOKEN_TTL_MS", lines: 4 },
	{ file: "src/enroll.ts", anchor: "export function gatewayId(" },
	{ file: "src/enroll.ts", anchor: "export function enrollPayload(" },
	// The pruning line above this span only bounds memory; allow() answers the same with or without it.
	{ file: "src/enroll.ts", anchor: "const recent = (this.hits.get(key)", lines: 5 },
	{ file: "src/enroll.ts", anchor: "export function isPrivateIPv4(" },
	{ file: "src/enroll.ts", anchor: "export function accessUrl(" },
	{ file: "src/enroll.ts", anchor: "export async function createEnrollToken(" },
	{ file: "src/enroll.ts", anchor: "export function parseExchange(" },
	{ file: "src/enroll.ts", anchor: "export function refusedAsBrowser(" },
	{ file: "src/enroll.ts", anchor: "export async function exchangeEnrollToken(" },
	{ file: "src/enroll.ts", anchor: "export function enrollRequestState(" },
	{ file: "src/enroll.ts", anchor: "export function appPortGate(" },
	{ file: "src/devices.ts", anchor: "function parseCredential(" },
	{ file: "src/devices.ts", anchor: "export function readBearer(" },
	{ file: "src/devices.ts", anchor: "function verifiedDevice(" },
	{ file: "src/devices.ts", anchor: "export function publicDevice(" },
	{ file: "src/store.ts", anchor: "PRAGMA table_info(devices)", lines: 4 },
	{ file: "src/store.ts", anchor: "createEnrollToken(token:" },
	{ file: "src/store.ts", anchor: "addDevice(device: {" },
	{ file: "src/store.ts", anchor: "finishReplacement(device: " },
	{ file: "src/store.ts", anchor: "consumeEnrollToken(tokenHash: string" },
	{ file: "src/store.ts", anchor: "enrollDevice(tokenHash: string" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	enroll: await import(join(src, "enroll.ts")),
	approval: await import(join(src, "enroll-approval.ts")),
	devices: await import(join(src, "devices.ts")),
	store: await import(join(src, "store.ts")),
}) as Modules;
