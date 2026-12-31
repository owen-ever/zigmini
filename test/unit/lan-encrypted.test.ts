import { afterEach, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { connect as connectTcp } from "node:net";
import { dirname, join } from "node:path";
import { connect } from "node:tls";
import { pinOf } from "../../src/app-tls.ts";
import { phoneAccessItem } from "../../src/cli/access.ts";
import { APP_UA, OWN_ADDRESS, type PhoneGateway, phoneGateway, proxyIdentity, reverseProxy, TAILSCALE_NAME, trust, tunnel } from "../fixtures/phone-gateway.ts";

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

/** Requests to one address with the app's headers. */
function client(base: string, more: { host?: string; tls?: unknown } = {}) {
	const { host, tls } = more;
	return (path: string, options: { credential?: string; body?: unknown; method?: string } = {}) => call(`${base}${path}`, {
		method: options.method ?? (options.body === undefined ? "GET" : "POST"),
		headers: { "user-agent": APP_UA, "content-type": "application/json", ...(host ? { host } : {}), ...(options.credential ? { authorization: `Bearer ${options.credential}` } : {}) },
		...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
		...(tls ? { tls } : {}),
	});
}

/** The phone, on one of the two ports. */
const phone = (g: PhoneGateway, encrypted: boolean, host?: string) => encrypted ? client(`https://${ADDRESS}:${g.tlsPort}`, { host, tls: trust(g) }) : client(`http://${ADDRESS}:${g.plainPort}`, { host });

/** The ports of the phones that are open, as the system sees them. */
const openPorts = (g: PhoneGateway) => g.listening().filter((port) => port !== Number(new URL(g.web).port));

/** Another device that connects to the plain port finds no program there. */
async function plainClosed(g: PhoneGateway, when?: string): Promise<void> {
	expect(openPorts(g), when).not.toContain(g.plainPort);
	expect(await phone(g, false)("/api/enroll/ping").then(() => "answered", (error: { code?: string }) => error.code), when).toBe("ConnectionRefused");
}

async function qr(g: PhoneGateway): Promise<{ token: string; q: URLSearchParams }> {
	const { status, json } = await call(`${g.web}/api/enroll/tokens`, { method: "POST" });
	expect([status, json.error]).toEqual([200, undefined]);
	return { token: json.token as string, q: new URL(json.payload as string).searchParams };
}

const body = (token: string, more: object = {}) => ({ token, deviceName: "Pixel 9", model: "Pixel 9 Pro", ...more });

type Listed = { id: string; name: string; code: string; status: string; enrollmentId?: string; encrypted: boolean; reenroll?: boolean };
const devices = async (g: PhoneGateway) => await (await fetch(`${g.web}/api/devices`, { signal: AbortSignal.timeout(10_000) })).json() as Listed[];
const decide = (g: PhoneGateway, id: string, answer: "approve" | "deny", headers: Record<string, string> = {}) => call(`${g.web}/api/devices/${id}/${answer}`, { method: "POST", headers });

/** Scans a new QR code; the phone then waits to be allowed. */
async function scan(g: PhoneGateway, more: object = {}): Promise<{ claim: string; code: string; request: Listed }> {
	const minted = await call(`${g.web}/api/enroll/tokens`, { method: "POST" });
	const answer = await phone(g, true)("/api/enroll/exchange", { body: body(minted.json.token as string, more) });
	expect([answer.status, answer.json.state]).toEqual([202, "pending"]);
	const request = (await devices(g)).find((row) => row.enrollmentId === minted.json.enrollmentId)!;
	expect([request.status, request.code]).toEqual(["pending", answer.json.code as string]);
	return { claim: answer.json.claim as string, code: answer.json.code as string, request };
}

/** Scans, is allowed on the computer and collects the credential. */
async function enrollAllowed(g: PhoneGateway, more: object = {}): Promise<Answer> {
	const { claim, request } = await scan(g, more);
	expect(await decide(g, request.id, "approve")).toEqual({ status: 200, json: { ok: true } });
	return await phone(g, true)("/api/enroll/request", { credential: claim });
}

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

const choose = (g: PhoneGateway, choice: string, domain?: string) =>
	call(`${g.web}/api/access`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ choice, domain }) });

