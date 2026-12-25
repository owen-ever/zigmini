import { afterEach, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { connect } from "node:tls";
import { pinOf } from "../../src/app-tls.ts";
import { phoneAccessItem } from "../../src/cli/access.ts";
import { APP_UA, OWN_ADDRESS, type PhoneGateway, phoneGateway, TAILSCALE_NAME, trust, tunnel } from "../fixtures/phone-gateway.ts";

// The encrypted home Wi-Fi connection, tested on real gateway processes with isolated homes and free ports.

const ADDRESS = OWN_ADDRESS ?? "127.0.0.1";
const DOMAIN = "gw.example.com";
const START_MS = 30_000;
const homeWifi = (port: number) => ({ choice: "lan", url: `http://${ADDRESS}:${port}` });

const made: PhoneGateway[] = [];
function gateway(access?: unknown): PhoneGateway {
	const g = phoneGateway(access);
	made.push(g);
	return g;
}
afterEach(async () => {
	await Promise.all(made.splice(0).map((g) => g.remove()));
});

type Answer = { status: number; json: Record<string, unknown> };
async function call(url: string, init: RequestInit & { tls?: unknown } = {}): Promise<Answer> {
	const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) } as RequestInit);
	const text = await res.text();
	return { status: res.status, json: (text.startsWith("{") ? JSON.parse(text) : { text }) as Record<string, unknown> };
}

/** The phone: requests to one of the two ports with the app's headers. */
function phone(g: PhoneGateway, encrypted: boolean, host?: string) {
	const base = encrypted ? `https://${ADDRESS}:${g.tlsPort}` : `http://${ADDRESS}:${g.plainPort}`;
	return (path: string, options: { credential?: string; body?: unknown } = {}) => call(`${base}${path}`, {
		method: options.body === undefined ? "GET" : "POST",
		headers: { "user-agent": APP_UA, "content-type": "application/json", ...(host ? { host } : {}), ...(options.credential ? { authorization: `Bearer ${options.credential}` } : {}) },
		...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
		...(encrypted ? { tls: trust(g) } : {}),
	});
}

async function qr(g: PhoneGateway): Promise<{ token: string; q: URLSearchParams }> {
	const { status, json } = await call(`${g.web}/api/enroll/tokens`, { method: "POST" });
	expect([status, json.error]).toEqual([200, undefined]);
	return { token: json.token as string, q: new URL(json.payload as string).searchParams };
}

const body = (token: string, more: object = {}) => ({ token, deviceName: "Pixel 9", model: "Pixel 9 Pro", ...more });

/** The fingerprint of the certificate a client is shown. The check is off only to look at the certificate. */
function shownPin(port: number): Promise<string> {
	return new Promise((resolve, reject) => {
		const socket = connect({ host: ADDRESS, port, rejectUnauthorized: false }, () => {
			resolve(pinOf(socket.getPeerCertificate().raw));
			socket.end();
		});
		socket.once("error", reject);
	});
}

const choose = (g: PhoneGateway, choice: string) => call(`${g.web}/api/access`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ choice }) });

test(`own domain: a proxy that connects over ${OWN_ADDRESS ? "this machine's network address" : "the loopback address (this machine has no network address)"} with http enrolls a phone as before, and only the plain port is open`, async () => {
	const g = gateway({ choice: "domain", url: `https://${DOMAIN}` });
	await g.start();
	expect(g.listening()).toEqual([Number(new URL(g.web).port), g.plainPort].sort((a, b) => a - b));
	const { token, q } = await qr(g);
	expect([q.get("v"), q.get("u"), q.get("f")]).toEqual(["1", `https://${DOMAIN}`, null]);
	const proxied = phone(g, false, DOMAIN);
	expect((await proxied("/api/enroll/ping")).json).toEqual({ ok: true });
	const enrolled = await proxied("/api/enroll/exchange", { body: body(token) });
	expect([enrolled.status, Object.keys(enrolled.json).sort()]).toEqual([200, ["credential", "deviceId", "gatewayId"]]);
	expect(await proxied("/api/device/status", { credential: enrolled.json.credential as string })).toEqual({ status: 200, json: { state: "approved" } });
	expect((await call(`${g.web}/api/access`)).json).toMatchObject({ access: { choice: "domain", url: `https://${DOMAIN}` }, problem: null });
}, START_MS);

