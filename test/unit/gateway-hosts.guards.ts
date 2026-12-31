import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Targets from "../../src/agent/aside-targets.ts";
import type * as Access from "../../src/cli/access.ts";
import type * as Hosts from "../../src/gateway-hosts.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as windowsPhone from "./windows-phone.guards.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Mutation guards for agent isolation todo 20 (V20-1): the Host check the gateway listeners and the owner APIs share
// (src/gateway-hosts.ts). The module is a parameter so the mutation run can use a mutated copy of src/.
export type Modules = typeof Hosts & { readonly access: typeof Access; readonly targets: typeof Targets };
const FILE = "src/gateway-hosts.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "export function hostName(" },
	{ file: FILE, anchor: "export function hostAllowed(" },
	{ file: FILE, anchor: "export function originHosts(" },
	{ file: FILE, anchor: "export class GatewayHostGuard" },
	{ file: FILE, anchor: "export function gatewayOrigins(" },
	{ file: FILE, anchor: "export function forbiddenHost(" },
	{ file: FILE, anchor: "export function tailscaleName(" },
	{ file: FILE, anchor: "export function gatewayHostNames(" },
	{ file: FILE, anchor: "export function gatewayPortList(" },
	{ file: "src/cli/access.ts", anchor: "const TAILSCALE_LOCATIONS = ", lines: 1 },
	{ file: "src/cli/access.ts", anchor: "function tailscaleBin(" },
	{ file: "src/cli/access.ts", anchor: "export function endHelper(" },
	{ file: "src/cli/access.ts", anchor: "export async function systemTailscaleAsync(" },
];
export async function load(_src: string, root: string): Promise<Modules> {
	return { ...await import(join(root, FILE)), access: await import(join(root, "src/cli/access.ts")), targets: await import(join(root, "src/agent/aside-targets.ts")) };
}

const NETWORK = () => ({ lo0: [{ address: "127.0.0.1" }, { address: "::1" }], en0: [{ address: "192.0.2.5" }, { address: ["fe80", "::1%en0"].join("") }] }) as never;

function withHome<T>(access: string | null, run: (home: string) => T): T {
	const home = mkdtempSync(join(tmpdir(), "zgw-gateway-hosts-"));
	try {
		if (access !== null) writeFileSync(join(home, "access.json"), access);
		return run(home);
	} finally {
		removeOwnedTemp(home);
	}
}

const PORTS = { web: 8700, app: 8701, appTls: 8702, bridge: 18990, stt: 8787, tts: 23245 };
const running = (name: string) => JSON.stringify({ BackendState: "Running", Self: { DNSName: `${name}.`, TailscaleIPs: [] } });
const rand = () => crypto.randomUUID().slice(0, 6);

async function inHome<T>(access: string | null, run: (home: string) => Promise<T>): Promise<T> {
	const home = mkdtempSync(join(tmpdir(), "zgw-gateway-hosts-"));
	try {
		if (access !== null) writeFileSync(join(home, "access.json"), access);
		return await run(home);
	} finally {
		removeOwnedTemp(home);
	}
}

/**
 * A stand-in tailscale CLI at a standard install location under its own root, and the env a launchd gateway would have (a PATH without
 * any tailscale). The env goes to the lookup and the child only: the test process's own environment never changes (verifier V3-4).
 */
async function withStubCli<T>(script: string | null, run: (env: Record<string, string>) => Promise<T>): Promise<T> {
	const root = mkdtempSync(join(tmpdir(), "zgw-gateway-hosts-cli-"));
	try {
		if (script !== null) {
			mkdirSync(join(root, "opt/homebrew/bin"), { recursive: true });
			writeFileSync(join(root, "opt/homebrew/bin/tailscale"), script, { mode: 0o755 });
		}
		return await run({ PATH: "/usr/bin:/bin:/usr/sbin:/sbin", ZGW_TAILSCALE_ROOT: root });
	} finally {
		removeOwnedTemp(root);
	}
}

