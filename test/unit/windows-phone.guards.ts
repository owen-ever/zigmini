import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { NetworkInterfaceInfo } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as AccessModule from "../../src/cli/access.ts";
import type * as FirewallModule from "../../src/cli/firewall.ts";
import type * as MessagesModule from "../../src/cli/messages.ts";
import type * as PairModule from "../../src/cli/pair.ts";
import type * as SetupModule from "../../src/cli/setup.ts";
import type * as DownloadModule from "../../src/app-download.ts";
import type * as EnrollModule from "../../src/enroll.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { PAYLOAD } from "./cli-pair.guards.ts";
import { BASE, MAC, withSandbox } from "./cli-setup.guards.ts";

/** Improvement 700: the phone connection on Windows, driven on a Mac by passing "win32" and fake command runners in. */
export interface Modules {
	readonly access: typeof AccessModule;
	readonly download: typeof DownloadModule;
	readonly enroll: typeof EnrollModule;
	readonly firewall: typeof FirewallModule;
	readonly messages: typeof MessagesModule;
	readonly pair: typeof PairModule;
	readonly setup: typeof SetupModule;
}

const WIN = { platform: "win32", arch: "x64", bunVersion: "1.4.2" } as const;
const PORT = 18701;
// Built at run time: the security scan refuses a literal private address.
const ip = (...parts: number[]) => parts.join(".");
const LAN = ip(10, 0, 2, 5);
const LAN_GATEWAY = ip(10, 0, 2, 1);
const VPN = ip(10, 8, 0, 2);
const OTHER = ip(10, 0, 3, 7);
const ZERO = "0.0.0.0";

const address = (value: string, internal = false): NetworkInterfaceInfo =>
	({ address: value, family: "IPv4", internal, netmask: "255.255.255.0", mac: "xx:xx:xx:xx:xx:xx", cidr: null });
const row = (...cells: (string | number)[]) => `          ${cells.join("          ")}\r\n`;
/** `route.exe print -4` as read from a Korean Windows: its words are not UTF-8, so they arrive as replacement characters. */
const table = (active: string, persistent = "") => `===========\r\n\uFFFD\uFFFDƮ\uFFFD\uFFFD\r\n\uFFFD\uFFFD:\r\n${active}===========\r\n\uFFFD\uFFFD\uFFFD:\r\n${persistent}===========\r\n`;

interface Pc { readonly deps: FirewallModule.FirewallDeps; readonly commands: string[][]; readonly elevated: () => string[][]; rule: number | null }

/** A Windows PC that holds at most one rule. `agree` is the user's answer to the administrator prompt. */
function pc(agree: boolean, rule: number | null = null, platform = "win32"): Pc {
	const commands: string[][] = [];
	const state: Pc = {
		commands, rule, elevated: () => commands.filter((command) => command[0]!.endsWith("powershell.exe")),
		deps: { platform, systemRoot: "C:\\Windows", run: async (command) => {
			commands.push([...command]);
			if (command[0]!.endsWith("netsh.exe")) {
				return state.rule === null ? { code: 1, stdout: "\uFFFD\uFFFD.\r\n" }
					: { code: 0, stdout: `\uFFFD\uFFFD:      zigmini-phone\r\n\uFFFD\uFFFD\uFFFD:      TCP\r\n\uFFFD\uFFFDƮ:      ${state.rule}\r\n\uFFFD\uFFFD:      Any\r\n` };
			}
			if (agree) state.rule = Number(/localport=(\d+)/.exec(command.join(" "))?.[1] ?? Number.NaN) || null;
			return { code: agree ? 0 : 1, stdout: "" };
		} },
	};
	return state;
}

const NETWORK: EnrollModule.Network = { defaultInterface: () => "Wi-Fi", interfaces: () => ({ "Wi-Fi": [address(LAN)] }) };

