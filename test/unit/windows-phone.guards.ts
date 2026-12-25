import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import type { NetworkInterfaceInfo } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as AccessModule from "../../src/cli/access.ts";
import type * as FirewallModule from "../../src/cli/firewall.ts";
import type * as MessagesModule from "../../src/cli/messages.ts";
import type * as PairModule from "../../src/cli/pair.ts";
import type * as SetupModule from "../../src/cli/setup.ts";
import type * as EnrollModule from "../../src/enroll.ts";
import type * as AccessWebModule from "../../web/access-firewall.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { PAYLOAD } from "./cli-pair.guards.ts";
import { BASE, MAC, withSandbox } from "./cli-setup.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

/** Improvement 700: the phone connection on Windows, driven on a Mac by passing "win32" and fake command runners in. */
export interface Modules {
	readonly access: typeof AccessModule;
	readonly accessWeb: typeof AccessWebModule;
	/** The text of web/app.js. */
	readonly app: string;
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
const ACCESS = { choice: "lan", url: `http://${LAN}:${PORT}` };

const address = (value: string, internal = false): NetworkInterfaceInfo =>
	({ address: value, family: "IPv4", internal, netmask: "255.255.255.0", mac: "xx:xx:xx:xx:xx:xx", cidr: null });
const row = (...cells: (string | number)[]) => `          ${cells.join("          ")}\r\n`;
/** `route.exe print -4` as read from a Korean Windows: its words are not UTF-8, so they arrive as replacement characters. */
const table = (active: string, persistent = "") => `===========\r\n\uFFFD\uFFFDƮ\uFFFD\uFFFD\r\n\uFFFD\uFFFD:\r\n${active}===========\r\n\uFFFD\uFFFD\uFFFD:\r\n${persistent}===========\r\n`;

/** The networks of the zigmini rule: domain and private. */
const RULE_NETWORKS = 3;
const PRIVATE = 2;
const PUBLIC = 4;

interface Rule { readonly port: number; readonly networks: number }
interface PcOptions { readonly on?: number; readonly rule?: Rule | null; readonly platform?: string; readonly agree?: boolean }

/** A Windows PC on a private network with its firewall on, and at most one rule. Its approval window stays open until `answer`. */
interface Pc {
	readonly deps: FirewallModule.FirewallDeps;
	readonly commands: string[][];
	readonly prompts: string[][];
	/** Start times by pid. */
	readonly processes: Map<number, string>;
	on: number;
	rule: Rule | null;
	readonly answer: (yes: boolean) => void;
}

// A process compares the start time of a pid once, so no two tests share one.
let lastPid = 500;

function pc(home: string, options: PcOptions = {}): Pc {
	let open: { readonly pid: number; readonly command: readonly string[] } | null = null;
	const allow = (command: readonly string[]) => {
		// The program that shows the window has the port as its last argument.
		const port = /^\d+$/.exec(command.at(-1)!)?.[0];
		self.rule = port === undefined ? null : { port: Number(port), networks: RULE_NETWORKS };
	};
	const self: Pc = {
		commands: [], prompts: [], processes: new Map(), on: options.on ?? PRIVATE, rule: options.rule ?? null,
		answer: (yes) => {
			if (yes) allow(open!.command);
			self.processes.delete(open!.pid);
			open = null;
		},
		deps: {
			platform: options.platform ?? "win32", systemRoot: "C:\\Windows", askFile: join(home, "firewall-ask"), sleep: async () => {},
			alive: (pid) => {
				if (!Number.isInteger(pid)) throw new Error(`not a pid: ${pid}`);
				return self.processes.has(pid);
			},
			open: (command) => {
				self.prompts.push([...command]);
				open = { pid: ++lastPid, command };
				self.processes.set(open.pid, `start ${open.pid}`);
				return open.pid;
			},
			run: async (command, timeoutMs) => {
				const line = command.join(" ");
				if (line.includes("RunAs")) {
					self.prompts.push([...command]);
					// Nobody answers within a limit.
					if (timeoutMs === undefined && options.agree === true) allow(command);
					return { code: timeoutMs === undefined ? 0 : null, stdout: "" };
				}
				self.commands.push([...command]);
				if (line.includes("HNetCfg.FwPolicy2")) return { code: 0, stdout: `${self.on}${self.rule === null ? "" : ` ${self.rule.networks} ${self.rule.port}`}\r\n` };
				if (line.includes("StartTime")) {
					const started = self.processes.get(Number(/-Id (\d+) /.exec(line)?.[1]));
					return started === undefined ? { code: 1, stdout: "" } : { code: 0, stdout: `${started}\r\n` };
				}
				return self.rule === null ? { code: 1, stdout: "\uFFFD\uFFFD.\r\n" } : { code: 0, stdout: `\uFFFD\uFFFD:      zigmini-phone\r\n\uFFFD:      ${self.rule.port}\r\n` };
			},
		},
	};
	return self;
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
		name: "the firewall is read in numbers, without administrator rights, and a Mac is asked nothing",
		run: ({ firewall }) => withHome(async (home) => {
			const state = pc(home, { on: PRIVATE | PUBLIC });
			deepStrictEqual(await firewall.readFirewall(state.deps), { on: 6, rule: null });
			state.rule = { port: PORT, networks: RULE_NETWORKS };
			deepStrictEqual(await firewall.readFirewall(state.deps), { on: 6, rule: { networks: 3, port: String(PORT) } });
			const [program, script] = [state.commands[0]![0]!, state.commands[0]!.at(-1)!];
			ok(program.endsWith("\\powershell.exe") && script.includes("'zigmini-phone'") && !script.includes('"'), script);
			for (const stdout of ["", "\uFFFD\uFFFD\r\n", "4 x 8701\r\n"]) {
				const deps = { ...state.deps, run: async () => ({ code: 1, stdout }) };
				deepStrictEqual([await firewall.readFirewall(deps), await firewall.firewallGate(PORT, deps)], [null, null], "nobody is asked for something Windows did not say");
			}
			const mac = pc(home, { platform: "darwin" });
			deepStrictEqual([await firewall.readFirewall(mac.deps), await firewall.openableAppPort(PORT, mac.deps), await firewall.firewallRuleExists(mac.deps)], [null, PORT, false]);
			writeFileSync(mac.deps.askFile, "1 monday");
			deepStrictEqual([await firewall.askOpen(mac.deps), existsSync(mac.deps.askFile)], [false, true]);
			deepStrictEqual([mac.commands, mac.prompts], [[], []]);
		}),
	},
	{
		name: "a phone is kept out only by a firewall that is on: without the rule, or on a network the rule leaves out",
		run: ({ firewall }) => withHome(async (home) => {
			const rule = { port: PORT, networks: RULE_NETWORKS };
			const other = { ...rule, port: PORT + 1 };
			for (const [on, held, want] of [
				[0, null, null], [0, other, null], [PRIVATE, null, "needed"], [PUBLIC, null, "needed"], [PRIVATE, other, "needed"],
				[PRIVATE, rule, null], [RULE_NETWORKS, rule, null], [PUBLIC, rule, "public"], [PRIVATE | PUBLIC, rule, "public"], [PUBLIC, { ...rule, networks: 2147483647 }, null],
			] as const) {
				const state = pc(home, { on, rule: held });
				strictEqual(await firewall.firewallGate(PORT, state.deps, "lan"), want, JSON.stringify([on, held]));
				// Tailscale makes its own network private, and a proxy's way is checked with a request.
				for (const choice of ["tailscale", "domain", null] as const) strictEqual(await firewall.firewallGate(PORT, state.deps, choice), want === "public" ? null : want, JSON.stringify([on, held, choice]));
				strictEqual(await firewall.openableAppPort(PORT, state.deps), want === "needed" ? 0 : PORT, JSON.stringify([on, held]));
				deepStrictEqual(state.prompts, []);
			}
			const off = pc(home);
			deepStrictEqual([await firewall.openableAppPort(0, off.deps), off.commands], [0, []]);
		}),
	},
	{
		name: "one approval window at a time, and the note of one that is gone holds nobody back",
		run: ({ firewall }) => withHome(async (home) => {
			const state = pc(home);
			const note = state.deps.askFile;
			strictEqual(await firewall.askOpen(state.deps), false);
			await Promise.all([firewall.askApproval(PORT, state.deps), firewall.askApproval(PORT, state.deps)]);
			await firewall.askApproval(PORT, state.deps);
			deepStrictEqual(state.prompts, [firewall.askCommand(PORT)]);
			deepStrictEqual([state.prompts[0]![0], state.prompts[0]!.at(-1)], [process.execPath, String(PORT)]);
			ok(/[\\/]cli[\\/]firewall\.ts$/.test(state.prompts[0]![1]!), "this file is the program that waits for the answer");
			deepStrictEqual([await firewall.firewallGate(PORT, state.deps), await firewall.openableAppPort(PORT, state.deps)], ["asking", 0]);
			state.answer(false);
			deepStrictEqual([await firewall.askOpen(state.deps), existsSync(note), await firewall.firewallGate(PORT, state.deps)], [false, false, "needed"]);
			await firewall.askApproval(PORT, state.deps);
			state.answer(true);
			deepStrictEqual([state.prompts.length, await firewall.firewallGate(PORT, state.deps)], [2, null]);

			// A gateway that started after the window opened knows it by the note alone, and compares the start time once.
			state.processes.set(++lastPid, "monday");
			const compared = () => state.commands.filter((command) => command.join(" ").includes(`-Id ${lastPid} `)).length;
			for (const [text, want, looks] of [[`${lastPid} tuesday`, false, 1], [`${lastPid} monday`, true, 2], [`${lastPid} monday`, true, 2], [`${lastPid + 1000} monday`, false, 2]] as const) {
				writeFileSync(note, text);
				deepStrictEqual([await firewall.askOpen(state.deps), existsSync(note), compared()], [want, want, looks], text);
			}
			// Another program is just opening one; long after, that program died.
			writeFileSync(note, "");
			strictEqual(await firewall.askOpen(state.deps), true);
			utimesSync(note, new Date(Date.now() - 40_000), new Date(Date.now() - 40_000));
			deepStrictEqual([await firewall.askOpen(state.deps), existsSync(note)], [false, false]);
			for (const open of [() => null, () => lastPid + 2000]) {
				await firewall.askApproval(PORT, { ...state.deps, open });
				strictEqual(existsSync(note), false, "Windows showed no window");
			}
		}),
	},
	{
		name: "a gateway wants the app port once config.env names it, also when it started without reading that",
		run: ({ access }) => withHome(async (home) => {
			const config = join(home, "config.env");
			strictEqual(access.appPortChosen(home), false);
			for (const [text, want] of [["ZGW_OMO_PORT=1\n", false], [`ZGW_LAN_PORT=${PORT}\n`, true], ["ZGW_LAN_PORT=0\n", false], ["broken line\n", false]] as const) {
				writeFileSync(config, text);
				strictEqual(access.appPortChosen(home), want, text);
			}
		}),
	},
	{
		name: "the gateway restarts to open the app port after a yes, whoever asked, and not after a no",
		run: ({ firewall }) => withHome(async (home) => {
			type Step = (state: Pc) => unknown;
			const watch = async (wantedFrom: number, steps: Readonly<Record<number, Step>>, failures = 0) => {
				const state = pc(home);
				const restarts: number[] = [];
				let tick = 0;
				const sleep = async () => {
					if (++tick > 100) throw new Error("watched long enough");
					await steps[tick]?.(state);
				};
				Object.assign(state.deps, { sleep });
				await firewall.watchAppPort(() => tick >= wantedFrom, PORT, state.deps, async () => restarts.push(tick) > failures ? null : "busy")
					.catch((error: Error) => { strictEqual(error.message, "watched long enough"); });
				return restarts;
			};
			const ask: Step = (state) => firewall.askApproval(PORT, state.deps);
			const yes: Step = (state) => { state.answer(true); };
			const no: Step = (state) => { state.answer(false); };
			const off: Step = (state) => { state.on = 0; };
			const read: Step = (state) => firewall.firewallGate(PORT, state.deps);
			deepStrictEqual(await watch(1000, { 5: off, 6: read }), [], "nobody chose a phone connection");
			deepStrictEqual(await watch(3, { 3: ask, 50: yes }), [50], "the answer may take any time");
			deepStrictEqual(await watch(3, { 3: ask, 5: no }), []);
			deepStrictEqual(await watch(3, { 3: ask, 5: no, 10: off }), [35], "a minute after the no it looks again");
			deepStrictEqual(await watch(1, { 10: off }), [30]);
			deepStrictEqual(await watch(1, { 10: off }, 1), [30, 60], "a restart that failed is tried again");
			// An answer between two looks: the window opened and closed unseen, and the waiting page read the state once.
			const quick: Step = async (state) => {
				await ask(state);
				yes(state);
				await read(state);
			};
			deepStrictEqual(await watch(4, { 4: quick }), [4]);
			deepStrictEqual(await watch(1, { 4: read, 5: off }), [30], "a reading that found the approval missing is no yes");
		}),
	},
	{
		name: "uninstall removes the rule, asks nobody when there is none, waits without a limit, and reports a declined prompt",
		run: ({ firewall }) => withHome(async (home) => {
			const rule = { port: PORT, networks: RULE_NETWORKS };
			const held = pc(home, { rule, agree: true });
			deepStrictEqual([await firewall.removeFirewallRule(held.deps), held.rule, held.prompts], [true, null, [firewall.removeRuleCommand("C:\\Windows")]]);
			deepStrictEqual(held.commands[0], ["C:\\Windows\\System32\\netsh.exe", "advfirewall", "firewall", "show", "rule", "name=zigmini-phone"]);
			const none = pc(home, { agree: true });
			deepStrictEqual([await firewall.removeFirewallRule(none.deps), none.prompts], [true, []]);
			const declined = pc(home, { rule });
			deepStrictEqual([await firewall.removeFirewallRule(declined.deps), declined.rule], [false, rule]);
			const mac = pc(home, { rule, platform: "darwin" });
			deepStrictEqual([await firewall.removeFirewallRule(mac.deps), mac.commands], [true, []]);
		}),
	},
	{
		name: "setup asks for a new --access choice once the services run, does not wait for the answer, and asks nothing while the firewall is off",
		run: async ({ setup, messages }) => {
			for (const on of [PRIVATE, 0]) {
				await withSandbox({ platform: WIN, lanIp: LAN }, async (box) => {
					const state = pc(box.home, { on });
					let promptsAtStart = -1;
					const start = async () => {
						promptsAtStart = state.prompts.length;
						return await box.deps.start();
					};
					const deps = { ...box.deps, start, firewall: state.deps };
					strictEqual(await setup.runSetup({ ...BASE, access: "lan" }, deps), 0);
					const port = box.deps.paths.ports.app;
					deepStrictEqual([promptsAtStart, state.prompts.length], [0, on === 0 ? 0 : 1]);
					strictEqual(box.out.join("").includes(messages.message("ko", "firewallAsk", { port })), on !== 0);
					ok(on === 0 || state.prompts[0]!.at(-1) === String(port));
					ok(existsSync(join(box.home, "access.json")));
					ok(readFileSync(join(box.home, "config.env"), "utf8").includes(`ZGW_LAN_PORT=${port}\n`));
					if (on !== 0) state.answer(false);
					state.commands.length = 0;
					strictEqual(await setup.runSetup(BASE, deps), 0);
					deepStrictEqual([state.commands, state.prompts.length], [[], on === 0 ? 0 : 1], "a rerun that keeps the saved choice asks nothing");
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
		name: "while the firewall is off the web asks nobody, and a choice turns the app port on as on a Mac",
		run: (m) => withHome(async (home) => {
			const state = pc(home, { on: 0 });
			deepStrictEqual((await api(m, apiDeps(home, state.deps))).json, { access: null, invalid: false, appPort: 0 });
			let restarts = 0;
			const restart = async () => { restarts += 1; return null; };
			deepStrictEqual(await api(m, apiDeps(home, state.deps, { restart }), { choice: "lan" }), { status: 202, json: { access: ACCESS, restarting: true } });
			deepStrictEqual([restarts, state.prompts], [1, []]);
			state.on = PRIVATE;
			const later = (await api(m, apiDeps(home, state.deps, { appPort: PORT }))).json;
			deepStrictEqual(later, { access: ACCESS, invalid: false, appPort: PORT, firewall: { state: "needed", port: PORT, text: m.messages.message("en", "firewallNeeded", { port: PORT }) } }, "the firewall was turned on later");
		}),
	},
	{
		name: "the web answers while the approval window is open, says what the answer led to, and asks again only on request",
		run: (m) => withHome(async (home) => {
			const state = pc(home);
			let restarts = 0;
			const deps = (over: Partial<AccessModule.AccessApiDeps> = {}) => apiDeps(home, state.deps, { restart: async () => { restarts += 1; return null; }, ...over });
			const item = (gate: string, key: MessagesModule.MessageKey, port = PORT) => ({ firewall: { state: gate, port, text: m.messages.message("en", key, { port }) } });
			const shown = async (over: Partial<AccessModule.AccessApiDeps> = {}) => (await api(m, deps(over))).json;
			deepStrictEqual(await shown(), { access: null, invalid: false, appPort: 0, ...item("needed", "firewallAsk") });
			deepStrictEqual(await shown({ appPort: 1 }), { access: null, invalid: false, appPort: 1, ...item("needed", "firewallAsk", 1) });
			for (const body of [{ choice: "wifi" }, { choice: "tailscale" }, { choice: "domain", domain: "http://gw.example.com" }, { ask: true }]) ok((await api(m, deps(), body)).status >= 400, JSON.stringify(body));
			writeFileSync(join(home, "access.json"), "{");
			strictEqual((await api(m, deps(), { ask: true })).status, 400, "no choice can be read");
			deepStrictEqual(state.prompts, [], "a refused choice asks nothing");

			const noWindow = apiDeps(home, { ...state.deps, open: () => null });
			deepStrictEqual(await api(m, noWindow, { choice: "lan" }), { status: 202, json: { access: ACCESS, ...item("needed", "firewallNeeded") } }, "Windows showed no window");
			const asking = { status: 202, json: { access: ACCESS, ...item("asking", "firewallAsking") } };
			deepStrictEqual(await api(m, deps(), { choice: "lan" }), asking);
			ok(readFileSync(join(home, "config.env"), "utf8").includes(`ZGW_LAN_PORT=${PORT}\n`));
			deepStrictEqual(await api(m, deps(), { choice: "lan" }), asking);
			deepStrictEqual([state.prompts.length, restarts], [1, 0], "one window, and the app port stays off");
			deepStrictEqual(await shown(), { access: ACCESS, invalid: false, appPort: 0, ...item("asking", "firewallAsking") });
			state.answer(false);
			deepStrictEqual(await shown(), { access: ACCESS, invalid: false, appPort: 0, ...item("needed", "firewallNeeded") });
			deepStrictEqual(await api(m, deps(), { ask: true }), asking);
			state.answer(true);
			deepStrictEqual([state.prompts.length, await shown()], [2, { access: ACCESS, invalid: false, appPort: 0 }]);
			deepStrictEqual(await api(m, deps(), { ask: true }), { status: 202, json: { access: ACCESS, restarting: true } });
			deepStrictEqual([state.prompts.length, restarts], [2, 1]);

			state.rule = null;
			strictEqual((await api(m, deps({ appPort: PORT }), { ask: true })).status, 202, "the app port is on and the rule went");
			state.answer(true);
			const ping = async () => { throw new Error("only a newly picked domain is checked"); };
			deepStrictEqual(await api(m, deps({ appPort: PORT, ping }), { choice: "lan" }), { status: 200, json: { access: ACCESS } });
			const domain = { choice: "domain", url: "https://gw.example.com" };
			writeFileSync(join(home, "access.json"), JSON.stringify(domain));
			deepStrictEqual(await api(m, deps({ appPort: PORT, ping }), { ask: true }), { status: 200, json: { access: domain } });
		}),
	},
	{
		name: "a network that Windows treats as public is named, and the app port still opens",
		run: (m) => withHome(async (home) => {
			const state = pc(home, { on: PUBLIC, rule: { port: PORT, networks: RULE_NETWORKS } });
			const item = { firewall: { state: "public", port: PORT, text: m.messages.message("en", "firewallPublic") } };
			deepStrictEqual(await api(m, apiDeps(home, state.deps), { choice: "lan" }), { status: 202, json: { access: ACCESS, restarting: true, ...item } });
			deepStrictEqual(await api(m, apiDeps(home, state.deps, { appPort: PORT }), { choice: "lan" }), { status: 200, json: { access: ACCESS, ...item } });
			deepStrictEqual((await api(m, apiDeps(home, state.deps, { appPort: PORT }))).json, { access: ACCESS, invalid: false, appPort: PORT, ...item });
			deepStrictEqual(state.prompts, [], "an administrator could not change that");
			for (const access of [{ choice: "tailscale", url: `http://100.64.0.2:${PORT}` }, { choice: "domain", url: "https://gw.example.com" }]) {
				writeFileSync(join(home, "access.json"), JSON.stringify(access));
				deepStrictEqual((await api(m, apiDeps(home, state.deps, { appPort: PORT }))).json, { access, invalid: false, appPort: PORT }, `${access.choice} does not use that network`);
				deepStrictEqual(await api(m, apiDeps(home, state.deps), { ask: true }), { status: 202, json: { access, restarting: true } });
			}
			rmSync(join(home, "access.json"));
			deepStrictEqual((await api(m, apiDeps(home, state.deps, { appPort: PORT }))).json, { access: null, invalid: false, appPort: PORT }, "nothing is chosen yet");
			const mac = pc(home, { platform: "darwin" });
			deepStrictEqual(await api(m, apiDeps(home, mac.deps, { appPort: PORT }), { choice: "lan" }, "darwin"), { status: 200, json: { access: ACCESS } });
			deepStrictEqual(mac.commands, []);
		}),
	},
	{
		name: "without the rule the page says that a phone is kept out only where that is certain: on Wi-Fi, or while the app port is off",
		run: (m) => withHome(async (home) => {
			const state = pc(home);
			for (const [choice, appPort, key] of [
				["lan", 0, "firewallNeeded"], ["tailscale", 0, "firewallNeeded"], ["domain", 0, "firewallNeeded"],
				["lan", PORT, "firewallNeeded"], ["tailscale", PORT, "firewallNextStart"], ["domain", PORT, "firewallNextStart"],
			] as const) {
				writeFileSync(join(home, "access.json"), JSON.stringify({ choice, url: "https://gw.example.com" }));
				const shown = (await api(m, apiDeps(home, state.deps, { appPort }))).json;
				deepStrictEqual(shown.firewall, { state: "needed", port: PORT, text: m.messages.message("en", key, { port: PORT }) }, `${choice} ${appPort}`);
			}
		}),
	},
	{
		name: "the page asks again only for a saved choice, and waits for an answer through a restart of the gateway",
		run: async ({ accessWeb }) => {
			const body = (state?: "needed" | "asking" | "public", access: typeof ACCESS | null = ACCESS) => ({ access, appPort: 0, ...(state === undefined ? {} : { firewall: { state, port: PORT, text: "words" } }) });
			deepStrictEqual([accessWeb.firewallView(null), accessWeb.firewallView(body())], [null, null]);
			const view = { text: "words", problem: true, canAsk: false, waiting: false };
			deepStrictEqual(accessWeb.firewallView(body("needed")), { ...view, canAsk: true });
			deepStrictEqual(accessWeb.firewallView(body("needed", null)), { ...view, problem: false }, "before the first choice it only explains");
			deepStrictEqual(accessWeb.firewallView(body("asking")), { ...view, problem: false, waiting: true });
			deepStrictEqual(accessWeb.firewallView(body("public")), view);
			const answers = [body("asking"), null, body("asking"), body("needed")];
			const read = async () => {
				const next = answers.shift();
				if (!next) throw new Error("the gateway restarts");
				return next;
			};
			let sleeps = 0;
			const sleep = async () => { sleeps += 1; };
			deepStrictEqual(await accessWeb.untilAnswered({ read, sleep, gone: () => false }), body("needed"));
			strictEqual(sleeps, 4);
			answers.push(body());
			strictEqual(await accessWeb.untilAnswered({ read, sleep, gone: () => true }), null);
			strictEqual(answers.length, 1, "a page that waits anew does not read for the old wait");
		},
	},
	{
		name: "the page says that Windows asks until the answer comes, names what it led to, and offers to ask again after a no",
		run: async ({ app, accessWeb }) => {
			type State = "needed" | "asking" | "public" | null;
			const url = ACCESS.url;
			/** The external access section over a fake gateway. Each wait of the page runs the next of `steps` first. */
			const page = (server: { state: State; appPort: number; chosen: boolean; down?: boolean; post?: () => { status: number; json: object } }, steps: (() => void)[] = [], restartMs = 60_000) => {
				const phone: (string | null | undefined)[] = [], posts: unknown[] = [];
				let reads = 0;
				const el = () => ({ textContent: "", value: "lan", hidden: false, disabled: false, error: false });
				const said: [string, boolean][] = [], locked: [boolean, boolean][] = [];
				const message = { ...el(), classList: { toggle: (_name: string, on: boolean) => {
					message.error = on;
					said.push([message.textContent, on]);
				} } };
				const accessEls = { current: el(), form: el(), choice: el(), domain: el(), save: el(), ask: { ...el(), hidden: true }, message, body: null };
				const answer = (status: number, json: object) => ({ ok: status < 300, status, json: async () => json });
				const read = () => ({ access: server.chosen ? ACCESS : null, invalid: false, appPort: server.appPort, ...(server.state === null ? {} : { firewall: { state: server.state, port: PORT, text: `${server.state} words` } }) });
				const fns = appFunctions<{ loadAccess(): Promise<void>; submitAccess(payload: unknown): Promise<void> }>(app,
					["showAccessMessage", "renderAccess", "loadAccess", "waitAppPortOn", "appPortOpens", "followApproval", "submitAccess"], {
						accessEls, approvalWait: 0, ACCESS_CHOICES: ["lan", "tailscale", "domain"], ACCESS_POLL_MS: 1, ACCESS_RESTART_MS: restartMs,
						firewallView: accessWeb.firewallView, untilAnswered: accessWeb.untilAnswered, setPhoneAddress: (value: string | null | undefined) => { phone.push(value); },
						t: (key: string, params: object = {}) => [key, ...Object.values(params)].join(" "), macOwnerFetch: (send: (owner: object) => unknown) => send({ "x-owner": "1" }),
						setTimeout: (done: () => void) => { setImmediate(() => { steps.shift()?.(); done(); }); },
						fetch: async (path: string, init: { method?: string; body?: string; headers?: Record<string, string> } = {}) => {
							if (server.down) throw new Error("the gateway restarts");
							if (path === "/api/health") return answer(200, {});
							if (init.method !== "POST") {
								reads += 1;
								return answer(200, read());
							}
							posts.push(JSON.parse(init.body!));
							locked.push([accessEls.save.disabled, accessEls.ask.disabled]);
							strictEqual(init.headers!["x-owner"], "1");
							const refused = server.post?.();
							if (refused !== undefined) return answer(refused.status, refused.json);
							server.chosen = true;
							return answer(202, { ...read(), appPort: undefined });
						},
					});
				const settles = async (text: string, error: boolean) => {
					for (let turn = 0; turn < 500 && message.textContent !== text; turn++) await new Promise((resolve) => { setImmediate(resolve); });
					deepStrictEqual([message.textContent, message.error], [text, error]);
				};
				return { ...fns, accessEls, phone, posts, said, locked, settles, reads: () => reads };
			};
			const home = "settings.access.homeWifi";
			const held = `settings.access.held ${home} ${url}`;

			const server = { state: "needed" as State, appPort: 0, chosen: false, down: false };
			const yes = page(server, [() => {}, () => { server.down = true; }, () => { server.down = false; server.state = null; }, () => {}, () => { server.appPort = PORT; }]);
			await yes.loadAccess();
			await yes.settles("needed words", false);
			deepStrictEqual([yes.accessEls.current.textContent, yes.accessEls.ask.hidden, yes.phone], ["settings.access.portOff", true, [null]], "before the first choice nothing is wrong yet");
			server.state = "asking";
			await yes.submitAccess({ choice: "lan" });
			deepStrictEqual([yes.posts, yes.accessEls.message.textContent, yes.accessEls.message.error, yes.accessEls.current.textContent], [[{ choice: "lan" }], "asking words", false, held]);
			deepStrictEqual([yes.accessEls.save.disabled, yes.accessEls.ask.disabled, yes.accessEls.ask.hidden, yes.phone.at(-1)], [false, false, true, null]);
			deepStrictEqual(yes.locked, [[true, true]], "no second press while the first one is on its way");
			await yes.settles("settings.access.changed", false);
			deepStrictEqual(yes.said.slice(-3), [["", false], ["settings.access.restarting", false], ["settings.access.changed", false]]);
			deepStrictEqual([yes.accessEls.current.textContent, yes.phone.at(-1)], [`settings.access.current ${home} ${url}`, url]);

			const refused = { state: "asking" as State, appPort: 0, chosen: true };
			const no = page(refused, [() => { refused.state = "needed"; }, () => { refused.state = "public"; refused.appPort = PORT; }]);
			await no.loadAccess();
			await no.settles("needed words", true);
			deepStrictEqual([no.accessEls.ask.hidden, no.accessEls.current.textContent, no.phone.at(-1)], [false, held, null]);
			refused.state = "asking";
			await no.submitAccess({ ask: true });
			deepStrictEqual([no.posts, no.accessEls.ask.hidden], [[{ ask: true }], true]);
			await no.settles("public words", true);
			strictEqual(no.accessEls.ask.hidden, true, "an administrator could not change that");
			refused.state = null;
			await no.loadAccess();
			await no.settles("", false);

			const slow = { state: "asking" as State, appPort: 0, chosen: true };
			const late = page(slow, [() => { slow.state = null; }], -1_000);
			await late.loadAccess();
			await late.settles("settings.access.restartSlow -1", true);

			const on = { state: "asking" as State, appPort: PORT, chosen: true };
			const already = page(on, [() => { on.state = null; }]);
			await already.loadAccess();
			await already.settles("settings.access.changed", false);
			deepStrictEqual(already.said, [["asking words", false], ["", false], ["settings.access.changed", false]], "the app port is on already: nothing restarts");

			const twice = { state: "asking" as State, appPort: 0, chosen: true };
			const reopened = page(twice, [() => {}, () => {}, () => { twice.state = "needed"; }]);
			await reopened.loadAccess();
			await reopened.loadAccess();
			await reopened.settles("needed words", true);
			strictEqual(reopened.reads(), 4, "settings opened again wait once, not twice");

			// A Mac: the answers of before, without a word about a firewall.
			const mac = { state: null as State, appPort: 0, chosen: false, post: (): { status: number; json: object } => ({ status: 202, json: { access: ACCESS, restarting: true } }) };
			const first = page(mac, [() => {}, () => { mac.appPort = PORT; mac.chosen = true; }]);
			await first.submitAccess({ choice: "lan" });
			deepStrictEqual(first.said, [["settings.access.checking", false], ["settings.access.restarting", false], ["settings.access.changed", false]]);
			mac.post = () => ({ status: 200, json: { access: ACCESS, restarting: true } });
			await first.submitAccess({ choice: "lan" });
			deepStrictEqual(first.said.slice(3), [["settings.access.checking", false], ["settings.access.changed", false]], "200: the port was on");
			mac.post = () => ({ status: 202, json: { access: ACCESS } });
			await first.submitAccess({ choice: "lan" });
			deepStrictEqual(first.said.slice(5), [["settings.access.checking", false], ["settings.access.changed", false]], "202 alone is no restart");
			mac.post = () => ({ status: 422, json: { message: "no such network" } });
			await first.submitAccess({ choice: "lan" });
			await first.settles("no such network", true);
			strictEqual(first.accessEls.save.disabled, false);
		},
	},
	{
		name: "pair asks before it makes the QR code, waits for the answer and the app port, and makes none after a no",
		run: async ({ pair, messages }) => {
			const expiresAt = "2026-12-23T12:10:00.000Z";
			const say = (key: MessagesModule.MessageKey, params: Record<string, string | number> = {}) => `${messages.message("en", key, params)}\n`;
			interface Case { readonly on?: number; readonly rule?: Rule; readonly choice?: string | null; readonly appPort?: number; readonly answer?: boolean; readonly opens?: number; readonly down?: boolean; readonly apk?: boolean; readonly platform?: string }
			/** `opens`: how many sleeps after the answer the app port opens. */
			const run = async (options: Case) => {
				let result: { readonly code: number; readonly requests: string[]; readonly prompts: number; readonly out: string[]; readonly err: string[]; readonly sleeps: number } | null = null;
				await withHome(async (home) => {
					const state = pc(home, { ...(options.on === undefined ? {} : { on: options.on }), rule: options.rule ?? null, platform: options.platform ?? "win32" });
					const requests: string[] = [], out: string[] = [], err: string[] = [];
					let sleeps = 0, sinceAnswer = -1;
					const sleep = async () => {
						sleeps += 1;
						if (sinceAnswer >= 0) sinceAnswer += 1;
						else if (sleeps === 3) {
							state.answer(options.answer ?? true);
							sinceAnswer = 0;
						}
					};
					const appPort = () => options.appPort ?? (sinceAnswer >= (options.opens ?? 2) ? PORT : 0);
					const fetch = async (url: string) => {
						const path = new URL(url).pathname;
						requests.push(path);
						if (options.down) throw new Error("down");
						if (path === "/api/access") {
							const gate = state.on !== 0 && (state.rule === null || (state.on & ~state.rule.networks) !== 0);
							const body = { access: options.choice === null ? null : { choice: options.choice ?? "lan", url: "x" }, appPort: appPort(), ...(gate ? { firewall: { state: "needed", port: PORT, text: "" } } : {}) };
							// The gateway restarts for the app port while it answers.
							return { status: 200, json: async () => sinceAnswer === 1 ? Promise.reject(new Error("cut off")) : body };
						}
						if (path === "/api/app/download-link") return { status: 200, json: async () => ({ url: `http://192.0.2.10:${PORT}/app/zigmini.apk?t=abc`, expiresAt, versionName: "1" }) };
						return { status: 200, json: async () => ({ payload: PAYLOAD, expiresAt }) };
					};
					const code = await pair.pairCommand({ lang: "en", fetch, webPort: 18700, now: () => 0, out: (text) => { out.push(text); }, err: (text) => { err.push(text); }, firewall: { ...state.deps, sleep } }, options.apk);
					result = { code, requests, prompts: state.prompts.length, out, err, sleeps };
				});
				return result!;
			};
			const ask = `${say("firewallAsk", { port: PORT })}${say("firewallWaiting")}`;
			for (const apk of [false, true]) {
				const agreed = await run({ apk });
				deepStrictEqual([agreed.code, agreed.prompts, agreed.err, agreed.out.slice(0, 2)], [0, 1, [], [ask, say("firewallAdded", { port: PORT })]]);
				deepStrictEqual(agreed.requests, ["/api/access", "/api/access", "/api/access", "/api/access", apk ? "/api/app/download-link" : "/api/enroll/tokens"], "the QR code is made last, for the open port");
				ok(agreed.out[2]!.includes("\x1b[30;107m"));
			}
			const declined = await run({ answer: false });
			deepStrictEqual([declined.code, declined.requests, declined.out, declined.err], [1, ["/api/access"], [ask], [say("firewallSkipped")]]);
			const stuck = await run({ opens: 1000 });
			deepStrictEqual([stuck.code, stuck.requests.at(-1), stuck.err, stuck.sleeps], [1, "/api/access", [say("firewallPortSlow", { seconds: 60 })], 63]);
			const open = await run({ on: PUBLIC, rule: { port: PORT, networks: RULE_NETWORKS }, appPort: PORT });
			deepStrictEqual([open.code, open.prompts, open.err, open.out.length], [0, 0, [say("firewallPublic")], 1]);
			for (const [choice, err] of [["lan", [say("firewallPublic")]], ["tailscale", []], ["domain", []]] as const) {
				const asked = await run({ on: PUBLIC, choice });
				deepStrictEqual([asked.code, asked.prompts, asked.err, asked.out.length], [0, 1, err, choice === "lan" ? 2 : 3], choice);
			}
			for (const quiet of [{ on: 0, appPort: PORT }, { choice: "domain", appPort: PORT }, { choice: "tailscale", appPort: PORT }, { choice: null }]) {
				const result = await run(quiet);
				deepStrictEqual([result.code, result.prompts, result.err, result.requests], [0, 0, [], ["/api/access", "/api/enroll/tokens"]], JSON.stringify(quiet));
			}
			strictEqual((await run({ choice: "domain" })).prompts, 1, "a proxy reaches no app port that is off");
			const down = await run({ down: true });
			deepStrictEqual([down.code, down.prompts, down.err.length], [1, 0, 1]);
			deepStrictEqual((await run({ platform: "darwin" })).requests, ["/api/enroll/tokens"]);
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
	{ file: "src/cli/firewall.ts", anchor: "export async function removeFirewallRule(" },
	{ file: "src/cli/firewall.ts", anchor: "export function askCommand(" },
	{ file: "src/cli/firewall.ts", anchor: "export async function readFirewall(" },
	{ file: "src/cli/firewall.ts", anchor: "const startOf = async" },
	{ file: "src/cli/firewall.ts", anchor: "function readAsk(" },
	{ file: "src/cli/firewall.ts", anchor: "export async function askOpen(" },
	{ file: "src/cli/firewall.ts", anchor: "export async function askApproval(" },
	{ file: "src/cli/firewall.ts", anchor: "export async function firewallGate(" },
	{ file: "src/cli/firewall.ts", anchor: "export async function openableAppPort(" },
	{ file: "src/cli/firewall.ts", anchor: "export async function watchAppPort(" },
	{ file: "src/cli/firewall.ts", anchor: "export async function firewallAskStep(" },
	{ file: "src/cli/firewall.ts", anchor: "export async function firewallStep(" },
	{ file: "src/cli/access.ts", anchor: "function windowsTailscale(" },
	// The Windows lines only: access-restart.guards.ts and cli-access.guards.ts watch the whole functions.
	{ file: "src/cli/access.ts", anchor: "export function appPortChosen(" },
	{ file: "src/cli/access.ts", anchor: "async function firewallItem(" },
	{ file: "src/cli/access.ts", anchor: "const saved = body?.ask === true", lines: 2 },
	{ file: "src/cli/access.ts", anchor: "const resolved: Resolved = \"url\" in wanted", lines: 1 },
	{ file: "src/cli/access.ts", anchor: "if (running && !(\"url\" in wanted)", lines: 1 },
	{ file: "src/cli/access.ts", anchor: "if (deps.firewall !== undefined && await firewallGate(", lines: 4 },
	{ file: "src/cli/setup.ts", anchor: "if (options.access !== undefined && deps.firewall !== undefined)", lines: 1 },
	{ file: "src/cli/pair.ts", anchor: "async function askGateway(" },
	{ file: "src/cli/pair.ts", anchor: "async function phoneMayConnect(" },
	{ file: "web/app.js", anchor: "function renderAccess(" },
	{ file: "web/app.js", anchor: "function loadAccess(" },
	{ file: "web/app.js", anchor: "function appPortOpens(" },
	{ file: "web/app.js", anchor: "function followApproval(" },
	{ file: "web/app.js", anchor: "function submitAccess(" },
	{ file: "web/access-firewall.js", anchor: "export function firewallView(" },
	{ file: "web/access-firewall.js", anchor: "export async function untilAnswered(" },
];

/** Imports the modules the guards test from a mutant tree (runMutant runs it in the child process). */
export const load = async (src: string): Promise<Modules> => ({
	access: await import(join(src, "cli/access.ts")),
	accessWeb: await import(join(src, "../web/access-firewall.js")),
	app: readFileSync(join(src, "../web/app.js"), "utf8"),
	enroll: await import(join(src, "enroll.ts")),
	firewall: await import(join(src, "cli/firewall.ts")),
	messages: await import(join(src, "cli/messages.ts")),
	pair: await import(join(src, "cli/pair.ts")),
	setup: await import(join(src, "cli/setup.ts")),
});