/** A root with stand-ins in it (`<root>/tailscale`, `<root>/bin/tailscale`) and a stand-in in a folder outside it. */
function withLookupDirs(run: (dirs: { root: string; outside: string }) => void): void {
	const base = mkdtempSync(join(tmpdir(), "zgw-gateway-hosts-lookup-"));
	try {
		const root = join(base, "root"), outside = join(base, "outside");
		for (const dir of [join(root, "bin"), outside]) mkdirSync(dir, { recursive: true });
		for (const file of [join(root, "tailscale"), join(root, "bin/tailscale"), join(outside, "tailscale")]) writeFileSync(file, "#!/bin/sh\n", { mode: 0o755 });
		run({ root, outside });
	} finally {
		removeOwnedTemp(base);
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "V2-1 the agent's protected targets come from the Host guard's names: proxy names on every scheme and port, local names on every gateway port", run: async (m) => {
		const ts = ["box", rand(), "ts", "net"].join(".");
		const domain = ["gw", rand(), "example", "net"].join(".");
		await inHome(JSON.stringify({ url: `https://${domain}` }), async (home) => {
			const guard = new m.GatewayHostGuard({ listenerHosts: ["127.0.0.1"], home, interfaces: NETWORK, hostname: () => "Mac-mini" }, 60_000, () => 0);
			await guard.refreshTailscale(async () => ({ code: 0, stdout: running(ts) }));
			strictEqual(guard.allows(`${ts}:443`), true);
			strictEqual(guard.allows(domain), true);
			const names = m.gatewayHostNames({ listenerHosts: [], home, interfaces: NETWORK, hostname: () => "Mac-mini", tailscale: () => ts });
			deepStrictEqual([...names.front].sort(), [domain, ts].sort());
			const targets = guard.agentTargets(PORTS);
			for (const url of [`https://${ts}/`, `https://${ts}:8443/x`, `http://${ts}:3000/`, `https://${domain}/`, `http://${domain}.:8701/`, "https://127.0.0.1:8700/", "http://localhost:8701/",
				"https://192.0.2.5:8700/", "http://mac-mini.local:8787/"]) strictEqual(m.targets.isProtectedUrl(url, targets), true, url);
			for (const url of ["http://127.0.0.1:3000/", "https://192.0.2.5:3000/", "http://localhost:5173/", "https://other.example/", `https://x${ts}/`])
				strictEqual(m.targets.isProtectedUrl(url, targets), false, url);
		});
		await inHome(JSON.stringify({ url: "http://192.0.2.5:8701" }), async (home) => {
			const guard = new m.GatewayHostGuard({ listenerHosts: [], home, interfaces: NETWORK, hostname: () => "Mac-mini" }, 60_000, () => 0);
			strictEqual(m.gatewayHostNames({ listenerHosts: [], home, interfaces: NETWORK, hostname: () => "Mac-mini" }).front.size, 0);
			strictEqual(m.targets.isProtectedUrl("http://192.0.2.5:3000/", guard.agentTargets(PORTS)), false);
			strictEqual(m.targets.isProtectedUrl("http://192.0.2.5:8701/", guard.agentTargets(PORTS)), true);
		});
	} },
	{ name: "V2-7 every gateway-owned port (web, both app ports, both bridge slots, speech, voice) is protected on every local name, on http and https", run: async (m) => {
		const ports = [8700, 8701, 8702, 18989, 18990, 18991, 8787, 23245];
		deepStrictEqual(m.gatewayPortList(PORTS), ports);
		await inHome(null, async (home) => {
			const targets = new m.GatewayHostGuard({ listenerHosts: [], home, interfaces: NETWORK, hostname: () => "box.example" }, 60_000, () => 0).agentTargets(PORTS);
			for (const port of ports) for (const scheme of ["http", "https"]) for (const host of ["127.0.0.1", "192.0.2.5", "box.example"])
				strictEqual(m.targets.isProtectedUrl(`${scheme}://${host}:${port}/`, targets), true, `${scheme} ${host} ${port}`);
			strictEqual(m.targets.isProtectedUrl("http://127.0.0.1:8703/", targets), false);
		});
	} },
	{ name: "V2-5 a malformed Tailscale DNS name names nothing, and a refresh that throws (even synchronously) leaves no name and does not reject", run: async (m) => {
		for (const dns of ["bad host%zz", "a/b.example", "x?y.example", ["u", "h.example"].join("@"), "h#x.example"]) strictEqual(m.tailscaleName({ code: 0, stdout: running(dns) }), null, dns);
		await inHome(null, async (home) => {
			const guard = new m.GatewayHostGuard({ listenerHosts: [], home, interfaces: () => ({}) as never, hostname: () => "box.example" }, 60_000, () => 0);
			await guard.refreshTailscale(async () => ({ code: 0, stdout: running("bad host%zz") }));
			strictEqual(guard.allows("bad:8700"), false);
			await guard.refreshTailscale(() => { throw new Error("spawn failed"); });
			deepStrictEqual(guard.agentTargets(PORTS).filter((origin) => origin.endsWith(":0")), []);
		});
	} },
	{ name: "V2-1 a fresh Tailscale name is read again only when older than its age, one read for concurrent callers", run: async (m) => {
		let now = 0;
		let reads = 0;
		const ts = ["box", rand(), "ts", "net"].join(".");
		await inHome(null, async (home) => {
			const guard = new m.GatewayHostGuard({ listenerHosts: [], home, interfaces: () => ({}) as never, hostname: () => "box.example" }, 60_000, () => now);
			const run = async () => { reads++; return { code: 0, stdout: running(ts) }; };
			await Promise.all([guard.freshTailscale(run, 1000), guard.freshTailscale(run, 1000)]);
			strictEqual(reads, 1);
			now = 999;
			await guard.freshTailscale(run, 1000);
			strictEqual(reads, 1);
			now = 1000;
			await guard.freshTailscale(run, 1000);
			strictEqual(reads, 2);
			strictEqual(m.targets.isProtectedUrl(`https://${ts}/`, guard.agentTargets(PORTS)), true);
		});
	} },
	{ name: "V3-1 with a root the lookup finds only stand-ins inside it (on PATH or under a standard location); without one, PATH decides", run: (m) => withLookupDirs((dirs) => {
		const { root, outside } = dirs;
		const env = (PATH: string, ZGW_TAILSCALE_ROOT?: string) => ({ PATH, ...(ZGW_TAILSCALE_ROOT === undefined ? {} : { ZGW_TAILSCALE_ROOT }) });
		strictEqual(m.access.tailscaleBin(env(`${root}/bin:/usr/bin`, root)), join(root, "bin/tailscale"));
		strictEqual(m.access.tailscaleBin(env(root, root)), join(root, "tailscale"));
		strictEqual(m.access.tailscaleBin(env(`${outside}:/usr/bin`, root)), null);
		strictEqual(m.access.tailscaleBin(env(`${outside}:${root}/bin`, root)), join(root, "bin/tailscale"));
		strictEqual(m.access.tailscaleBin(env("", root)), null);
		strictEqual(m.access.tailscaleBin(env(`${outside}:/usr/bin`)), join(outside, "tailscale"));
	}) },
	{ name: "V2-3/V2-4 the CLI is found at a standard install location with a launchd PATH; no CLI runs nothing; a hanging wrapper is stopped at the limit", run: async (m) => {
		const ts = ["box", rand(), "ts", "net"].join(".");
		const path = process.env.PATH;
		const found = await withStubCli(`#!/bin/sh\necho '${running(ts)}'\n`, (env) => m.access.systemTailscaleAsync(undefined, env));
		strictEqual(m.tailscaleName(found), ts);
		strictEqual(await withStubCli(null, (env) => m.access.systemTailscaleAsync(undefined, env)), null);
		const started = performance.now();
		const hung = await withStubCli(`#!/bin/sh\nsleep 20\necho '${running(ts)}'\n`, (env) => m.access.systemTailscaleAsync(300, env));
		ok(performance.now() - started < 5_000, "the limit stops the wrapper's child too");
		strictEqual(m.tailscaleName(hung), null);
		strictEqual(process.env.PATH, path);
	} },
	{ name: "a helper past its limit is ended with its tree on Windows, and one that has ended is left alone, because its number may be another program's", run: ({ access }) => {
		// Numbers no process can have, so a mutant that signals them reaches nothing.
		const ended: number[] = [];
		const end = (pid: number) => { ended.push(pid); };
		access.endHelper({ pid: 2 ** 30, exitCode: null }, "win32", end);
		access.endHelper({ pid: 2 ** 30 + 1, exitCode: 0 }, "win32", end);
		deepStrictEqual(ended, [2 ** 30]);
	} },
	{ name: "V20-1 Tailscale: the running node's DNS name is a machine name; no CLI, a failed run or no name names nothing; a failed refresh clears it", run: async (m) => {
		const name = ["box", crypto.randomUUID().slice(0, 6), "ts", "net"].join(".");
		const status = (state: string, dns: unknown) => JSON.stringify({ BackendState: state, Self: { DNSName: dns, TailscaleIPs: [] } });
		strictEqual(m.tailscaleName({ code: 0, stdout: status("Running", `${name}.`) }), name);
		for (const run of [null, { code: 1, stdout: status("Running", `${name}.`) }, { code: 0, stdout: status("Stopped", `${name}.`) }, { code: 0, stdout: "{not json" }, { code: 0, stdout: status("Running", 7) }])
			strictEqual(m.tailscaleName(run), null, JSON.stringify(run));
		withHome(null, (home) => deepStrictEqual(m.gatewayHostNames({ listenerHosts: [], home, interfaces: () => ({}) as never, hostname: () => "box.example", tailscale: () => name }).front.has(name), true));
		const home = mkdtempSync(join(tmpdir(), "zgw-gateway-hosts-"));
		try {
			const guard = new m.GatewayHostGuard({ listenerHosts: [], home, interfaces: () => ({}) as never, hostname: () => "box.example" }, 60_000, () => 0);
			strictEqual(guard.allows(`${name}:8700`), false);
			await guard.refreshTailscale(async () => ({ code: 0, stdout: status("Running", `${name}.`) }));
			strictEqual(guard.allows(`${name}:8700`), true);
			strictEqual(guard.allows("gw-alias.example:8700"), false);
			await guard.refreshTailscale(async () => { throw new Error("tailscale gone"); });
			strictEqual(guard.allows(`${name}:8700`), false);
		} finally { removeOwnedTemp(home); }
	} },
	{ name: "F2-N4 a failed Tailscale lookup is logged as a warning once per distinct failure until a lookup succeeds, and still names nothing", run: async (m) => {
		const name = ["box", rand(), "ts", "net"].join(".");
		const lines: string[] = [];
		await inHome(null, async (home) => {
			const guard = new m.GatewayHostGuard({ listenerHosts: [], home, interfaces: () => ({}) as never, hostname: () => "box.example" }, 60_000, () => 0, (line) => lines.push(line));
			await guard.refreshTailscale(async () => ({ code: 0, stdout: running(name) }));
			deepStrictEqual([guard.allows(`${name}:8700`), lines], [true, []]);
			await guard.refreshTailscale(async () => { throw new Error("spawn failed"); });
			strictEqual(guard.allows(`${name}:8700`), false);
			await guard.refreshTailscale(() => { throw new Error("spawn failed"); });
			await guard.refreshTailscale(async () => { throw "status timed out"; });
			await guard.refreshTailscale(async () => ({ code: 0, stdout: running(name) }));
			await guard.refreshTailscale(async () => { throw new Error("spawn failed"); });
			const line = (message: string) => `gateway host guard: Tailscale name lookup failed, its Serve name is refused until a lookup succeeds: ${message}`;
			deepStrictEqual(lines, [line("spawn failed"), line("status timed out"), line("spawn failed")]);
			strictEqual(guard.allows(`${name}:8700`), false);
		});
	} },
	{ name: "V20-1 host names: lower-case, no port, brackets or trailing dot; a malformed Host is null", run: (m) => {
		strictEqual(m.hostName("Gateway.Example.:8700"), "gateway.example");
		strictEqual(m.hostName("[::1]:8700"), "::1");
		strictEqual(m.hostName("192.0.2.5"), "192.0.2.5");
		strictEqual(m.hostName("a b"), null);
		strictEqual(m.hostName(""), null);
	} },
	{ name: "V20-1 owner APIs: only the exact web origin Hosts pass; listeners: a listed name passes on any port, an alias never", run: (m) => {
		const owner = m.originHosts(["http://127.0.0.1:8700", ["http://", "LOCAL", "HOST:8700"].join("")]);
		deepStrictEqual([...owner].sort(), ["127.0.0.1:8700", "localhost:8700"]);
		for (const [host, allowed] of [["127.0.0.1:8700", true], ["LOCALHOST:8700", true], ["127.0.0.1:8701", false], ["127.0.0.1", false], ["gw-alias.example:8700", false], ["", false]] as const)
			strictEqual(m.hostAllowed(host, owner), allowed, host);
		strictEqual(m.hostAllowed(null, owner), false);
		const names = new Set(["localhost", "192.0.2.5", "::1"]);
		for (const [host, allowed] of [["localhost:9", true], ["localhost.", true], ["[::1]:8700", true], ["192.0.2.5", true], ["gw-alias.example:8700", false], ["evil.localhost", false], ["a b", false]] as const)
			strictEqual(m.hostAllowed(host, names), allowed, host);
	} },
	{ name: "V20-1 machine names come from loopback, listener hosts (not wildcards), interfaces, the machine name and access.json only", run: (m) => {
		const split = (names: Hosts.GatewayHostNames) => [[...names.machine].sort(), [...names.front].sort()];
		const names = withHome(JSON.stringify({ choice: "domain", url: "https://GW.example.net:8443" }), (home) =>
			m.gatewayHostNames({ listenerHosts: ["127.0.0.1", "0.0.0.0", "::"], home, interfaces: NETWORK, hostname: () => "Mac-mini" }));
		deepStrictEqual(split(names), [["127.0.0.1", "192.0.2.5", "::1", "fe80::1", "localhost", "mac-mini", "mac-mini.local"], ["gw.example.net"]]);
		const dotted = withHome(null, (home) => m.gatewayHostNames({ listenerHosts: ["192.0.2.9"], home, interfaces: () => ({}) as never, hostname: () => "box.example" }));
		deepStrictEqual(split(dotted), [["127.0.0.1", "192.0.2.9", "::1", "box.example", "localhost"], []]);
		for (const access of ["{not json", JSON.stringify({ url: 7 }), JSON.stringify({ url: "not a url" }), JSON.stringify({ url: ["https://array.example"] }), "null"]) {
			const plain = withHome(access, (home) => m.gatewayHostNames({ listenerHosts: [], home, interfaces: () => ({}) as never, hostname: () => "box.example" }));
			deepStrictEqual(split(plain), [["127.0.0.1", "::1", "box.example", "localhost"], []], access);
		}
	} },
	{ name: "V20-1 the listener guard refreshes after its ttl, and reads once more before refusing a name it has not seen", run: (m) => {
		let reads = 0;
		let now = 0;
		let addresses = [{ address: "192.0.2.5" }];
		withHome(null, (home) => {
			const guard = new m.GatewayHostGuard({ listenerHosts: [], home, interfaces: () => { reads++; return { en0: addresses } as never; }, hostname: () => "box.example" }, 1000, () => now);
			strictEqual(guard.allows("192.0.2.5:8701"), true);
			strictEqual(guard.allows("localhost:8700"), true);
			strictEqual(reads, 1);
			now = 999;
			strictEqual(guard.allows("localhost:8700"), true);
			strictEqual(reads, 1);
			now = 1000;
			strictEqual(guard.allows("localhost:8700"), true);
			strictEqual(reads, 2);
			addresses = [{ address: "192.0.2.6" }];
			strictEqual(guard.allows("192.0.2.6:8701"), true);
			strictEqual(reads, 3);
			strictEqual(guard.allows("gw-alias.example:8700"), false);
			strictEqual(reads, 4);
			strictEqual(guard.allows(null), false);
		});
	} },
	{ name: "the entry refuses a foreign Host first, then a page of another site, and logs each refused path once a minute, without its query and 20 lines at most", run: async (m) => {
		let now = 0;
		const lines: string[] = [];
		await inHome(null, async (home) => {
			const guard = new m.GatewayHostGuard({ listenerHosts: [], home, interfaces: () => ({}) as never, hostname: () => "box.example" }, 60_000, () => now, (line) => lines.push(line));
			const ask = async (path: string, headers: Record<string, string>, method = "POST") => {
				const refused = guard.refusal(new Request(`http://localhost:8700${path}`, { method, headers: { host: "localhost:8700", ...headers } }));
				return refused === null ? null : [refused.status, (await refused.json() as { error: string }).error];
			};
			const foreign = { origin: "https://www.example.com" };
			strictEqual(await ask("/api/memo", {}), null);
			strictEqual(await ask("/api/memo", { origin: "http://localhost:8700" }), null);
			deepStrictEqual(await ask("/api/memo", { host: "gw-alias.example:8700", origin: "http://gw-alias.example:8700" }), [403, "forbidden_host"]);
			deepStrictEqual(lines, []);
			deepStrictEqual(await ask("/api/memo?text=private", foreign), [403, "forbidden_origin"]);
			const line = (method: string, path: string) => `gateway host guard: refused, sent by a page of another site: ${method} ${path}`;
			deepStrictEqual(lines, [line("POST", "/api/memo")]);
			await ask("/ws", foreign, "GET");
			now = 59_999;
			deepStrictEqual(await ask("/api/memo", foreign), [403, "forbidden_origin"]);
			deepStrictEqual(lines.splice(0), [line("POST", "/api/memo"), line("GET", "/ws")]);
			now = 60_000;
			await ask("/api/memo", foreign);
			await ask(`/${"a".repeat(300)}`, foreign);
			deepStrictEqual(lines, [line("POST", "/api/memo"), line("POST", `/${"a".repeat(199)}`)]);
			for (let n = 0; n < 30; n++) deepStrictEqual(await ask(`/${n}`, foreign), [403, "forbidden_origin"]);
			strictEqual(lines.length, 20);
			now = 119_999;
			await ask("/later", foreign);
			strictEqual(lines.length, 20);
			now = 120_000;
			await ask("/later", foreign);
			strictEqual(lines.at(-1), line("POST", "/later"));
		});
	} },
	{ name: "bug 1000: the gateway's own question passes under a Host this Mac doesn't know, nothing else does, and a page of another site stays refused", run: (m) => inHome(null, async (home) => {
		const guard = new m.GatewayHostGuard({ listenerHosts: [], home, interfaces: () => ({}) as never, hostname: () => "box.example" }, 60_000, () => 0, () => {});
		const asked: string[] = [];
		const ask = async (host: string, own: boolean, headers: Record<string, string> = {}) => {
			const refused = guard.refusal(new Request("http://localhost:8701/api/enroll/ping", { headers: { host, ...headers } }), () => { asked.push(host); return own; });
			return refused === null ? null : [refused.status, (await refused.json() as { error: string }).error];
		};
		strictEqual(await ask("new.example.com", true), null);
		deepStrictEqual(await ask("new.example.com", false), [403, "forbidden_host"]);
		deepStrictEqual(asked.splice(0), ["new.example.com", "new.example.com"]);
		strictEqual(await ask("localhost:8701", false), null);
		deepStrictEqual(asked, [], "a Host this Mac knows needs no question");
		deepStrictEqual(await ask("new.example.com", true, { origin: "https://www.example.com" }), [403, "forbidden_origin"]);
	}) },
	{ name: "V20-1 gateway origins pair every name with every port (IPv6 in brackets); the refusal is forbidden_host 403", run: async (m) => {
		deepStrictEqual(m.gatewayOrigins(["localhost", "::1"], [8700, 8701]), ["http://localhost:8700", "http://localhost:8701", "http://[::1]:8700", "http://[::1]:8701"]);
		deepStrictEqual(m.gatewayOrigins([], [8700]), []);
		const refused = m.forbiddenHost();
		deepStrictEqual([refused.status, await refused.json()], [403, { error: "forbidden_host" }]);
	} },
	...borrowed(windowsPhone, ({ access }: Modules) => ({ access }),
		"Tailscale is found on PATH or in Program Files on Windows, and a test root keeps the lookup inside"),
];