test("home Wi-Fi: the QR code carries the fingerprint the connection shows, also after a restart, and the phone enrolls encrypted", async () => {
	const g = gateway(homeWifi);
	await g.start();
	const { token, q } = await qr(g);
	const pin = q.get("f")!;
	expect([q.get("v"), q.get("u")]).toEqual(["2", `https://${ADDRESS}:${g.tlsPort}`]);
	expect(await shownPin(g.tlsPort)).toBe(pin);
	expect((await call(`${g.web}/api/access`)).json).toMatchObject({ access: { choice: "lan", url: `https://${ADDRESS}:${g.tlsPort}` }, problem: null });
	expect(JSON.parse(readFileSync(join(g.home, "access.json"), "utf8"))).toEqual(homeWifi(g.plainPort));

	const [plain, encrypted] = [phone(g, false), phone(g, true)];
	expect(await plain("/api/enroll/exchange", { body: body(token) })).toEqual({ status: 401, json: { error: "invalid_token" } });
	const enrolled = await encrypted("/api/enroll/exchange", { body: body(token) });
	expect(enrolled.status).toBe(200);
	const credential = enrolled.json.credential as string;
	expect(await encrypted("/api/enroll/exchange", { body: body(token) })).toEqual({ status: 410, json: { error: "token_used" } });
	expect(await encrypted("/api/device/status", { credential })).toEqual({ status: 200, json: { state: "approved" } });
	expect((await plain("/api/device/status", { credential })).status).toBe(401);
	expect(await plain("/api/device/status", { credential: g.oldPhone })).toEqual({ status: 200, json: { state: "approved", reenroll: true } });
	expect((await encrypted("/api/device/status", { credential: g.oldPhone })).status).toBe(401);
	const list = await (await fetch(`${g.web}/api/devices`)).json() as { id: string; encrypted: boolean; reenroll?: boolean }[];
	expect(list.map((d) => [d.id, d.encrypted, d.reenroll])).toEqual([[g.oldPhone.split(".")[0]!, false, true], [enrolled.json.deviceId as string, true, undefined]]);
	// The accounts API and the tool permissions check the phone themselves; the port rule holds there too.
	for (const path of ["/api/app/accounts", "/api/agents/main/tool-permissions"]) {
		expect((await encrypted(path, { credential: g.oldPhone })).status, path).toBe(401);
		expect((await plain(path, { credential })).status, path).toBe(401);
	}
	expect(await encrypted("/api/app/accounts/key", { credential, body: { provider: "anthropic", key: "x" } })).toMatchObject({ status: 409, json: { error: "key_needs_secure_link" } });

	// The doctor checks the same address and trusts only the certificate of this home.
	const doctor = () => phoneAccessItem(g.home, { ZGW_LAN_TLS_PORT: String(g.tlsPort) }, "en");
	expect(await doctor()).toEqual({ id: "access", label: "External access", status: "ok", detail: `lan https://${ADDRESS}:${g.tlsPort}` });
	await g.stop();
	expect((await doctor()).status).toBe("bad");
	const other = gateway(homeWifi);
	await other.start();
	expect(await phoneAccessItem(g.home, { ZGW_LAN_TLS_PORT: String(other.tlsPort) }, "en"), "another computer's certificate").toMatchObject({ status: "bad" });
	await other.stop();
	await g.start();
	expect(await shownPin(g.tlsPort)).toBe(pin);
	expect((await qr(g)).q.get("f")).toBe(pin);
	expect((await phone(g, true)("/api/device/status", { credential })).status).toBe(200);

	const again = await phone(g, true)("/api/enroll/exchange", { body: body((await qr(g)).token, { replaces: g.oldPhone }) });
	expect(again.status).toBe(200);
	expect((await phone(g, false)("/api/device/status", { credential: g.oldPhone })).status).toBe(401);
}, START_MS);

test("home Wi-Fi: the chat socket and an image work through the encrypted port", async () => {
	const g = gateway(homeWifi);
	await g.start();
	const enrolled = await phone(g, true)("/api/enroll/exchange", { body: body((await qr(g)).token) });
	const headers = { "user-agent": APP_UA, authorization: `Bearer ${enrolled.json.credential as string}` };
	const way = await tunnel(g);
	const socket = new WebSocket(`ws://127.0.0.1:${way.port}/ws`, { headers } as unknown as string[]);
	try {
		await new Promise<void>((resolve, reject) => {
			socket.onopen = () => resolve();
			socket.onerror = () => reject(new Error("the chat socket did not open"));
		});
		const published = new Promise<unknown>((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error("no event arrived")), 5_000);
			socket.onmessage = (event) => {
				const frame = JSON.parse(String(event.data)) as { type: string; data: unknown };
				if (frame.type === "ui-language.updated") { clearTimeout(timer); resolve(frame.data); }
			};
		});
		await call(`${g.web}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: '{"language":"ko"}' });
		expect(await published).toMatchObject({ language: "ko" });
	} finally {
		socket.close();
		way.close();
	}
	const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
	const form = new FormData();
	form.set("image", new Blob([png], { type: "image/png" }), "dot.png");
	const { name } = await (await fetch(`${g.web}/api/upload`, { method: "POST", body: form })).json() as { name: string };
	const image = await fetch(`https://${ADDRESS}:${g.tlsPort}/api/media/${name}`, { headers, tls: trust(g) } as RequestInit);
	expect([image.status, Buffer.from(await image.arrayBuffer()).equals(png)]).toEqual([200, true]);
}, START_MS);