/** What choosing "Home Wi-Fi only" saves; the choice itself needs this machine's default route, which a test must not depend on. */
async function chooseHomeWifi(g: PhoneGateway): Promise<void> {
	writeFileSync(join(g.home, "access.json"), JSON.stringify(homeWifi(g.plainPort)));
	expect((await call(`${g.web}/api/access`)).json).toMatchObject({ access: { choice: "lan", url: `https://${ADDRESS}:${g.tlsPort}` }, problem: null });
}

const savedChoice = (g: PhoneGateway) => (JSON.parse(readFileSync(join(g.home, "access.json"), "utf8")) as { choice: string }).choice;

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

	expect(openPorts(g)).toEqual([g.tlsPort]);
	await plainClosed(g);
	const encrypted = phone(g, true);
	expect((await encrypted("/api/enroll/exchange", { body: body(token) })).status).toBe(202);
	const [waiting] = await devices(g);
	expect(await decide(g, waiting!.id, "deny")).toEqual({ status: 200, json: { ok: true } });
	const enrolled = await enrollAllowed(g);
	expect([enrolled.status, enrolled.json.state]).toEqual([200, "approved"]);
	const credential = enrolled.json.credential as string;
	expect(await encrypted("/api/enroll/exchange", { body: body(token) })).toEqual({ status: 410, json: { error: "token_used" } });
	expect(await encrypted("/api/device/status", { credential })).toEqual({ status: 200, json: { state: "approved" } });
	expect((await encrypted("/api/device/status", { credential: g.oldPhone })).status).toBe(401);
	expect((await devices(g)).map((d) => [d.id, d.encrypted, d.reenroll])).toEqual([[g.oldPhone.split(".")[0]!, false, true], [enrolled.json.deviceId as string, true, undefined]]);
	expect(await encrypted("/api/app/accounts/key", { credential, body: { provider: "anthropic", key: "x" } })).toMatchObject({ status: 409, json: { error: "key_needs_secure_link" } });

	// The doctor checks the same address and trusts only the certificate of this home.
	const doctor = () => phoneAccessItem(g.home, g.tlsPort, "en");
	expect(await doctor()).toEqual({ id: "access", label: "External access", status: "ok", detail: `lan https://${ADDRESS}:${g.tlsPort}` });
	await g.stop();
	expect((await doctor()).status).toBe("bad");
	const other = gateway(homeWifi);
	await other.start();
	expect(await phoneAccessItem(g.home, other.tlsPort, "en"), "another computer's certificate").toMatchObject({ status: "bad" });
	await other.stop();
	await g.start();
	expect(await shownPin(g.tlsPort)).toBe(pin);
	expect((await qr(g)).q.get("f")).toBe(pin);
	expect((await phone(g, true)("/api/device/status", { credential })).status).toBe(200);
	await plainClosed(g, "after a restart");
}, START_MS);

test("while both ports are open each takes only the tokens and credentials of its own kind, and an earlier registration goes when the new one is first used", async () => {
	const g = gateway(homeWifi);
	await g.start();
	const enrolled = await enrollAllowed(g);
	const again = await enrollAllowed(g, { replaces: g.oldPhone });
	const { token } = await qr(g);
	const { claim } = await scan(g);
	// Tailscale opens the plain port, and the encrypted one stays open for its phones.
	expect((await choose(g, "tailscale")).status).toBe(200);
	const [plain, encrypted] = [phone(g, false), phone(g, true)];
	expect(await plain("/api/enroll/exchange", { body: body(token) })).toEqual({ status: 401, json: { error: "invalid_token" } });
	expect((await plain("/api/enroll/request", { credential: claim })).status, "the plain port knows no requests").toBe(401);
	expect((await plain("/api/enroll/request", { credential: claim, method: "DELETE" })).status).toBe(401);
	// The accounts API and the tool permissions check the phone themselves; the port rule holds there too.
	for (const path of ["/api/device/status", "/api/app/accounts", "/api/agents/main/tool-permissions"]) {
		expect((await encrypted(path, { credential: g.oldPhone })).status, path).toBe(401);
		expect((await plain(path, { credential: enrolled.json.credential as string })).status, path).toBe(401);
	}
	await g.stop();
	await g.start();
	const old = () => phone(g, false)("/api/device/status", { credential: g.oldPhone });
	expect(await old(), "until the phone uses the new credential, also over a restart").toEqual({ status: 200, json: { state: "approved" } });
	// The tool permissions check the phone themselves; the first request may be one of theirs.
	await phone(g, true)("/api/agents/main/tool-permissions", { credential: again.json.credential as string });
	expect((await old()).status).toBe(401);
	expect((await devices(g)).map((row) => row.id)).toEqual([enrolled.json.deviceId as string, again.json.deviceId as string]);
}, START_MS);

