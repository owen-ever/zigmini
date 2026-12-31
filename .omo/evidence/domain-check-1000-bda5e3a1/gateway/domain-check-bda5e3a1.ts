// Work bda5e3a1, bug 1000: what choosing an own domain on the web answers on a running gateway, before and after the fix.
// Real gateway processes with isolated homes and free ports, and an https proxy that leads to the app port with http. The new domain is a name
// under .localhost: the system finds it on this machine, and the gateway doesn't know it. Run: zigmini heavy test -- bun <this file>
import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { createServer as createTlsServer } from "node:tls";
import { APP_UA, OWN_ADDRESS, type PhoneGateway, phoneGateway, proxyIdentity, reverseProxy, TAILSCALE_NAME } from "../../../../test/fixtures/phone-gateway.ts";

const ADDRESS = OWN_ADDRESS ?? "127.0.0.1";
const NEW = "new-bda5e3a1.localhost";
const OLD = "old-bda5e3a1.localhost";
const METHODS: [string, unknown][] = [
	["Tailscale", { choice: "tailscale", url: `http://${TAILSCALE_NAME}:1` }],
	["nothing chosen", undefined],
	["another own domain", { choice: "domain", url: `https://${OLD}` }],
	["home Wi-Fi", (port: number) => ({ choice: "lan", url: `http://${ADDRESS}:${port}` })],
];
const TRUST = { NODE_TLS_REJECT_UNAUTHORIZED: "0" };
const print = (row: object) => console.log(JSON.stringify(row));

type Answer = (path: string, host: string) => Response | Promise<Response>;
function httpsServer(g: PhoneGateway, answer: Answer): { url: string; close(): Promise<void> } {
	const { key, cert } = proxyIdentity(g);
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, tls: { key, cert }, fetch: (req) => {
		const { pathname, search } = new URL(req.url);
		return answer(`${pathname}${search}`, req.headers.get("host")!);
	} });
	return { url: `https://${NEW}:${server.port}`, close: () => server.stop(true) };
}

async function choose(g: PhoneGateway, domain: string): Promise<{ status: number; result: string; message: string }> {
	const res = await fetch(`${g.web}/api/access`, { method: "POST", body: JSON.stringify({ choice: "domain", domain }), signal: AbortSignal.timeout(20_000) });
	const { error, message } = await res.json() as { error?: string; message?: string };
	return { status: res.status, result: error ?? "saved", message: message ?? "" };
}
const saved = (g: PhoneGateway) => existsSync(join(g.home, "access.json")) ? readFileSync(join(g.home, "access.json"), "utf8").trim() : null;
const phone = (url: string, g: PhoneGateway, host?: string) => fetch(`${url}/api/device/status`, {
	headers: { "user-agent": APP_UA, authorization: `Bearer ${g.oldPhone}`, ...(host ? { host } : {}) }, tls: { rejectUnauthorized: false }, signal: AbortSignal.timeout(10_000),
} as RequestInit).then((res) => res.status, (error: { code?: string }) => error.code ?? "failed");
const only = process.argv[2];

if (only === undefined || only === "ways") for (const [before, access] of METHODS) {
	for (const passes of ["the name of the domain", "the address of the computer"]) {
		const g = phoneGateway(access);
		await g.start(TRUST);
		const way = passes === "the name of the domain" ? await reverseProxy(g)
			: httpsServer(g, (path) => fetch(`http://${ADDRESS}:${g.plainPort}${path}`).catch(() => new Response(null, { status: 502 })));
		const domain = way.url.replace("//localhost:", `//${NEW}:`);
		try {
			const { status, result, message } = await choose(g, domain);
			const now = saved(g);
			print({ part: "ways", before, theProxyPasses: passes, choosingTheDomain: [status, result], why: message.split("\n")[0]!.replaceAll(domain, "<new domain>"),
				theNewDomainIsSaved: now?.includes(domain) ?? false, ...(passes === "the name of the domain" ? { aPhoneThroughTheNewDomain: await phone(domain, g) } : {}) });
		} finally {
			await way.close();
			await g.remove();
		}
	}
}