test("another program on the encrypted port, or a damaged identity file, is a problem with a text; the gateway runs and gives no QR code", async () => {
	const busy = gateway(homeWifi);
	const other = Bun.serve({ hostname: "0.0.0.0", port: busy.tlsPort, fetch: () => new Response("other") });
	const damaged = gateway(homeWifi);
	const file = join(damaged.home, "secrets", "app-tls.json");
	writeFileSync(file, "{");
	try {
		await Promise.all([busy.start(), damaged.start()]);
		for (const [g, named] of [[busy, String(busy.tlsPort)], [damaged, "app-tls.json"]] as const) {
			const access = await call(`${g.web}/api/access`);
			expect(access.status).toBe(200);
			expect(access.json.problem).toContain(named);
			const token = await call(`${g.web}/api/enroll/tokens`, { method: "POST" });
			expect([token.status, token.json]).toEqual([503, { error: "encrypted_port_unavailable", message: access.json.problem }]);
			expect((await phone(g, false)("/api/device/status", { credential: g.oldPhone })).status).toBe(200);
		}
		expect(readFileSync(file, "utf8")).toBe("{");
	} finally {
		await other.stop(true);
	}
	expect((await qr(busy)).q.get("v"), "the port is free again: no restart is needed").toBe("2");
}, START_MS);

test("an encrypted port that was taken at the start opens by itself once it is free, so enrolled phones get back in", async () => {
	const g = gateway(homeWifi);
	const other = Bun.serve({ hostname: "0.0.0.0", port: g.tlsPort, fetch: () => new Response("other") });
	try {
		await g.start({ ZGW_REMINDER_TICK_MS: "200" });
		await g.logged(`phone ports: Cannot open port ${g.tlsPort}`);
	} finally {
		await other.stop(true);
	}
	await g.logged(`phone ports: encrypted port ${g.tlsPort} is open`);
	expect(g.listening()).toContain(g.tlsPort);
}, START_MS);

test("changing the method opens and closes the encrypted port while the gateway runs, and an encrypted phone stays connected", async () => {
	const g = gateway({ choice: "tailscale", url: `http://${TAILSCALE_NAME}:1` });
	await g.start();
	const open = () => g.listening().filter((port) => port !== Number(new URL(g.web).port));
	const both = [g.plainPort, g.tlsPort].sort((a, b) => a - b);
	expect(open()).toEqual([g.plainPort]);
	// What choosing "Home Wi-Fi only" saves; the choice itself needs this machine's default route, which a test must not depend on.
	const wifi = async () => {
		writeFileSync(join(g.home, "access.json"), JSON.stringify(homeWifi(g.plainPort)));
		expect((await call(`${g.web}/api/access`)).json).toMatchObject({ access: { choice: "lan", url: `https://${ADDRESS}:${g.tlsPort}` }, problem: null });
	};
	await wifi();
	expect(open()).toEqual(both);
	expect((await choose(g, "tailscale")).json).toMatchObject({ access: { choice: "tailscale", url: `http://${TAILSCALE_NAME}:${g.plainPort}` }, problem: null });
	expect(open()).toEqual([g.plainPort]);
	await wifi();
	const enrolled = await phone(g, true)("/api/enroll/exchange", { body: body((await qr(g)).token) });
	const credential = enrolled.json.credential as string;
	await choose(g, "tailscale");
	expect(open()).toEqual(both);
	expect((await qr(g)).q.get("v")).toBe("1");
	expect((await phone(g, true)("/api/device/status", { credential })).status).toBe(200);
	expect((await phone(g, false)("/api/device/status", { credential: g.oldPhone })).json).toEqual({ state: "approved" });
	expect((await call(`${g.web}/api/devices/${enrolled.json.deviceId as string}`, { method: "DELETE" })).status).toBe(200);
	expect(open()).toEqual([g.plainPort]);
}, START_MS);

test("while nothing is chosen both ports are open and a phone enrolled before gets no notice to enroll again", async () => {
	const g = gateway();
	await g.start();
	expect(g.listening()).toEqual([Number(new URL(g.web).port), g.plainPort, g.tlsPort].sort((a, b) => a - b));
	expect(await phone(g, false)("/api/device/status", { credential: g.oldPhone })).toEqual({ status: 200, json: { state: "approved" } });
	const list = await (await fetch(`${g.web}/api/devices`)).json() as object[];
	expect(list.map((device) => "reenroll" in device)).toEqual([false]);
	expect((await call(`${g.web}/api/access`)).json).toMatchObject({ access: null, problem: null });
}, START_MS);

test("no phone port listens while the app port is off, whatever the access choice and the encrypted port say", async () => {
	const lan = gateway(homeWifi);
	await lan.start();
	expect((await phone(lan, true)("/api/enroll/exchange", { body: body((await qr(lan)).token) })).status).toBe(200);
	await lan.stop();
	const cases = [lan, gateway({ choice: "domain", url: `https://${DOMAIN}` }), gateway({ choice: "tailscale", url: `http://${TAILSCALE_NAME}:8701` }), gateway()];
	await Promise.all(cases.map(async (g) => {
		for (const off of [{ ZGW_LAN_PORT: "0" }, { ZGW_LAN_PORT: undefined }, { ZGW_LAN_PORT: "0", ZGW_LAN_TLS_PORT: undefined }]) {
			await g.start(off);
			expect(g.listening()).toEqual([Number(new URL(g.web).port)]);
			expect((await call(`${g.web}/api/access`)).json.problem).toBeNull();
			await g.stop();
		}
	}));
}, 2 * START_MS);