test("cancel on the phone takes the request back while it waits, after it was allowed and after the credential was collected; the old registration stays", async () => {
	const g = gateway(homeWifi);
	await g.start();
	const ended = { status: 410, json: { error: "request_ended" } };
	const request = (claim: string, method = "GET") => phone(g, true)("/api/enroll/request", { credential: claim, method });
	const onlyOld = async (when: string) => {
		expect((await devices(g)).map((row) => row.id), when).toEqual([g.oldPhone.split(".")[0]!]);
	};
	for (const when of ["pending", "allowed", "collected"]) {
		const { claim, request: open } = await scan(g, { replaces: g.oldPhone });
		if (when !== "pending") await decide(g, open.id, "approve");
		const credential = when === "collected" ? (await request(claim)).json.credential as string : null;
		const before = (await devices(g)).length;
		expect(await request("x".repeat(43), "DELETE"), when).toEqual(ended);
		expect((await devices(g)).length, when).toBe(before);
		expect(await request(claim, "DELETE"), when).toEqual({ status: 200, json: { ok: true } });
		await onlyOld(when);
		expect(await request(claim, "DELETE"), when).toEqual(ended);
		expect(await request(claim), when).toEqual(ended);
		expect(await decide(g, open.id, "approve"), when).toEqual({ status: 409, json: { error: "request_ended" } });
		if (credential !== null) expect((await phone(g, true)("/api/device/status", { credential })).status).toBe(401);
		await onlyOld(when);
	}
	await choose(g, "tailscale");
	expect((await phone(g, false)("/api/device/status", { credential: g.oldPhone })).status, "where the plain port is open the old registration still works").toBe(200);
}, START_MS);

test("a cancel after the phone connected closes its chat socket", async () => {
	const g = gateway(homeWifi);
	await g.start();
	const { claim, request } = await scan(g);
	await decide(g, request.id, "approve");
	const { json } = await phone(g, true)("/api/enroll/request", { credential: claim });
	const way = await tunnel(g);
	const socket = new WebSocket(`ws://127.0.0.1:${way.port}/ws`, { headers: { "user-agent": APP_UA, authorization: `Bearer ${json.credential as string}` } } as unknown as string[]);
	try {
		await new Promise<void>((resolve, reject) => { socket.onopen = () => resolve(); socket.onerror = () => reject(new Error("the chat socket did not open")); });
		const closed = new Promise<number>((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error("the chat socket stayed open")), 5_000);
			socket.onclose = (event) => { clearTimeout(timer); resolve(event.code); };
		});
		expect((await phone(g, true)("/api/enroll/request", { credential: claim, method: "DELETE" })).status).toBe(200);
		expect(await closed).toBe(4401);
	} finally {
		socket.close();
		way.close();
	}
}, START_MS);