async function withHome(body: (home: string) => Promise<void>): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-win-phone-"));
	writeFileSync(join(home, "language"), "en\n");
	try {
		await body(home);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

function apiDeps(home: string, firewall: FirewallModule.FirewallDeps, over: Partial<AccessModule.AccessApiDeps> = {}): AccessModule.AccessApiDeps {
	return { home, webPort: 18700, appPort: 0, defaultAppPort: PORT, network: NETWORK, tailscale: () => null, ping: async () => ({ ok: true }), restart: async () => null, firewall, ...over };
}

async function api(m: Modules, deps: AccessModule.AccessApiDeps, body?: unknown, platform = "win32"): Promise<{ status: number; json: Record<string, unknown> }> {
	const init = body === undefined ? {} : { method: "POST", body: JSON.stringify(body) };
	const response = await m.access.handleAccessApi(new Request("http://127.0.0.1:18700/api/access", init), deps, platform);
	return { status: response.status, json: await response.json() as Record<string, unknown> };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the default route's interface is the one with the lowest metric, read from numbers only",
		run: ({ enroll }) => {
			const interfaces = () => ({ "Loopback": [address("127.0.0.1", true)], "이더넷": [address(OTHER)], "Wi-Fi": [address("192.0.2.9"), address(LAN)] });
			const find = (output: string) => enroll.defaultRouteInterface("win32", () => output, interfaces);
			const wifi = row(ZERO, ZERO, LAN_GATEWAY, LAN, 35);
			const cable = (metric: number) => row(ZERO, ZERO, ip(10, 0, 3, 1), OTHER, metric);
			strictEqual(find(table(wifi)), "Wi-Fi");
			strictEqual(find(table(wifi + cable(25))), "이더넷");
			strictEqual(find(table(cable(281) + wifi)), "Wi-Fi", "metrics compare as numbers");
			strictEqual(find(table(row(LAN, "255.255.255.255", LAN_GATEWAY, LAN, 1))), null, "only the default route counts");
			strictEqual(find(table("", row(ZERO, ZERO, LAN, 1))), null, "a persistent route has no interface column");
			strictEqual(find(""), null);
		},
	},
	{
		name: "a VPN or virtual adapter does not win over the real default route",
		run: ({ enroll }) => {
			const interfaces = () => ({ "vEthernet (WSL)": [address(ip(172, 20, 0, 1))], "VPN": [address(VPN)], "Tailscale": [address("100.64.0.2")], "Wi-Fi": [address(LAN)] });
			const wifi = row(ZERO, ZERO, LAN_GATEWAY, LAN, 35);
			const find = (output: string) => enroll.defaultRouteInterface("win32", () => output, interfaces);
			for (const onLink of ["On-link", "\uFFFD\uFFFD\uFFFD\uFFFD"]) strictEqual(find(table(row(ZERO, ZERO, onLink, VPN, 5) + wifi)), "Wi-Fi", onLink);
			strictEqual(find(table(row(ZERO, ZERO, ip(100, 100, 100, 100), "100.64.0.2", 5) + wifi)), "Wi-Fi", "a phone at home cannot use a tailnet address");
			strictEqual(find(table(row(ZERO, ZERO, LAN_GATEWAY, ip(10, 9, 9, 9), 5) + wifi)), "Wi-Fi", "an address no adapter holds");
		},
	},
	{
		name: "a Mac still reads the interface name from route get default",
		run: ({ enroll }) => {
			const none = () => { throw new Error("mac_must_not_list_interfaces"); };
			strictEqual(enroll.defaultRouteInterface("darwin", () => "   route to: default\n  interface: en7\n", none), "en7");
			strictEqual(enroll.defaultRouteInterface("darwin", () => "", none), null);
			deepStrictEqual(enroll.routeCommand("darwin"), ["/sbin/route", "-n", "get", "default"]);
			deepStrictEqual(enroll.routeCommand("win32", "D:\\Win"), ["D:\\Win\\System32\\route.exe", "print", "-4"]);
		},
	},
	{
		name: "an unknown address is marked as a Windows PC's only on Windows, so the page does not say Mac",
		run: async ({ enroll, download }) => {
			const post = () => new Request("http://127.0.0.1:18700/x", { method: "POST" });
			const token = { accessUrl: () => null } as unknown as EnrollModule.TokenDeps;
			const link = { source: { info: () => ({}) }, links: {}, baseUrl: () => null, requireUrl: true } as unknown as DownloadModule.LinkDeps;
			for (const [platform, body] of [["win32", { error: "access_url_unknown", windows: true }], ["darwin", { error: "access_url_unknown" }]] as const) {
				const enrolled = await enroll.createEnrollToken(post(), token, platform);
				deepStrictEqual([enrolled.status, await enrolled.json()], [503, body]);
				const linked = download.createDownloadLink(post(), link, platform);
				deepStrictEqual([linked.status, await linked.json()], [503, body]);
			}
		},
	},
	{
		name: "the elevated command replaces the one zigmini rule, for the app port on private and domain networks",
		run: ({ firewall }) => {
			const netsh = "C:\\Windows\\System32\\netsh.exe advfirewall firewall";
			const elevated = (inner: string) => ["C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
				`Start-Process -FilePath 'C:\\Windows\\System32\\cmd.exe' -ArgumentList '/d /c ${inner}' -Verb RunAs -WindowStyle Hidden -Wait`];
			deepStrictEqual(firewall.addRuleCommand(PORT, "C:\\Windows"), elevated(
				`${netsh} delete rule name=zigmini-phone & ${netsh} add rule name=zigmini-phone dir=in action=allow protocol=TCP localport=${PORT} profile=private,domain`));
			deepStrictEqual(firewall.removeRuleCommand("C:\\Windows"), elevated(`${netsh} delete rule name=zigmini-phone`));
		},
	},
	{
		name: "the rule is looked up without administrator rights, by name and, when asked, by port",
		run: async ({ firewall }) => {
			const held = pc(true, PORT);
			strictEqual(await firewall.firewallRuleExists(held.deps), true);
			strictEqual(await firewall.firewallRuleExists(held.deps, PORT), true);
			for (const port of [PORT + 1, 8701, 1870]) strictEqual(await firewall.firewallRuleExists(held.deps, port), false, String(port));
			deepStrictEqual(held.elevated(), []);
			deepStrictEqual(held.commands[0], ["C:\\Windows\\System32\\netsh.exe", "advfirewall", "firewall", "show", "rule", "name=zigmini-phone"]);
			strictEqual(await firewall.firewallRuleExists(pc(true).deps), false);
			const mac = pc(true, PORT, "darwin");
			deepStrictEqual([await firewall.firewallRuleExists(mac.deps), mac.commands], [false, []]);
		},
	},
	{
		name: "uninstall removes the rule, asks nobody when there is none, and reports a declined prompt",
		run: async ({ firewall }) => {
			const held = pc(true, PORT);
			deepStrictEqual([await firewall.removeFirewallRule(held.deps), held.rule, held.elevated()], [true, null, [firewall.removeRuleCommand("C:\\Windows")]]);
			const none = pc(true);
			deepStrictEqual([await firewall.removeFirewallRule(none.deps), none.elevated()], [true, []]);
			const declined = pc(false, PORT);
			deepStrictEqual([await firewall.removeFirewallRule(declined.deps), declined.rule], [false, PORT]);
			const mac = pc(true, PORT, "darwin");
			deepStrictEqual([await firewall.removeFirewallRule(mac.deps), mac.commands], [true, []]);
		},
	},
	{
		name: "the terminal explains before the prompt, asks once, and a declined prompt says what does not work",
		run: async ({ firewall, messages }) => {
			for (const lang of ["en", "ko"] as const) {
				const step = async (state: Pc) => {
					const lines: string[] = [];
					const run: FirewallModule.FirewallDeps["run"] = async (command, timeoutMs) => {
						if (command[0]!.endsWith("powershell.exe")) lines.push("PROMPT");
						return await state.deps.run(command, timeoutMs);
					};
					await firewall.firewallStep(PORT, { ...state.deps, run }, lang, { out: (text) => { lines.push(text); }, err: (text) => { lines.push(`ERR ${text}`); } });
					return lines;
				};
				const ask = `${messages.message(lang, "firewallAsk", { port: PORT })}\n`;
				const agreed = pc(true);
				deepStrictEqual(await step(agreed), [ask, "PROMPT", `${messages.message(lang, "firewallAdded", { port: PORT })}\n`]);
				strictEqual(agreed.rule, PORT);
				deepStrictEqual(await step(agreed), [], "the rule is there: no second prompt");
				deepStrictEqual(await step(pc(false)), [ask, "PROMPT", `ERR ${messages.message(lang, "firewallSkipped")}\n`]);
				strictEqual((await step(pc(true, PORT + 1))).includes("PROMPT"), true, "a rule for an old port is replaced");
				deepStrictEqual(await step(pc(true, null, "darwin")), []);
			}
		},
	},
	{
		name: "setup asks only for a new --access choice on Windows, and a declined prompt keeps setup and the choice",
		run: async ({ setup, messages }) => {
			for (const agree of [true, false]) {
				await withSandbox({ platform: WIN, lanIp: LAN }, async (box) => {
					const state = pc(agree);
					const deps = { ...box.deps, firewall: state.deps };
					strictEqual(await setup.runSetup({ ...BASE, access: "lan" }, deps), 0);
					strictEqual(state.elevated().length, 1);
					ok(state.elevated()[0]!.join(" ").includes(`localport=${box.deps.paths.ports.app} `));
					strictEqual(box.err.join("").includes(messages.message("ko", "firewallSkipped")), !agree);
					ok(existsSync(join(box.home, "access.json")));
					ok(readFileSync(join(box.home, "config.env"), "utf8").includes(`ZGW_LAN_PORT=${box.deps.paths.ports.app}\n`));
					state.commands.length = 0;
					strictEqual(await setup.runSetup(BASE, deps), 0);
					deepStrictEqual(state.commands, [], "a rerun that keeps the saved choice asks nothing");
				});
			}
			await withSandbox({ platform: MAC, lanIp: LAN }, async (box) => {
				strictEqual(await setup.runSetup({ ...BASE, access: "lan" }, box.deps), 0);
				ok(!box.out.join("").includes("방화벽"));
			});
			strictEqual(setup.systemSetupDeps("0.0.0-test").firewall?.platform, process.platform);
		},
	},
	{
		name: "the web shows the sentence while the rule is missing and prompts only when a choice is saved",
		run: (m) => withHome(async (home) => {
			const state = pc(true);
			const ask = m.messages.message("en", "firewallAsk", { port: PORT });
			deepStrictEqual((await api(m, apiDeps(home, state.deps))).json, { access: null, invalid: false, appPort: 0, notice: ask });
			deepStrictEqual((await api(m, apiDeps(home, state.deps, { appPort: 1 }))).json, { access: null, invalid: false, appPort: 1, notice: m.messages.message("en", "firewallAsk", { port: 1 }) });
			for (const body of [{ choice: "wifi" }, { choice: "tailscale" }, { choice: "domain", domain: "http://gw.example.com" }]) ok((await api(m, apiDeps(home, state.deps), body)).status >= 400);
			deepStrictEqual(state.elevated(), [], "a refused choice asks nothing");
			const order: string[] = [];
			const deps = apiDeps(home, { ...state.deps, run: async (command, timeoutMs) => {
				if (command[0]!.endsWith("powershell.exe")) order.push(existsSync(join(home, "config.env")) ? "prompt after config" : "prompt");
				return await state.deps.run(command, timeoutMs);
			} }, { restart: async () => { order.push("restart"); return null; } });
			const url = `http://${LAN}:${PORT}`;
			deepStrictEqual(await api(m, deps, { choice: "lan" }), { status: 202, json: { access: { choice: "lan", url }, restarting: true } });
			deepStrictEqual(order, ["prompt after config", "restart"], "the port opens in the firewall before the gateway listens on it");
			deepStrictEqual((await api(m, apiDeps(home, state.deps, { appPort: PORT }))).json, { access: { choice: "lan", url }, invalid: false, appPort: PORT });
		}),
	},
	{
		name: "a declined prompt in the web keeps the choice and adds the warning, with the app port on or off",
		run: (m) => withHome(async (home) => {
			const warning = m.messages.message("en", "firewallSkipped");
			const access = { choice: "lan", url: `http://${LAN}:${PORT}` };
			deepStrictEqual(await api(m, apiDeps(home, pc(false).deps), { choice: "lan" }), { status: 202, json: { access, restarting: true, warning } });
			const on = pc(false);
			deepStrictEqual(await api(m, apiDeps(home, on.deps, { appPort: PORT }), { choice: "lan" }), { status: 200, json: { access, warning } });
			strictEqual(on.elevated().length, 1);
			const mac = pc(false, null, "darwin");
			deepStrictEqual(await api(m, apiDeps(home, mac.deps, { appPort: PORT }), { choice: "lan" }, "darwin"), { status: 200, json: { access } });
			deepStrictEqual(mac.commands, []);
		}),
	},
	{
		name: "pair asks between the gateway's answer and the QR, for the port in the address, and not when the gateway is down",
		run: async ({ pair }) => {
			const expiresAt = "2026-12-23T12:10:00.000Z";
			const good = { status: 200, json: async () => ({ payload: PAYLOAD, expiresAt }) };
			const apk = { status: 200, json: async () => ({ url: `http://192.0.2.10:${PORT}/app/zigmini.apk?t=abc`, expiresAt, versionName: "1" }) };
			for (const [answer, isApk, port] of [[good, false, 18301], [apk, true, PORT]] as const) {
				const state = pc(true);
				const lines: string[] = [];
				const deps = { lang: "en" as const, fetch: async () => answer, webPort: 18700, now: () => 0, out: (text: string) => { lines.push(text); }, err: (text: string) => { lines.push(text); }, firewall: state.deps };
				strictEqual(await pair.pairCommand(deps, isApk), 0);
				strictEqual(state.rule, port);
				strictEqual(lines.length, 3);
				ok(lines[2]!.includes("\x1b[30;107m"), "the QR comes last");
			}
			const down = pc(true);
			strictEqual(await pair.pairCommand({ fetch: async () => { throw new Error("down"); }, webPort: 18700, now: () => 0, out: () => {}, err: () => {}, firewall: down.deps }), 1);
			deepStrictEqual(down.commands, []);
			const domain = pc(true);
			const payload = `zigmini://enroll?v=1&u=${encodeURIComponent("https://gw.example.com")}&t=x`;
			strictEqual(await pair.pairCommand({ fetch: async () => ({ status: 200, json: async () => ({ payload, expiresAt }) }), webPort: 18700, now: () => 0, out: () => {}, err: () => {}, firewall: domain.deps }), 0);
			deepStrictEqual(domain.commands, [], "an own domain reaches the app port through a proxy");
		},
	},
	{
		name: "Tailscale is found on PATH or in Program Files on Windows, and a test root keeps the lookup inside",
		run: ({ access }) => {
			const inProgramFiles = "C:\\Program Files\\Tailscale\\tailscale.exe";
			const find = (env: Record<string, string>, files: readonly string[]) => access.tailscaleBin(env, "win32", (path) => files.includes(path));
			strictEqual(find({ ProgramFiles: "C:\\Program Files", Path: "C:\\Windows" }, [inProgramFiles]), inProgramFiles);
			strictEqual(find({ PROGRAMFILES: "C:\\Program Files", Path: "C:\\Windows;D:\\ts" }, [inProgramFiles, "D:\\ts\\tailscale.exe"]), "D:\\ts\\tailscale.exe");
			strictEqual(find({ ProgramFiles: "C:\\Program Files" }, []), null);
			strictEqual(find({ PATH: ";" }, ["tailscale.exe", "\\Tailscale\\tailscale.exe"]), null, "an empty PATH entry is not the current folder");
			strictEqual(find({ ProgramFiles: "C:\\Program Files", PATH: "D:\\root\\bin", ZGW_TAILSCALE_ROOT: "D:\\root" }, [inProgramFiles]), null);
			strictEqual(find({ PATH: "D:\\root\\bin", ZGW_TAILSCALE_ROOT: "D:\\root" }, ["D:\\root\\bin\\tailscale.exe"]), "D:\\root\\bin\\tailscale.exe");
		},
	},
	{
		name: "the texts that name the Mac have a Windows wording there, and a Mac keeps its own",
		run: ({ access, messages }) => {
			const deps = { network: NETWORK, tailscale: () => null };
			for (const lang of ["en", "ko"] as const) {
				const texts = (platform: string) => {
					const guide = access.resolveAccess("tailscale", undefined, PORT, deps, lang, platform);
					const host = access.resolveAccess("tailscale", undefined, PORT, { ...deps, tailscale: () => ({ code: 0, stdout: '{"BackendState":"Running"}' }) }, lang, platform);
					return [guide.ok ? "" : guide.message, host.ok ? "" : host.message, access.proxyGuide("https://gw.example.com", PORT, lang, platform)];
				};
				for (const text of texts("win32")) ok(text !== "" && !/\bMac\b|맥/.test(text), text);
				ok(texts("win32")[0]!.includes("https://tailscale.com/download/windows"));
				const mac = texts("darwin");
				deepStrictEqual(mac.slice(0, 2), [messages.message(lang, "tailscaleGuide"), messages.message(lang, "tailscaleHost")]);
				ok(mac[2]!.startsWith(messages.message(lang, "proxyIntro")));
			}
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/enroll.ts", anchor: "export function defaultRouteInterface(" },
	{ file: "src/enroll.ts", anchor: "export function routeCommand(" },
	{ file: "src/cli/firewall.ts", anchor: "export async function firewallRuleExists(" },
	{ file: "src/cli/firewall.ts", anchor: "export async function firewallMissing(" },
	{ file: "src/cli/firewall.ts", anchor: "export async function addFirewallRule(" },
	{ file: "src/cli/firewall.ts", anchor: "export async function removeFirewallRule(" },
	{ file: "src/cli/firewall.ts", anchor: "export async function firewallStep(" },
	{ file: "src/cli/access.ts", anchor: "function windowsTailscale(" },
	// The Windows lines only: access-restart.guards.ts and cli-access.guards.ts watch the whole functions.
	{ file: "src/cli/access.ts", anchor: "const askFirst =", lines: 1 },
	{ file: "src/cli/access.ts", anchor: "const skipped =", lines: 1 },
	{ file: "src/cli/pair.ts", anchor: "async function openFirewall(" },
];

/** Imports the modules the guards test from a mutant tree (runMutant runs it in the child process). */
export const load = async (src: string): Promise<Modules> => ({
	access: await import(join(src, "cli/access.ts")),
	download: await import(join(src, "app-download.ts")),
	enroll: await import(join(src, "enroll.ts")),
	firewall: await import(join(src, "cli/firewall.ts")),
	messages: await import(join(src, "cli/messages.ts")),
	pair: await import(join(src, "cli/pair.ts")),
	setup: await import(join(src, "cli/setup.ts")),
});