// Every request here names a third domain, which stays unknown also after the new one is saved.
if (only === undefined || only === "refused") {
	const g = phoneGateway(METHODS[0]![1]);
	await g.start(TRUST);
	const words: string[] = [];
	const ask = async (method: string, path: string, port: number) => {
		const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { host: "unknown-bda5e3a1.localhost", "user-agent": APP_UA, authorization: `Bearer ${g.oldPhone}` } });
		return [res.status, (await res.text()).slice(0, 60)];
	};
	const web = Number(new URL(g.web).port);
	const question = (word: string) => `/api/enroll/ping?check=${word}`;
	const server = httpsServer(g, async (path) => {
		const word = new URLSearchParams(path.split("?")[1]).get("check") ?? "no-word";
		words.push(word);
		if (words.length === 2) {
			print({ part: "refused", when: "in the next check", request: "the word of the check before", answer: await ask("GET", question(words[0]!), g.plainPort) });
			return new Response(null, { status: 502 });
		}
		for (const [request, method, target, port] of [
			["no word", "GET", "/api/enroll/ping", g.plainPort], ["a wrong word", "GET", question("x".repeat(43)), g.plainPort], ["the word with POST", "POST", question(word), g.plainPort],
			["the word on another address", "GET", `/api/device/status?check=${word}`, g.plainPort], ["the word on the enrollment address", "POST", `/api/enroll/exchange?check=${word}`, g.plainPort],
			["the word on the web port", "GET", question(word), web], ["THE QUESTION OF THIS CHECK", "GET", question(word), g.plainPort], ["the same word again", "GET", question(word), g.plainPort],
		] as const) print({ part: "refused", when: "in the check", request, answer: await ask(method, target, port) });
		return Response.json({ ok: true });
	});
	try {
		print({ part: "refused", firstCheck: (await choose(g, server.url)).result });
		print({ part: "refused", when: "after the check", request: "the word of the check", answer: await ask("GET", question(words[0]!), g.plainPort) });
		print({ part: "refused", secondCheck: (await choose(g, server.url)).result });
		print({ part: "refused", when: "after the failed check", request: "the word of the check", answer: await ask("GET", question(words[1]!), g.plainPort) });
		// The fixture gives the gateway's whole output only in the error of a text that never comes.
		const output = await g.logged(`never written ${crypto.randomUUID()}`).then(() => "", (error: Error) => error.message);
		const files = readdirSync(g.home, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
		const real = words.filter((word) => word !== "no-word");
		print({ part: "refused", words: real.length, inTheOutputOfTheGateway: real.some((word) => output.includes(word)), theOutputWasRead: output.includes("zigmini-gateway listening"),
			inTheFilesOfTheGateway: files.filter((file) => real.some((word) => readFileSync(file).includes(word))).length, filesRead: files.length });
	} finally {
		await server.close();
		await g.remove();
	}
}

if (only === undefined || only === "wrong") for (const [before, access] of [METHODS[0]!, METHODS[2]!, METHODS[3]!]) {
	const g = phoneGateway(access);
	await g.start(TRUST);
	const known = before === "another own domain" ? OLD : undefined;
	let word: string | undefined;
	const note = (text: string) => { word = /check=([\w-]{43})/.exec(text)?.[1]; };
	const servers = [
		["another computer", httpsServer(g, (path) => { note(path); return new Response("not found", { status: 404 }); })],
		["another zigmini, which doesn't know the name", httpsServer(g, (path) => { note(path); return Response.json({ error: "forbidden_host" }, { status: 403 }); })],
		["no answer", httpsServer(g, (path) => { note(path); return new Promise<Response>(() => {}); })],
	] as const;
	const { key, cert } = proxyIdentity(g);
	const noWeb = createTlsServer({ key, cert }, (socket) => {
		socket.on("error", () => {});
		socket.once("data", (data) => { note(String(data)); socket.end("this is no answer of a web server\r\n\r\n"); });
	});
	await new Promise<void>((resolve) => { noWeb.listen(0, "127.0.0.1", resolve); });
	const method = saved(g);
	const row = async (what: string, domain: string) => {
		word = undefined;
		const { status, result, message } = await choose(g, domain);
		print({ part: "wrong", before, theDomainLeadsTo: what, choosingTheDomain: [status, result], why: message.split("\n")[0]!.replaceAll(domain, "<new domain>").replaceAll(word ?? "no word", "<THE WORD>"),
			theWordIsInTheMessage: word !== undefined && message.includes(word), theMethodStays: saved(g) === method,
			...(before === "home Wi-Fi" ? { theAppPortIsClosed: !g.listening().includes(g.plainPort) } : { thePhoneOfThatMethod: await phone(`http://${ADDRESS}:${g.plainPort}`, g, known) }) });
	};
	try {
		for (const [what, server] of servers) await row(what, server.url);
		await row("a program that isn't a web server", `https://${NEW}:${(noWeb.address() as AddressInfo).port}`);
		await row("nothing listens there", `https://${NEW}:1`);
		await g.stop();
		await g.start();
		await row("a certificate nobody trusts", servers[0][1].url);
	} finally {
		for (const [, server] of servers) await server.close();
		noWeb.close();
		await g.remove();
	}
}

if (only === undefined || only === "twice") for (const [before, access] of METHODS) {
	const g = phoneGateway(access);
	await g.start(TRUST);
	const both = Promise.withResolvers<void>();
	let asked = 0;
	const server = httpsServer(g, async (path, host) => {
		if (++asked === 2) both.resolve();
		await both.promise;
		return await fetch(`http://${ADDRESS}:${g.plainPort}${path}`, { headers: { host } }).catch(() => new Response(null, { status: 502 }));
	});
	try {
		const results = await Promise.all([choose(g, server.url), choose(g, server.url)]);
		print({ part: "twice", before, twoChecksAtTheSameTime: results.map(({ status, result }) => [status, result]), theNewDomainIsSaved: saved(g)?.includes(server.url) ?? false });
	} finally {
		await server.close();
		await g.remove();
	}
}
process.exit(0);