test("home Wi-Fi: the chat socket and an image work through the encrypted port", async () => {
	const g = gateway(homeWifi);
	await g.start();
	const enrolled = await enrollAllowed(g);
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
			await plainClosed(g, "the plain port is no way out");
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

test("changing the method opens and closes both ports while the gateway runs, and an encrypted phone stays connected", async () => {
	const g = gateway({ choice: "tailscale", url: `http://${TAILSCALE_NAME}:1` });
	await g.start();
	const open = () => openPorts(g);
	const both = [g.plainPort, g.tlsPort].sort((a, b) => a - b);
	expect(open()).toEqual([g.plainPort]);
	await chooseHomeWifi(g);
	expect(open()).toEqual([g.tlsPort]);
	expect((await choose(g, "tailscale")).json).toMatchObject({ access: { choice: "tailscale", url: `http://${TAILSCALE_NAME}:${g.plainPort}` }, problem: null });
	expect(open()).toEqual([g.plainPort]);
	await chooseHomeWifi(g);
	const { claim, request } = await scan(g);
	await choose(g, "tailscale");
	expect(open(), "a phone that waits to be allowed asks on this port").toEqual(both);
	await decide(g, request.id, "approve");
	const enrolled = await phone(g, true)("/api/enroll/request", { credential: claim });
	const credential = enrolled.json.credential as string;
	expect(open()).toEqual(both);
	expect((await qr(g)).q.get("v")).toBe("1");
	expect((await phone(g, true)("/api/device/status", { credential })).status).toBe(200);
	expect((await phone(g, false)("/api/device/status", { credential: g.oldPhone })).json).toEqual({ state: "approved" });
	await chooseHomeWifi(g);
	expect(open(), "an encrypted phone does not keep the plain port open").toEqual([g.tlsPort]);
	await choose(g, "tailscale");
	expect((await call(`${g.web}/api/devices/${enrolled.json.deviceId as string}`, { method: "DELETE" })).status).toBe(200);
	expect(open()).toEqual([g.plainPort]);
	await chooseHomeWifi(g);
	const last = await scan(g);
	await choose(g, "tailscale");
	expect(await phone(g, true)("/api/enroll/request", { credential: last.claim, method: "DELETE" }), "the port closes because of this request, and its answer still arrives").toEqual({ status: 200, json: { ok: true } });
	expect(open()).toEqual([g.plainPort]);
}, START_MS);

/** A phone's chat, open; `ended` tells whether it is closed within 5 s, `hears` waits for the next event of a kind. */
async function openChat(url: string, credential: string, tls?: object) {
	const socket = new WebSocket(url, { headers: { "user-agent": APP_UA, authorization: `Bearer ${credential}` }, ...(tls ? { tls } : {}) } as unknown as string[]);
	await new Promise<void>((resolve, reject) => { socket.onopen = () => resolve(); socket.onerror = () => reject(new Error("the chat socket did not open")); });
	const closed = new Promise<string>((resolve) => { socket.onclose = () => resolve("ended"); });
	const within = async (wanted: Promise<string>, late: string) => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		try { return await Promise.race([wanted, new Promise<string>((resolve) => { timer = setTimeout(() => resolve(late), 5_000); })]); } finally { clearTimeout(timer); }
	};
	return {
		close: () => socket.close(),
		ended: () => within(closed, "still open"),
		hears: (type: string) => within(new Promise<string>((resolve) => {
			socket.addEventListener("message", ({ data }) => { if ((JSON.parse(String(data)) as { type: string }).type === type) resolve(type); });
		}), "nothing"),
	};
}

test("home Wi-Fi to own domain and back while the gateway runs: a proxy on another device gets in only with the domain, and a chat that was open through it ends, while an encrypted phone goes on", async () => {
	const g = gateway(homeWifi);
	await g.start({ NODE_TLS_REJECT_UNAUTHORIZED: "0" });
	const encrypted = await enrollAllowed(g);
	const [proxy, way] = await Promise.all([reverseProxy(g), tunnel(g)]);
	const tls = { rejectUnauthorized: false };
	const through = client(proxy.url, { tls });
	const status = () => through("/api/device/status", { credential: g.oldPhone });
	const chats: { close(): void }[] = [];
	try {
		const own = await openChat(`ws://127.0.0.1:${way.port}/ws`, encrypted.json.credential as string);
		chats.push(own);
		await expect(status()).rejects.toThrow();
		const both = [g.plainPort, g.tlsPort].sort((a, b) => a - b);
		expect(await choose(g, "domain", proxy.url)).toEqual({ status: 200, json: { access: { choice: "domain", url: proxy.url }, problem: null } });
		expect(openPorts(g)).toEqual(both);
		expect(await status()).toEqual({ status: 200, json: { state: "approved" } });

		const chat = await openChat(`${proxy.url.replace("https", "wss")}/ws`, g.oldPhone, tls);
		chats.push(chat);
		await chooseHomeWifi(g);
		expect(await chat.ended(), "a chat that stays open would get no event any more").toBe("ended");
		expect(openPorts(g)).toEqual([g.tlsPort]);
		await plainClosed(g);
		await expect(status()).rejects.toThrow();
		const heard = own.hears("ui-language.updated");
		await call(`${g.web}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: '{"language":"ko"}' });
		expect(await heard, "the encrypted phone stays connected all the time").toBe("ui-language.updated");

		expect((await choose(g, "domain", proxy.url)).status).toBe(200);
		expect(openPorts(g)).toEqual(both);
		expect(await status()).toEqual({ status: 200, json: { state: "approved" } });
		const { token, q } = await qr(g);
		expect([q.get("v"), q.get("u")]).toEqual(["1", proxy.url]);
		expect((await through("/api/enroll/exchange", { body: body(token) })).status).toBe(200);
	} finally {
		for (const chat of chats) chat.close();
		way.close();
		proxy.close();
	}
}, START_MS);

test("while a domain is checked the closed app port answers that one question alone, it closes after a failure, a time-out and a check nobody waits for, and another method chosen meanwhile gets the port", async () => {
	const g = gateway(homeWifi);
	await g.start({ NODE_TLS_REJECT_UNAUTHORIZED: "0" });
	const plain = phone(g, false);
	const refused = { status: 503, json: { text: "" } };
	/** What a phone and another device get on the port while the check runs. */
	const others = async (question: URL) => {
		const asked = `${question.pathname}${question.search}`;
		expect(openPorts(g)).toEqual([g.plainPort, g.tlsPort].sort((a, b) => a - b));
		for (const path of ["/api/enroll/ping", `/api/enroll/ping?check=${"x".repeat(43)}`, `/api/device/status${question.search}`, "/app/zigmini.apk?t=x", "/"]) {
			expect(await plain(path, { credential: g.oldPhone }), path).toEqual(refused);
		}
		expect(await plain(asked, { method: "POST" })).toEqual(refused);
		expect(await plain("/api/enroll/exchange", { body: body("x".repeat(43)) })).toEqual(refused);
		const chat = new WebSocket(`ws://${ADDRESS}:${g.plainPort}/ws`, { headers: { "user-agent": APP_UA, authorization: `Bearer ${g.oldPhone}` } } as unknown as string[]);
		expect(await new Promise<string>((resolve) => { chat.onopen = () => resolve("open"); chat.onclose = () => resolve("refused"); })).toBe("refused");
	};
	let during: (question: URL) => Response | Promise<Response> = () => { throw new Error("no check runs"); };
	const { key, cert } = proxyIdentity(g);
	const proxy = Bun.serve({ hostname: "127.0.0.1", port: 0, tls: { key, cert }, fetch: (req) => during(new URL(req.url)) });
	const domain = `https://localhost:${proxy.port}`;
	/** Runs one check; `cut` resolves when the gateway ends a connection that another device holds open on the port meanwhile. */
	const check = async <T>(answer: typeof during, ask: () => Promise<T>): Promise<T> => {
		const cut = Promise.withResolvers<void>();
		let seen: unknown = "nobody asked";
		during = async (question) => {
			seen = await others(question).then(() => "nothing", (error: unknown) => error);
			const idle = connectTcp(g.plainPort, ADDRESS);
			idle.on("error", () => {});
			idle.on("close", () => cut.resolve());
			await new Promise<void>((resolve) => { idle.on("connect", resolve); });
			return await answer(question);
		};
		const answered = await ask();
		expect(seen).toBe("nothing");
		await cut.promise;
		return answered;
	};
	try {
		const bad = () => new Response("bad gateway", { status: 502 });
		const never = () => new Promise<Response>(() => {});
		for (const [end, answer] of [["a failure", bad], ["a time-out", never]] as const) {
			expect(await check(answer, () => choose(g, "domain", domain)), end).toMatchObject({ status: 502, json: { error: "ping_failed" } });
			await plainClosed(g, end);
			expect(savedChoice(g), end).toBe("lan");
		}
		const left = new AbortController();
		await check(() => { left.abort(); return bad(); }, async () => {
			await expect(fetch(`${g.web}/api/access`, { method: "POST", signal: left.signal, body: JSON.stringify({ choice: "domain", domain }) })).rejects.toThrow();
		});
		await plainClosed(g, "the page that asked is gone");
		expect(savedChoice(g)).toBe("lan");

		const meanwhile = async () => {
			expect((await choose(g, "tailscale")).status).toBe(200);
			return bad();
		};
		expect((await check(meanwhile, () => choose(g, "domain", domain))).status).toBe(502);
		expect([savedChoice(g), openPorts(g)]).toEqual(["tailscale", [g.plainPort]]);
		expect((await plain("/api/device/status", { credential: g.oldPhone })).status).toBe(200);
		await chooseHomeWifi(g);

		// The proxy names the domain as Host, which the gateway does not know before the domain is saved.
		const forward = (question: URL) => fetch(`http://${ADDRESS}:${g.plainPort}${question.pathname}${question.search}`, { headers: { host: DOMAIN } });
		expect(await check(forward, () => choose(g, "domain", domain))).toEqual({ status: 200, json: { access: { choice: "domain", url: domain }, problem: null } });
		expect([savedChoice(g), openPorts(g)]).toEqual(["domain", [g.plainPort]]);
		expect((await plain("/api/device/status", { credential: g.oldPhone })).status).toBe(200);
	} finally {
		await proxy.stop(true);
	}
}, START_MS);

test("`zigmini setup` checks a new domain on a gateway that runs with home Wi-Fi: the app port is open for it by then", async () => {
	const g = gateway(homeWifi);
	await g.start();
	const proxy = await reverseProxy(g);
	try {
		writeFileSync(join(g.home, "access.json"), JSON.stringify({ choice: "domain", url: proxy.url }));
		const script = `const { systemSetupDeps } = await import(${JSON.stringify(join(import.meta.dir, "../../src/cli/setup.ts"))}); console.log(JSON.stringify(await systemSetupDeps("0.0.0-test").ping(${JSON.stringify(proxy.url)})));`;
		const setup = Bun.spawn([process.execPath, "-e", script], {
			cwd: dirname(g.home), stdin: "ignore", stdout: "pipe", stderr: "inherit",
			env: { PATH: "/usr/bin:/bin", HOME: dirname(g.home), ZIGMINI_HOME: g.home, ZGW_HOME: g.home, ZGW_PORT: new URL(g.web).port, ZGW_LAN_PORT: String(g.plainPort), NODE_TLS_REJECT_UNAUTHORIZED: "0" },
		});
		expect(JSON.parse(await new Response(setup.stdout).text())).toEqual({ ok: true });
		expect(openPorts(g)).toEqual([g.plainPort]);
	} finally {
		proxy.close();
	}
}, START_MS);

test("while nothing is chosen both ports are open, so a proxy set up by hand on another device still leads a phone enrolled before to the gateway", async () => {
	const g = gateway();
	await g.start();
	expect(openPorts(g)).toEqual([g.plainPort, g.tlsPort].sort((a, b) => a - b));
	const proxy = await reverseProxy(g);
	try {
		const through = client(proxy.url, { tls: { rejectUnauthorized: false } });
		expect(await through("/api/device/status", { credential: g.oldPhone })).toEqual({ status: 200, json: { state: "approved" } });
	} finally {
		proxy.close();
	}
	const list = await (await fetch(`${g.web}/api/devices`)).json() as object[];
	expect(list.map((device) => "reenroll" in device)).toEqual([false]);
	expect((await call(`${g.web}/api/access`)).json).toMatchObject({ access: null, problem: null });
}, START_MS);

test("no phone port listens while the app port is off, whatever the access choice and the encrypted port say", async () => {
	const lan = gateway(homeWifi);
	await lan.start();
	expect((await enrollAllowed(lan)).status).toBe(200);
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

test("two phones at once: each waits with its own number and gets its own answer, only from the computer itself", async () => {
	const g = gateway(homeWifi);
	await g.start();
	const ask = (claim: string) => phone(g, true)("/api/enroll/request", { credential: claim });
	const [one, two] = [await scan(g), await scan(g, { deviceName: "Galaxy" })];
	expect((await ask(one.claim)).json).toMatchObject({ state: "pending", code: one.code });
	expect((await devices(g)).filter((row) => row.status === "pending").map((row) => row.name).sort()).toEqual(["Galaxy", "Pixel 9"]);
	const proxied: Record<string, string>[] = [{ "x-forwarded-for": "192.0.2.7" }, { "tailscale-user-login": "x" }];
	for (const headers of proxied) {
		expect(await decide(g, one.request.id, "approve", headers)).toMatchObject({ status: 403, json: { code: "mac_only" } });
		expect(await decide(g, one.request.id, "deny", headers)).toMatchObject({ status: 403 });
	}
	expect((await ask(one.claim)).json.state).toBe("pending");
	await decide(g, one.request.id, "approve");
	expect((await devices(g)).find((row) => row.id === one.request.id)?.status).toBe("accepted");
	expect((await ask(two.claim)).json.state).toBe("pending");
	await decide(g, two.request.id, "deny");
	expect(await ask(two.claim)).toEqual({ status: 200, json: { state: "denied" } });
	expect(await decide(g, two.request.id, "approve")).toEqual({ status: 409, json: { error: "request_ended" } });
	const got = await ask(one.claim);
	expect(got.json.state).toBe("approved");
	expect(await ask(one.claim), "collected twice").toEqual(got);
	expect((await devices(g)).map((row) => [row.id, row.status])).toEqual([[g.oldPhone.split(".")[0]!, "approved"], [got.json.deviceId as string, "approved"]]);
	for (const path of ["/api/devices/unlock", "/api/device/request"]) expect((await call(`${g.web}${path}`, { method: "POST" })).status).toBe(404);
}, START_MS);

test("a gateway restart ends an open request and leaves no registration", async () => {
	const g = gateway(homeWifi);
	await g.start();
	const { claim, request } = await scan(g);
	await decide(g, request.id, "approve");
	await g.stop();
	await g.start();
	expect(await phone(g, true)("/api/enroll/request", { credential: claim })).toEqual({ status: 410, json: { error: "request_ended" } });
	expect((await devices(g)).map((row) => row.id)).toEqual([g.oldPhone.split(".")[0]!]);
	expect(await decide(g, request.id, "approve")).toEqual({ status: 409, json: { error: "request_ended" } });
}, START_MS);

test("the page hears of a request, of the answer and of the new device", async () => {
	const g = gateway(homeWifi);
	await g.start();
	const page = new WebSocket(`${g.web.replace("http", "ws")}/ws`);
	const seen: string[] = [];
	let wake = () => {};
	page.onmessage = (event) => {
		const frame = JSON.parse(String(event.data)) as { type: string; data: Listed[] };
		if (frame.type === "device.list") { seen.push(frame.data.filter((row) => row.encrypted).map((row) => row.status).join()); wake(); }
	};
	const heard = async (status: string) => {
		const timer = setTimeout(() => page.close(), 5_000);
		while (seen.at(-1) !== status) await new Promise<void>((resolve, reject) => { wake = resolve; page.onclose = () => reject(new Error(`heard ${JSON.stringify(seen)}, not ${status}`)); });
		clearTimeout(timer);
	};
	try {
		await new Promise<void>((resolve, reject) => { page.onopen = () => resolve(); page.onerror = () => reject(new Error("the page's socket did not open")); });
		const { claim, request } = await scan(g);
		await heard("pending");
		await decide(g, request.id, "approve");
		await heard("accepted");
		await phone(g, true)("/api/enroll/request", { credential: claim });
		await heard("approved");
		await phone(g, true)("/api/enroll/request", { credential: claim, method: "DELETE" });
		await heard("");
		const second = await scan(g);
		await heard("pending");
		await phone(g, true)("/api/enroll/request", { credential: second.claim, method: "DELETE" });
		await heard("");
	} finally {
		page.onclose = null;
		page.close();
	}
}, START_MS);
