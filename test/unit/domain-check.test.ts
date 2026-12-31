import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { createServer as createTlsServer } from "node:tls";
import { message } from "../../src/cli/messages.ts";
import { APP_UA, OWN_ADDRESS, type PhoneGateway, phoneGateway, proxyIdentity, TAILSCALE_NAME } from "../fixtures/phone-gateway.ts";

// Bug 1000: the web page chooses an own domain while the app port is open, on real gateway processes with isolated homes and free ports. The proxy
// names the new domain as Host, as Caddy does. What the port refuses meanwhile is in page-origin-gateway.guards.ts, and home Wi-Fi, which keeps the
// port closed, in lan-encrypted.test.ts.

const ADDRESS = OWN_ADDRESS ?? "127.0.0.1";
const NAME = "new.example.com";
const TAILSCALE = { choice: "tailscale", url: `http://${TAILSCALE_NAME}:1` };
const LIMIT_MS = 30_000;

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	for (const end of cleanups.splice(0).reverse()) await end();
});

/** A gateway that takes the certificate of the test's proxy. */
async function gateway(access?: unknown): Promise<PhoneGateway> {
	const g = phoneGateway(access);
	cleanups.push(() => g.remove());
	await g.start({ NODE_TLS_REJECT_UNAUTHORIZED: "0" });
	return g;
}

type Answer = (path: string) => Response | Promise<Response>;
type Chosen = { access?: unknown; problem?: unknown; error?: string; message?: string };

/** What stands behind the new domain: an https server that answers the gateway's question. */
function behindDomain(g: PhoneGateway, answer: Answer): string {
	const { key, cert } = proxyIdentity(g);
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, tls: { key, cert }, fetch: (req) => {
		const { pathname, search } = new URL(req.url);
		return answer(`${pathname}${search}`);
	} });
	cleanups.push(() => server.stop(true));
	return `https://localhost:${server.port}`;
}

/** The owner's proxy, which leads to the app port. */
const forward = (g: PhoneGateway): Answer => (path) => fetch(`http://${ADDRESS}:${g.plainPort}${path}`, { headers: { host: NAME } });

async function choose(g: PhoneGateway, domain: string): Promise<{ status: number; json: Chosen }> {
	const res = await fetch(`${g.web}/api/access`, { method: "POST", body: JSON.stringify({ choice: "domain", domain }), signal: AbortSignal.timeout(15_000) });
	return { status: res.status, json: await res.json() as Chosen };
}

const saved = (g: PhoneGateway): unknown => {
	const file = join(g.home, "access.json");
	return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
};

/** The open chat of a phone enrolled earlier; the function tells whether an event of the gateway still arrives there. */
async function openChat(g: PhoneGateway): Promise<() => Promise<boolean>> {
	const socket = new WebSocket(`ws://${ADDRESS}:${g.plainPort}/ws`, { headers: { "user-agent": APP_UA, authorization: `Bearer ${g.oldPhone}` } } as unknown as string[]);
	cleanups.push(() => socket.close());
	await new Promise<void>((resolve, reject) => {
		socket.onopen = () => resolve();
		socket.onerror = () => reject(new Error("the chat did not open"));
	});
	return async () => {
		const heard = Promise.withResolvers<boolean>();
		const timer = setTimeout(() => heard.resolve(false), 5_000);
		socket.onclose = () => heard.resolve(false);
		socket.onmessage = ({ data }) => { if ((JSON.parse(String(data)) as { type: string }).type === "ui-language.updated") heard.resolve(true); };
		await fetch(`${g.web}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: '{"language":"ko"}' });
		return await heard.promise.finally(() => clearTimeout(timer));
	};
}

for (const [method, access] of [["Tailscale", TAILSCALE], ["no chosen method", undefined], ["another own domain", { choice: "domain", url: "https://old.example.com" }]] as const) {
	test(`from ${method} to a new domain: the gateway answers its own question through the proxy and saves the domain, and an open chat goes on`, async () => {
		const g = await gateway(access);
		const connected = await openChat(g);
		const domain = behindDomain(g, forward(g));
		expect(await choose(g, domain)).toEqual({ status: 200, json: { access: { choice: "domain", url: domain }, problem: null } });
		expect(saved(g)).toEqual({ choice: "domain", url: domain });
		expect(await connected()).toBe(true);
	}, LIMIT_MS);
}

test("a domain that doesn't lead here is refused with the reason but without the word of the check, and the method and its open chat stay", async () => {
	const g = await gateway(TAILSCALE);
	const connected = await openChat(g);
	let word = "nobody asked";
	const note = (text: string) => { word = /check=([\w-]{43})/.exec(text)?.[1] ?? "asked without a word"; };
	const answers = (answer: () => Response | Promise<Response>) => behindDomain(g, (path) => { note(path); return answer(); });
	const { key, cert } = proxyIdentity(g);
	const noWebServer = createTlsServer({ key, cert }, (socket) => {
		socket.on("error", () => {});
		socket.once("data", (data) => { note(String(data)); socket.end("this is no answer of a web server\r\n\r\n"); });
	});
	await new Promise<void>((resolve) => { noWebServer.listen(0, "127.0.0.1", resolve); });
	cleanups.push(() => noWebServer.close());
	const wrong = [
		["another computer", answers(() => new Response("not found", { status: 404 })), "HTTP 404"],
		["another gateway", answers(() => Response.json({ error: "forbidden_host" }, { status: 403 })), "HTTP 403"],
		["a page", answers(() => new Response("<html></html>")), message("ko", "pingBody")],
		["no web server", `https://localhost:${(noWebServer.address() as AddressInfo).port}`, "Malformed_HTTP_Response"],
		["no answer", answers(() => new Promise<Response>(() => {})), "timed out"],
	] as const;
	for (const [what, domain, reason] of wrong) {
		const { status, json } = await choose(g, domain);
		expect([status, json.error], what).toEqual([502, "ping_failed"]);
		expect(json.message, what).toContain(reason);
		expect(word, what).toHaveLength(43);
		expect(json.message, what).not.toContain(word);
		expect(saved(g), what).toEqual(TAILSCALE);
	}
	expect(await connected()).toBe(true);

	const domain = behindDomain(g, forward(g));
	await g.stop();
	await g.start();
	const untrusted = await choose(g, domain);
	expect([untrusted.status, untrusted.json.error]).toEqual([502, "ping_failed"]);
	expect(untrusted.json.message).toContain("certificate");
	expect(saved(g)).toEqual(TAILSCALE);
}, LIMIT_MS);

test("two checks at the same time don't disturb each other", async () => {
	const g = await gateway(TAILSCALE);
	/** Holds a question until the other check asks as well. */
	const together = () => {
		const both = Promise.withResolvers<void>();
		let asked = 0;
		return (answer: Answer): Answer => async (path) => {
			if (++asked === 2) both.resolve();
			await both.promise;
			return await answer(path);
		};
	};
	const mixed = together();
	const good = behindDomain(g, mixed(forward(g)));
	const wrong = behindDomain(g, mixed(() => new Response("not found", { status: 404 })));
	expect((await Promise.all([choose(g, wrong), choose(g, good)])).map(({ status }) => status)).toEqual([502, 200]);
	expect(saved(g)).toEqual({ choice: "domain", url: good });

	const twice = behindDomain(g, together()(forward(g)));
	expect((await Promise.all([choose(g, twice), choose(g, twice)])).map(({ status }) => status)).toEqual([200, 200]);
	expect(saved(g)).toEqual({ choice: "domain", url: twice });
}, LIMIT_MS);
