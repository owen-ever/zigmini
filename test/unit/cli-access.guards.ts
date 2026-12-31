import { deepStrictEqual, match, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { NetworkInterfaceInfo } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as AccessModule from "../../src/cli/access.ts";
import type * as SetupModule from "../../src/cli/setup.ts";
import { appIdentity } from "../../src/app-tls.ts";
import type { Network } from "../../src/enroll.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as windowsPhone from "./windows-phone.guards.ts";
import { BASE, treeHashes, withSandbox } from "./cli-setup.guards.ts";
import { message } from "../../src/cli/messages.ts";
import * as server from "../../src/cli/onboarding-server.ts";
import { completePage, withPage } from "./onboarding-server.guards.ts";

// Mutation guard tests for plan Todo 27 (src/cli/access.ts and the 외부 접속 steps of src/cli/setup.ts). They take the
// modules as parameters so the mutation run can execute them against a mutated copy of src/. Tailscale, the network
// interfaces and the ping are fakes; homes are temp folders. Nothing here touches real network settings.

export interface Modules { readonly access: typeof AccessModule; readonly setup: typeof SetupModule }

export const WEB_PORT = 18540;
export const APP_PORT = 18541;
export const TS_RUNNING = JSON.stringify({ BackendState: "Running", Self: { DNSName: "mac.tail1234.ts.net.", TailscaleIPs: ["100.101.102.103", "fd7a:115c::1"] } });

function iface(address: string, family: "IPv4" | "IPv6" = "IPv4", internal = false): NetworkInterfaceInfo {
	return family === "IPv4"
		? { address, family, internal, netmask: "255.255.255.0", mac: "xx:xx:xx:xx:xx:xx", cidr: null }
		: { address, family, internal, netmask: "ffff::", mac: "xx:xx:xx:xx:xx:xx", cidr: null, scopeid: 0 };
}

export function network(name: string | null, list: NetworkInterfaceInfo[] = []): Network {
	return { defaultInterface: () => name, interfaces: () => (name === null ? {} : { [name]: list }) };
}

const HOME_LAN = network("en0", [iface("fe80::1", "IPv6"), iface("192.168.0.9", "IPv4", true), iface("8.8.8.8"), iface("192.168.0.5"), iface("10.0.0.7")]);

function tempHome(): string {
	return mkdtempSync(join(tmpdir(), "zgw-cli-access-"));
}

async function withHome(body: (home: string) => Promise<void> | void): Promise<void> {
	const home = tempHome();
	try {
		await body(home);
	} finally {
		chmodSync(home, 0o700);
		rmSync(home, { recursive: true, force: true });
	}
}

function errorOf(result: { url: string } | { error: string }): string {
	return "error" in result ? result.error : "";
}

type ApiDeps = AccessModule.AccessApiDeps;

function apiDeps(home: string, over: Partial<ApiDeps> = {}): ApiDeps & { pings: string[] } {
	const pings: string[] = [];
	return {
		home, webPort: WEB_PORT, appPort: APP_PORT, defaultAppPort: APP_PORT, network: HOME_LAN, tailscale: () => ({ code: 0, stdout: TS_RUNNING }),
		tlsPort: (appPort) => appPort + 1, openPorts: () => null,
		restart: async () => { throw new Error("unexpected gateway restart while the app port is on"); },
		ping: async (url) => {
			pings.push(url);
			return { ok: true };
		},
		pings,
		...over,
	};
}

async function call(access: Modules["access"], deps: ApiDeps, method: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: Record<string, unknown> }> {
	const init: RequestInit = { method, headers };
	if (body !== undefined) init.body = typeof body === "string" ? body : JSON.stringify(body);
	const response = await access.handleAccessApi(new Request("http://127.0.0.1:18540/api/access", init), deps);
	return { status: response.status, json: await response.json() as Record<string, unknown> };
}

/** Shared with access-restart.guards.ts, which watches the same function. */
export const GET_PORTS: Guard<Pick<Modules, "access">> = {
	name: "GET looks at the ports of the open app port, also of port 1, and at those a choice would open while it is off",
	run: ({ access }) => withHome(async (home) => {
		const looked: number[] = [];
		const none = { platform: "darwin", systemRoot: "", askFile: join(home, "no-ask"), open: () => null, alive: () => false, sleep: async () => {}, run: async () => ({ code: 1, stdout: "" }) };
		const firewall = { deps: none, held: () => false, appPortOpen: () => true, ports: (_saved: unknown, port: number) => { looked.push(port); return []; } };
		for (const appPort of [1, 0]) await call(access, apiDeps(home, { appPort, firewall }), "GET");
		deepStrictEqual(looked, [1, APP_PORT]);
	}),
};

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a domain must be https://host[:port] with no path, query, fragment or user info", run: ({ access }) => {
		for (const choice of ["tailscale", "lan", "domain"]) strictEqual(access.isAccessChoice(choice), true, choice);
		for (const value of ["wifi", "", undefined, null, 1]) strictEqual(access.isAccessChoice(value), false, String(value));
		deepStrictEqual(access.parseDomain("https://gw.example.com"), { url: "https://gw.example.com" });
		deepStrictEqual(access.parseDomain(" https://gw.example.com/ "), { url: "https://gw.example.com" });
		deepStrictEqual(access.parseDomain("HTTPS://GW.Example.com:8443"), { url: "https://gw.example.com:8443" });
		for (const text of ["http://example.com", "ftp://example.com", "http://localhost:18546"]) ok(errorOf(access.parseDomain(text)).includes("https:// 주소만"), text);
		ok(errorOf(access.parseDomain("gw.example.com")).includes("URL이 아닙니다"));
		ok(errorOf(access.parseDomain("")).includes("URL이 아닙니다"));
		for (const text of ["https://u:p@gw.example.com", "https://u@gw.example.com", "https://:p@gw.example.com", "https://gw.example.com/zig", "https://gw.example.com/?a=1", "https://gw.example.com/#f"]) {
			ok(errorOf(access.parseDomain(text)).includes("형식만"), text);
		}
	} },
	{ name: "tailscale status gives the MagicDNS name, else the 100.x address, and refuses a stopped or unreadable status", run: ({ access }) => {
		deepStrictEqual(access.parseTailscale(TS_RUNNING, APP_PORT), { url: `http://mac.tail1234.ts.net:${APP_PORT}` });
		const self = (Self: unknown) => JSON.stringify({ BackendState: "Running", Self });
		deepStrictEqual(access.parseTailscale(self({ TailscaleIPs: ["fd7a::1", "100.64.0.2"] }), 8701), { url: "http://100.64.0.2:8701" });
		deepStrictEqual(access.parseTailscale(self({ DNSName: "", TailscaleIPs: ["100.64.0.2"] }), 8701), { url: "http://100.64.0.2:8701" });
		deepStrictEqual(access.parseTailscale(self({ DNSName: 7, TailscaleIPs: [5, "100.64.0.3"] }), 8701), { url: "http://100.64.0.3:8701" });
		deepStrictEqual(access.parseTailscale(self({ DNSName: "a.ts.net" }), 8701), { url: "http://a.ts.net:8701" });
		for (const missing of [self({ TailscaleIPs: ["10.0.0.1", "101.64.0.2"] }), self({ TailscaleIPs: "100.64.0.2" }), self(null)]) {
			ok(errorOf(access.parseTailscale(missing, 8701)).includes("찾지 못했습니다"), missing);
		}
		ok(errorOf(access.parseTailscale(JSON.stringify({ BackendState: "NeedsLogin", Self: { DNSName: "a.ts.net" } }), 8701)).includes("상태: NeedsLogin"));
		ok(errorOf(access.parseTailscale("{}", 8701)).includes("상태: ?"));
		ok(errorOf(access.parseTailscale("null", 8701)).includes("상태: ?"));
		ok(errorOf(access.parseTailscale("not json", 8701)).includes("읽지 못했습니다"));
	} },
	{ name: "home Wi-Fi uses the first external private IPv4 of the default-route interface", run: ({ access }) => {
		strictEqual(access.lanUrl(HOME_LAN, APP_PORT), `http://192.168.0.5:${APP_PORT}`);
		strictEqual(access.lanUrl(network(null), APP_PORT), null);
		strictEqual(access.lanUrl({ defaultInterface: () => "en7", interfaces: () => ({ en0: [iface("192.168.0.5")] }) }, APP_PORT), null);
		strictEqual(access.lanUrl(network("en0", [iface("8.8.8.8"), iface("fe80::1", "IPv6")]), APP_PORT), null);
		deepStrictEqual(access.appPortEnv(APP_PORT), { ZGW_LAN_PORT: String(APP_PORT), ZGW_LAN_HOST: "0.0.0.0" });
	} },
	{ name: "resolving each choice gives its address or a reason, and only tailscale runs the tailscale CLI", run: ({ access }) => {
		let runs = 0;
		const deps = (net: Network, run: AccessModule.TailscaleRun) => ({ network: net, tailscale: () => { runs++; return run; } });
		const ts = { code: 0, stdout: TS_RUNNING };
		deepStrictEqual(access.resolveAccess("lan", undefined, APP_PORT, deps(HOME_LAN, ts)), { ok: true, record: { choice: "lan", url: `http://192.168.0.5:${APP_PORT}` } });
		deepStrictEqual(access.resolveAccess("domain", "https://gw.example.com/", APP_PORT, deps(HOME_LAN, ts)), { ok: true, record: { choice: "domain", url: "https://gw.example.com" } });
		strictEqual(runs, 0);
		const lanless = access.resolveAccess("lan", undefined, APP_PORT, deps(network(null), ts));
		ok(!lanless.ok && lanless.message.includes("사설 IP"));
		const http = access.resolveAccess("domain", "http://gw.example.com", APP_PORT, deps(HOME_LAN, ts));
		ok(!http.ok && http.message.includes("https:// 주소만"));
		const none = access.resolveAccess("domain", undefined, APP_PORT, deps(HOME_LAN, ts));
		ok(!none.ok && none.message.includes("URL이 아닙니다"));
		strictEqual(runs, 0);
		deepStrictEqual(access.resolveAccess("tailscale", undefined, APP_PORT, deps(network(null), ts)), { ok: true, record: { choice: "tailscale", url: `http://mac.tail1234.ts.net:${APP_PORT}` } });
		deepStrictEqual(access.resolveAccess("tailscale", undefined, APP_PORT, deps(HOME_LAN, null)), { ok: false, message: access.TAILSCALE_GUIDE });
		ok(access.TAILSCALE_GUIDE.includes("맥:") && access.TAILSCALE_GUIDE.includes("폰:"));
		const failed = access.resolveAccess("tailscale", undefined, APP_PORT, deps(HOME_LAN, { code: 1, stdout: TS_RUNNING }));
		ok(!failed.ok && failed.message.includes("종료 코드 1"));
		const stopped = access.resolveAccess("tailscale", undefined, APP_PORT, deps(HOME_LAN, { code: 0, stdout: '{"BackendState":"Stopped"}' }));
		ok(!stopped.ok && stopped.message.includes("Stopped"));
		strictEqual(runs, 4);
	} },
	{ name: "access.json is written only when it changes and a broken file reads as invalid", run: ({ access }) => withHome((home) => {
		strictEqual(access.readAccess(home), null);
		access.writeAccess(home, { choice: "lan", url: "http://192.168.0.5:8701" });
		const file = join(home, "access.json");
		strictEqual(readFileSync(file, "utf8"), '{"choice":"lan","url":"http://192.168.0.5:8701"}\n');
		deepStrictEqual(access.readAccess(home), { choice: "lan", url: "http://192.168.0.5:8701" });
		chmodSync(file, 0o444);
		access.writeAccess(home, { choice: "lan", url: "http://192.168.0.5:8701" });
		chmodSync(file, 0o644);
		access.writeAccess(home, { choice: "domain", url: "https://gw.example.com" });
		deepStrictEqual(access.readAccess(home), { choice: "domain", url: "https://gw.example.com" });
		for (const text of ["not json", "null", '{"choice":"wifi","url":"http://x"}', '{"choice":"lan","url":"ftp://x"}', '{"choice":"lan"}', '{"choice":"lan","url":"http://a b"}']) {
			writeFileSync(file, text);
			strictEqual(access.readAccess(home), "invalid", text);
		}
	}) },
	{ name: "the ping passes only for 200 with ok:true from <url>/api/enroll/ping and reports why otherwise", run: async ({ access }) => {
		const seen: string[] = [];
		const fetcher = (status: number, body: string) => async (url: string, init?: RequestInit) => {
			seen.push(url);
			ok(init?.signal instanceof AbortSignal);
			return new Response(body, { status });
		};
		deepStrictEqual(await access.pingAccess(fetcher(200, '{"ok":true}'), "https://gw.example.com"), { ok: true });
		deepStrictEqual(seen, ["https://gw.example.com/api/enroll/ping"]);
		deepStrictEqual(await access.pingAccess(fetcher(503, '{"ok":true}'), "https://gw.example.com"), { ok: false, detail: "HTTP 503" });
		deepStrictEqual(await access.pingAccess(fetcher(201, '{"ok":true}'), "https://gw.example.com"), { ok: false, detail: "HTTP 201" });
		for (const body of ['{"ok":false}', '{"ok":"true"}', "<html>", "null"]) {
			deepStrictEqual(await access.pingAccess(fetcher(200, body), "https://gw.example.com"), { ok: false, detail: "응답이 zigmini 게이트웨이의 것이 아님" }, body);
		}
		deepStrictEqual(await access.pingAccess(async () => { throw new Error("self signed certificate"); }, "https://gw.example.com"), { ok: false, detail: "self signed certificate" });
		deepStrictEqual(await access.pingAccess(async () => { throw "refused"; }, "https://gw.example.com"), { ok: false, detail: "refused" });
		const guide = access.proxyGuide("https://gw.example.com:8443", APP_PORT);
		ok(guide.includes("gw.example.com:8443 {"));
		ok(guide.includes(`reverse_proxy 127.0.0.1:${APP_PORT}`));
		ok(guide.includes("443 포트"));
		ok(guide.includes("zigmini doctor"));
	} },
	{ name: "the doctor item is off without a choice, bad for a broken file or a failed ping, ok otherwise", run: async ({ access }) => {
		const pinged: string[] = [];
		const ping = (result: AccessModule.PingResult) => async (url: string) => { pinged.push(url); return result; };
		deepStrictEqual(await access.accessItem(null, ping({ ok: true })), { id: "access", label: "외부 접속", status: "off", detail: "고르지 않음(앱 포트 꺼짐)" });
		const broken = await access.accessItem("invalid", ping({ ok: true }));
		strictEqual(broken.status, "bad");
		ok(broken.detail.includes("access.json"));
		deepStrictEqual(pinged, []);
		deepStrictEqual(await access.accessItem({ choice: "lan", url: "http://192.168.0.5:8701" }, ping({ ok: true })),
			{ id: "access", label: "외부 접속", status: "ok", detail: "lan http://192.168.0.5:8701" });
		deepStrictEqual(await access.accessItem({ choice: "domain", url: "https://gw.example.com" }, ping({ ok: false, detail: "HTTP 502" })),
			{ id: "access", label: "외부 접속", status: "bad", detail: "domain https://gw.example.com 확인 실패: HTTP 502" });
		deepStrictEqual(pinged, ["http://192.168.0.5:8701", "https://gw.example.com"]);
	} },
	{ name: "the doctor names the encrypted address with home Wi-Fi and says why this computer's identity cannot be used", run: ({ access }) => withHome(async (home) => {
		const item = () => access.phoneAccessItem(home, 9100, "en");
		strictEqual((await item()).status, "off");
		writeFileSync(join(home, "access.json"), "{");
		strictEqual((await item()).status, "bad");
		access.writeAccess(home, { choice: "lan", url: "http://127.0.0.1:8701" });
		const missing = await item();
		ok(missing.status === "bad" && missing.detail.startsWith("lan https://127.0.0.1:9100 ") && missing.detail.includes("secrets/app-tls.json does not exist yet"), missing.detail);
		mkdirSync(join(home, "secrets"));
		writeFileSync(join(home, "secrets", "app-tls.json"), "{");
		const broken = await item();
		ok(broken.status === "bad" && broken.detail.includes("Cannot use secrets/app-tls.json") && !broken.detail.includes(home), broken.detail);
		rmSync(join(home, "secrets", "app-tls.json"));
		const { key, cert } = appIdentity(join(home, "secrets"));
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, tls: { key, cert }, fetch: () => Response.json({ ok: true }) });
		try {
			deepStrictEqual(await access.phoneAccessItem(home, server.port!, "en"),
				{ id: "access", label: "External access", status: "ok", detail: `lan https://127.0.0.1:${server.port}` });
			access.writeAccess(home, { choice: "tailscale", url: `https://127.0.0.1:${server.port}` });
			strictEqual((await item()).status, "bad", "any other method is checked like a phone does, without this computer's own certificate");
		} finally {
			await server.stop(true);
		}
		const busy = access.encryptedPortProblem(new Error("in use"), 9100, "en");
		ok(busy.includes("port 9100") && busy.includes(": in use.") && !busy.includes("app-tls.json"), busy);
		ok(access.encryptedPortProblem("odd", 9100, "en").includes(": odd."));
	}) },
	{ name: "the web API shows the choice, turns the app port on through a gateway restart while it is off, and saves a domain only after its ping passes", run: async ({ access }) => withHome(async (home) => {
		const file = join(home, "access.json");
		deepStrictEqual(await call(access, apiDeps(home), "GET"), { status: 200, json: { access: null, invalid: false, appPort: APP_PORT, problem: null } });
		strictEqual((await call(access, apiDeps(home), "PUT", {})).status, 405);
		const restarts: string[] = [];
		const off = await call(access, apiDeps(home, { appPort: 0, restart: async () => { restarts.push("gateway"); return null; } }), "POST", { choice: "lan" });
		deepStrictEqual([off.status, off.json, restarts], [202, { access: { choice: "lan", url: `https://192.168.0.5:${APP_PORT + 1}` }, restarting: true, problem: null }, ["gateway"]]);
		strictEqual(JSON.parse(readFileSync(file, "utf8")).url, `http://192.168.0.5:${APP_PORT}`, "the file keeps the address an older version reads");
		strictEqual(readFileSync(join(home, "config.env"), "utf8"), `ZGW_LAN_PORT=${APP_PORT}\nZGW_LAN_HOST=0.0.0.0\n`);
		const stuck = await call(access, apiDeps(home, { appPort: 0, restart: async () => "launchctl exit code 5" }), "POST", { choice: "lan" });
		deepStrictEqual([stuck.status, stuck.json.error], [500, "restart_failed"]);
		writeFileSync(join(home, "config.env"), "not a line\n");
		const broken = await call(access, apiDeps(home, { appPort: 0 }), "POST", { choice: "lan" });
		deepStrictEqual([broken.status, broken.json.error], [500, "config_env"]);
		rmSync(file);
		for (const body of [{ choice: "wifi" }, {}, "not json"]) deepStrictEqual((await call(access, apiDeps(home), "POST", body)).status, 400);
		strictEqual((await call(access, apiDeps(home, { network: network(null) }), "POST", { choice: "lan" })).status, 422);
		strictEqual((await call(access, apiDeps(home), "POST", { choice: "domain", domain: "http://gw.example.com" })).status, 422);
		strictEqual((await call(access, apiDeps(home), "POST", { choice: "domain", domain: 5 })).status, 422);
		const failing = apiDeps(home, { ping: async () => ({ ok: false, detail: "HTTP 502" }) });
		const refused = await call(access, failing, "POST", { choice: "domain", domain: "https://gw.example.com" });
		strictEqual(refused.status, 502);
		ok(String(refused.json.message).includes("HTTP 502") && String(refused.json.message).includes(`reverse_proxy 127.0.0.1:${APP_PORT}`));
		strictEqual(existsSync(file), false);
		const lanDeps = apiDeps(home, { appPort: 1, ping: async () => ({ ok: false, detail: "no" }) });
		deepStrictEqual(await call(access, lanDeps, "POST", { choice: "lan" }), { status: 200, json: { access: { choice: "lan", url: "https://192.168.0.5:2" }, problem: null } });
		const saved: unknown[] = [];
		const busy = { openPorts: () => { saved.push(access.readAccess(home)); return "port in use"; } };
		deepStrictEqual(await call(access, apiDeps(home, busy), "POST", { choice: "lan" }), { status: 200, json: { access: { choice: "lan", url: `https://192.168.0.5:${APP_PORT + 1}` }, problem: "port in use" } });
		deepStrictEqual(saved, [{ choice: "lan", url: `http://192.168.0.5:${APP_PORT}` }], "the ports follow the choice that was just saved");
		deepStrictEqual((await call(access, apiDeps(home, busy), "GET")).json, { access: { choice: "lan", url: `https://192.168.0.5:${APP_PORT + 1}` }, invalid: false, appPort: APP_PORT, problem: "port in use" });
		const domainDeps = apiDeps(home);
		deepStrictEqual(await call(access, domainDeps, "POST", { choice: "domain", domain: "https://gw.example.com" }), { status: 200, json: { access: { choice: "domain", url: "https://gw.example.com" }, problem: null } });
		deepStrictEqual(domainDeps.pings, ["https://gw.example.com"]);
		deepStrictEqual(await call(access, apiDeps(home), "GET"), { status: 200, json: { access: { choice: "domain", url: "https://gw.example.com" }, invalid: false, appPort: APP_PORT, problem: null } });
		strictEqual((await call(access, apiDeps(home), "POST", { choice: "tailscale" })).json.access !== undefined, true);
		strictEqual(JSON.parse(readFileSync(file, "utf8")).url, `http://mac.tail1234.ts.net:${APP_PORT}`);
		writeFileSync(file, "{");
		deepStrictEqual((await call(access, apiDeps(home), "GET")).json, { access: null, invalid: true, appPort: APP_PORT, problem: null });
	}) },
	GET_PORTS,
	{ name: "a domain is checked on the closed app port by a listener of its own, which answers the one question of this check and is cut off however the check ends", run: async ({ access }) => {
		const events: string[] = [];
		let answer: (req: Request) => Response = () => { throw new Error("nothing listens"); };
		const check = new access.DomainCheck((given) => {
			events.push("open");
			answer = given;
			return { stop: (cut) => { events.push(cut ? "cut" : "left open"); } };
		});
		const asked: URL[] = [];
		const through = async (url: string) => { asked.push(new URL(url)); return answer(new Request(url)); };
		deepStrictEqual([await check.ping(through, "https://gw.example.com"), events.splice(0)], [{ ok: true }, ["open", "cut"]]);
		strictEqual(`${asked[0]!.origin}${asked[0]!.pathname}`, "https://gw.example.com/api/enroll/ping");
		match(asked[0]!.search, /^\?check=[A-Za-z0-9_-]{43}$/);
		const second = await check.ping(async (url) => {
			for (const other of [asked[0]!.href, url.split("?")[0]!, `${url}x`, url.replace("/ping", "/exchange"), url.replace("/api/enroll/ping", "/api/device/status")]) {
				const refused = answer(new Request(other));
				deepStrictEqual([refused.status, refused.headers.get("connection"), await refused.text()], [503, "close", ""], other);
			}
			strictEqual(answer(new Request(url, { method: "POST" })).status, 503);
			return await through(url);
		}, "https://gw.example.com");
		deepStrictEqual([second, events.splice(0)], [{ ok: true }, ["open", "cut"]]);
		notStrictEqual(asked[1]!.search, asked[0]!.search, "every check has its own word");
		deepStrictEqual([await check.ping(async () => new Response("", { status: 502 }), "https://gw.example.com"), events.splice(0)], [{ ok: false, detail: "HTTP 502" }, ["open", "cut"]]);
		deepStrictEqual([await check.ping(async () => { throw new Error("unreachable"); }, "https://gw.example.com"), events.splice(0)], [{ ok: false, detail: "unreachable" }, ["open", "cut"]]);
		// The gateway opens the port itself, or another check begins: the one that runs gives the port up first, and its end leaves the next one alone.
		// A failed comparison inside a question ends as the detail of its result, so the result is compared too.
		const given = await check.ping(async (url) => {
			check.end();
			deepStrictEqual(events.splice(0), ["open", "cut"]);
			return await through(url);
		}, "https://gw.example.com");
		deepStrictEqual(given, { ok: true });
		check.end();
		deepStrictEqual(events, [], "no check runs");
		const next = Promise.withResolvers<Response>();
		let later: Promise<unknown> = Promise.resolve();
		const replaced = await check.ping(async (url) => {
			later = check.ping(() => next.promise, "https://gw.example.com");
			deepStrictEqual(events.splice(0), ["open", "cut", "open"]);
			return await through(url);
		}, "https://gw.example.com");
		deepStrictEqual([replaced, events], [{ ok: false, detail: "HTTP 503" }, []], "the next check does not know the word of this one");
		next.resolve(Response.json({ ok: true }));
		deepStrictEqual([await later, events.splice(0)], [{ ok: true }, ["cut"]]);
		const busy = new access.DomainCheck(() => { throw new Error("port in use"); });
		deepStrictEqual(await busy.ping(through, "https://gw.example.com"), { ok: false, detail: "port in use" });
	} },
	{ name: "bug 1000: while the app port is open it learns from the check which question is the gateway's own: once, only until the check ends, and no error shows the word", run: async ({ access }) => {
		const check = new access.DomainCheck(() => null);
		const domain = "https://gw.example.com";
		/** The open port: it knows no Host here, so it answers the gateway's own question alone. */
		const port = (url: string, init?: RequestInit) => check.takes(new Request(url, init)) ? Response.json({ ok: true }) : new Response(null, { status: 403 });
		const asked: string[] = [];
		const passed = await check.ping(async (url) => {
			asked.push(url);
			for (const other of [url.split("?")[0]!, `${url}x`, url.replace("/ping", "/exchange"), url.replace("/api/enroll/ping", "/api/device/status")]) strictEqual(port(other).status, 403, other);
			strictEqual(port(url, { method: "POST" }).status, 403);
			strictEqual(check.takes({ method: "GET", url: url.slice(domain.length) } as Request), false, "Bun gives no whole address when the Host is broken");
			const answer = port(url);
			strictEqual(port(url).status, 403, "the word was used");
			return answer;
		}, domain);
		// A failed comparison inside a question ends as the detail of its result, so the result is compared too.
		deepStrictEqual(passed, { ok: true });
		const failed = await check.ping(async (url) => {
			asked.push(url);
			strictEqual(port(asked[0]!).status, 403, "the word of the check before");
			throw new Error(`Malformed_HTTP_Response fetching "${url}"`);
		}, domain);
		deepStrictEqual(failed, { ok: false, detail: `Malformed_HTTP_Response fetching "${domain}/api/enroll/ping?check=..."` });
		strictEqual(port(asked[1]!).status, 403, "the word that nobody used ends with its check");
		const second = Promise.withResolvers<void>();
		deepStrictEqual(await Promise.all([
			check.ping(async (url) => { await second.promise; return port(url); }, domain),
			check.ping(async (url) => { second.resolve(); return port(url); }, domain),
		]), [{ ok: true }, { ok: true }], "two checks at the same time");
	} },
	{ name: "a change request from another origin is refused with 403 and writes nothing; own origin and no origin pass", run: async ({ access }) => withHome(async (home) => {
		const file = join(home, "access.json");
		const own = [`http://127.0.0.1:${WEB_PORT}`, `http://localhost:${WEB_PORT}`];
		const foreign: Record<string, string>[] = [{ origin: "https://evil.example" }, { origin: "null" }, { origin: `http://127.0.0.1:${APP_PORT}` }, { origin: `https://127.0.0.1:${WEB_PORT}` },
			{ origin: "http://192.168.0.5:18540" }, { referer: "https://evil.example/page" }, { origin: "https://evil.example", referer: `${own[0]}/` }];
		for (const headers of foreign) {
			const refused = await call(access, apiDeps(home), "POST", { choice: "lan" }, headers);
			deepStrictEqual([refused.status, refused.json.error], [403, "forbidden_origin"], JSON.stringify(headers));
			strictEqual(existsSync(file), false, JSON.stringify(headers));
		}
		const allowed: Record<string, string>[] = [{ origin: own[0]! }, { origin: own[1]! }, { referer: `${own[0]}/settings` }, {}];
		for (const headers of allowed) {
			const passed = await call(access, apiDeps(home), "POST", { choice: "lan" }, headers);
			strictEqual(passed.status, 200, JSON.stringify(headers));
			rmSync(file);
		}
		strictEqual((await call(access, apiDeps(home), "GET", undefined, { origin: "https://evil.example" })).status, 200);
		strictEqual(access.foreignOrigin(new Headers(), WEB_PORT), false);
		strictEqual(access.foreignOrigin(new Headers({ origin: "not a url" }), WEB_PORT), true);
		strictEqual(access.foreignOrigin(new Headers({ origin: "http://localhost:8700" }), 8700), false);
		strictEqual(access.foreignOrigin(new Headers({ origin: "http://localhost:8700" }), 8701), true);
	}) },
	{ name: "setup --access writes access.json and the app port environment; an unresolved choice stops before config.env and start", run: async ({ setup }) => {
		await withSandbox({ tailscale: { code: 0, stdout: TS_RUNNING } }, async (box) => {
			strictEqual(await setup.runSetup({ ...BASE, access: "tailscale" }, box.deps), 0);
			strictEqual(readFileSync(join(box.home, "access.json"), "utf8"), '{"choice":"tailscale","url":"http://mac.tail1234.ts.net:8701"}\n');
			ok(readFileSync(join(box.home, "config.env"), "utf8").endsWith("ZGW_LAN_PORT=8701\nZGW_LAN_HOST=0.0.0.0\n"));
			ok(box.out.join("").includes("외부 접속: tailscale http://mac.tail1234.ts.net:8701 (앱 포트 8701"));
			deepStrictEqual(box.calls.pings, []);
		});
		for (const [options, access, text] of [[{}, "tailscale", "tailscale.com/download/mac"], [{ lanIp: null }, "lan", "사설 IP"], [{ lanIp: "8.8.8.8" }, "lan", "사설 IP"]] as const) {
			await withSandbox(options, async (box) => {
				strictEqual(await setup.runSetup({ ...BASE, access }, box.deps), 1);
				ok(box.err.join("").includes("외부 접속을 정하지 못했습니다") && box.err.join("").includes(text), text);
				deepStrictEqual([existsSync(join(box.home, "access.json")), existsSync(join(box.home, "config.env")), box.calls.start], [false, false, 0]);
			});
		}
	} },
	{ name: "a domain is pinged after start: success is reported, failure warns with the proxy guide and still finishes with the QR", run: async ({ setup }) => {
		const domain = { ...BASE, access: "domain" as const, domain: "https://gw.example.com" };
		await withSandbox({}, async (box) => {
			strictEqual(await setup.runSetup(domain, box.deps), 0);
			deepStrictEqual(box.calls.pings, ["https://gw.example.com"]);
			ok(box.out.join("").includes("외부 접속 확인: https://gw.example.com/api/enroll/ping 응답 정상"));
			strictEqual(box.err.length, 0);
			strictEqual(readFileSync(join(box.home, "access.json"), "utf8"), '{"choice":"domain","url":"https://gw.example.com"}\n');
		});
		await withSandbox({ ping: { ok: false, detail: "ECONNREFUSED" } }, async (box) => {
			strictEqual(await setup.runSetup(domain, box.deps), 0);
			const err = box.err.join("");
			ok(err.includes("경고: https://gw.example.com 에서 게이트웨이에 닿지 못했습니다(ECONNREFUSED)"), err);
			ok(err.includes("reverse_proxy 127.0.0.1:8701"));
			ok(!box.out.join("").includes("외부 접속 확인"));
			ok(box.out.join("").endsWith(message("ko", "webQrGuide", { port: 18200 })));
			strictEqual(existsSync(join(box.home, "access.json")), true);
		});
		await withSandbox({ startCode: 1 }, async (box) => {
			strictEqual(await setup.runSetup(domain, box.deps), 1);
			deepStrictEqual(box.calls.pings, []);
		});
		await withSandbox({}, async (box) => {
			strictEqual(await setup.runSetup({ ...BASE, access: "lan" }, box.deps), 0);
			deepStrictEqual(box.calls.pings, []);
		});
	} },
	{ name: "a rerun without --access keeps the saved choice, rechecks a domain and changes no file", run: async ({ setup }) => {
		await withSandbox({}, async (box) => {
			strictEqual(await setup.runSetup({ ...BASE, access: "domain", domain: "https://gw.example.com" }, box.deps), 0);
			const first = treeHashes(box.home);
			box.out.length = 0;
			strictEqual(await setup.runSetup(BASE, box.deps), 0);
			deepStrictEqual(treeHashes(box.home), first);
			ok(box.out.join("").includes("외부 접속: domain https://gw.example.com (바꾸려면 --access)"));
			deepStrictEqual(box.calls.pings, ["https://gw.example.com", "https://gw.example.com"]);
		});
		await withSandbox({}, async (box) => {
			mkdirSync(box.home, { recursive: true });
			writeFileSync(join(box.home, "access.json"), "{");
			strictEqual(await setup.runSetup(BASE, box.deps), 0);
			ok(box.out.includes(`${message("ko", "setupAccessGuidance")}\n`));
			ok(!readFileSync(join(box.home, "config.env"), "utf8").includes("ZGW_LAN_PORT"));
			deepStrictEqual([box.calls.prompts, box.calls.pings], [[], []]);
		});
	} },
	{ name: "setup asks no access question: the browser setup leaves access off without --access, takes --access lan, and a later run keeps the saved choice", run: async ({ setup }) => {
		const browser = { ...BASE, nonInteractive: false, acceptLicense: false, noOpen: true };
		await withSandbox({ answers: ["lan", "domain", "https://gw.example.com"] }, async (box) => {
			strictEqual(await withPage(server, box.deps, (deps) => setup.runSetup(browser, deps), async (run) => { await completePage(run); }), 0);
			deepStrictEqual(box.calls.prompts, []);
			strictEqual(existsSync(join(box.home, "access.json")), false);
			ok(!readFileSync(join(box.home, "config.env"), "utf8").includes("ZGW_LAN"));
			ok(box.out.includes(`${message("ko", "setupAccessGuidance")}\n`));
		});
		await withSandbox({}, async (box) => {
			strictEqual(await withPage(server, box.deps, (deps) => setup.runSetup({ ...browser, access: "lan" }, deps), async (run) => { await completePage(run); }), 0);
			strictEqual(JSON.parse(readFileSync(join(box.home, "access.json"), "utf8")).url, "http://192.168.1.20:8701");
			ok(box.out.join("").includes("외부 접속: lan https://192.168.1.20:8702 (앱 포트 8701"));
			box.out.length = 0;
			strictEqual(await setup.runSetup(BASE, box.deps), 0);
			ok(box.out.join("").includes("외부 접속: lan https://192.168.1.20:8702 (바꾸려면 --access)"));
			deepStrictEqual(box.calls.prompts, []);
		});
		await withSandbox({}, async (box) => {
			strictEqual(await setup.runSetup(BASE, box.deps), 0);
			deepStrictEqual(box.calls.prompts, []);
			ok(box.out.includes(`${message("ko", "setupAccessGuidance")}\n`));
		});
	} },
	{ name: "setup arguments reject a non-https domain before anything runs", run: ({ setup }) => {
		for (const domain of ["http://example.com", "https://example.com/zig", "example.com"]) {
			strictEqual(typeof setup.parseSetupArgs(["--access", "domain", "--domain", domain]), "string", domain);
		}
		ok(String(setup.parseSetupArgs(["--access", "domain", "--domain", "http://example.com"])).includes("https://"));
		deepStrictEqual(setup.parseSetupArgs(["--access", "domain", "--domain", "https://localhost:18546"]),
			{ nonInteractive: false, acceptLicense: false, engineOnly: false, access: "domain", domain: "https://localhost:18546" });
	} },
	...borrowed(windowsPhone, ({ access, setup }: Modules) => ({ access, setup }),
		"setup asks for a new --access choice once the services run, does not wait for the answer, and asks nothing while the firewall is off",
		"while the firewall is off the web asks nobody, and a choice turns the app port on as on a Mac",
		"the web answers while the approval window is open, says what the answer led to, and asks again only on request",
		"a change of the method opens the port of the new one only after the firewall lets it through",
		"a network that Windows treats as public is named, and the app port still opens",
		"improvement 820: the switch for public networks shows the rule that Windows has: it moves only after a yes, in both directions, and opens the encrypted port alone",
		"the texts that name the Mac have a Windows wording there, and a Mac keeps its own"),
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/access.ts", anchor: "export function isAccessChoice(" },
	{ file: "src/cli/access.ts", anchor: "export function parseDomain(" },
	{ file: "src/cli/access.ts", anchor: "export function parseTailscale(" },
	{ file: "src/cli/access.ts", anchor: "export function lanUrl(" },
	{ file: "src/cli/access.ts", anchor: "export function resolveAccess(" },
	{ file: "src/cli/access.ts", anchor: "export function readAccess(" },
	{ file: "src/cli/access.ts", anchor: "export function writeAccess(" },
	{ file: "src/cli/access.ts", anchor: "export function appPortEnv(" },
	{ file: "src/cli/access.ts", anchor: "export function proxyGuide(" },
	{ file: "src/cli/access.ts", anchor: "export async function pingAccess(" },
	{ file: "src/cli/access.ts", anchor: "export class DomainCheck {" },
	{ file: "src/cli/access.ts", anchor: "export async function accessItem(" },
	{ file: "src/cli/access.ts", anchor: "export function encryptedPortProblem(" },
	{ file: "src/cli/access.ts", anchor: "export async function phoneAccessItem(" },
	{ file: "src/cli/access.ts", anchor: "export async function handleAccessApi(" },
	{ file: "src/cli/access.ts", anchor: "export function foreignOrigin(" },
	{ file: "src/cli/setup.ts", anchor: "async function accessStep(" },
	{ file: "src/cli/setup.ts", anchor: "async function domainCheckStep(" },
	{ file: "src/cli/setup.ts", anchor: "if (typeof options.domain === \"string\") {", lines: 4 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	access: await import(join(src, "cli", "access.ts")) as Modules["access"],
	setup: await import(join(src, "cli", "setup.ts")) as Modules["setup"],
});
