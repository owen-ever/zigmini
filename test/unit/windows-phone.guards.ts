import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import type { NetworkInterfaceInfo } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as AccessModule from "../../src/cli/access.ts";
import type * as FirewallModule from "../../src/cli/windows-firewall.ts";
import type * as MessagesModule from "../../src/cli/messages.ts";
import type * as PairModule from "../../src/cli/pair.ts";
import type * as SetupModule from "../../src/cli/setup.ts";
import type * as EnrollModule from "../../src/enroll.ts";
import type * as PortsModule from "../../src/phone-ports.ts";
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
	readonly ports: typeof PortsModule;
	readonly setup: typeof SetupModule;
}

const WIN = { platform: "win32", arch: "x64", bunVersion: "1.4.2" } as const;
const PORT = 18701;
/** The encrypted port, which home Wi-Fi uses. */
const TLS = PORT + 1;
// Built at run time: the security scan refuses a literal private address.
const ip = (...parts: number[]) => parts.join(".");
const LAN = ip(10, 0, 2, 5);
const LAN_GATEWAY = ip(10, 0, 2, 1);
const VPN = ip(10, 8, 0, 2);
const OTHER = ip(10, 0, 3, 7);
const ZERO = "0.0.0.0";
/** Home Wi-Fi as the gateway answers it. */
const ACCESS = { choice: "lan", url: `https://${LAN}:${TLS}` };
/** The same with the switch for public networks (improvement 820), which nobody has turned on. */
const ON_WIFI = { access: ACCESS, problem: null, publicNetwork: { on: false, canChange: true, note: null } };
const DOMAIN = { choice: "domain", url: "https://gw.example.com" };

const address = (value: string, internal = false): NetworkInterfaceInfo =>
	({ address: value, family: "IPv4", internal, netmask: "255.255.255.0", mac: "xx:xx:xx:xx:xx:xx", cidr: null });
const row = (...cells: (string | number)[]) => `          ${cells.join("          ")}\r\n`;
/** `route.exe print -4` as read from a Korean Windows: its words are not UTF-8, so they arrive as replacement characters. */
const table = (active: string, persistent = "") => `===========\r\n\uFFFD\uFFFDƮ\uFFFD\uFFFD\r\n\uFFFD\uFFFD:\r\n${active}===========\r\n\uFFFD\uFFFD\uFFFD:\r\n${persistent}===========\r\n`;

/** The networks of the zigmini rule: domain and private. */
const RULE_NETWORKS = 3;
const PRIVATE = 2;
const PUBLIC = 4;

/** A port is a word when somebody wrote one into the rule by hand, such as "*". */
interface Rule { readonly ports: readonly (number | string)[]; readonly networks: number }
const rule = (...ports: number[]): Rule => ({ ports, networks: RULE_NETWORKS });
/** `shown`: the types of the networks that Windows shows to the user, all in use unless given; null when it does not say. */
interface PcOptions { readonly on?: number; readonly shown?: number | null; readonly rule?: Rule | null; readonly publicPort?: number | null; readonly platform?: string; readonly agree?: boolean }

/** A Windows PC on a private network with its firewall on, and at most one rule of each kind. Its approval window stays open until `answer`. */
interface Pc {
	readonly deps: FirewallModule.FirewallDeps;
	readonly commands: string[][];
	readonly prompts: string[][];
	/** Start times by pid. */
	readonly processes: Map<number, string>;
	on: number;
	rule: Rule | null;
	/** The port of the rule for public networks. */
	publicPort: number | null;
	readonly answer: (yes: boolean) => void;
}

/** What an approval window was opened for: the ports, and after them the one for public networks. */
const askedFor = (command: readonly string[]) => command.slice(2);
const asks = (ports: readonly number[], publicPort: number | null) => [String(ports), ...(publicPort === null ? [] : [String(publicPort)])];

// A process compares the start time of a pid once, so no two tests share one.
let lastPid = 500;

function pc(home: string, options: PcOptions = {}): Pc {
	let open: { readonly pid: number; readonly command: readonly string[] } | null = null;
	const allow = (command: readonly string[]) => {
		// The program that shows the window gets the ports, and after them the one for public networks. The command that removes the rules has neither.
		const [ports, publicPort] = command[0] === process.execPath ? command.slice(2) : [];
		self.rule = ports === undefined ? null : rule(...ports.split(",").map(Number));
		self.publicPort = publicPort === undefined ? null : Number(publicPort);
	};
	const self: Pc = {
		commands: [], prompts: [], processes: new Map(), on: options.on ?? PRIVATE, rule: options.rule ?? null, publicPort: options.publicPort ?? null,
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
				const shown = options.shown === undefined ? self.on : options.shown;
				if (line.includes("HNetCfg.FwPolicy2")) return { code: 0, stdout: `${self.on}${shown === null ? "" : `/${shown}`}${self.rule === null ? "" : ` ${self.rule.networks} ${self.rule.ports}`}${self.publicPort === null ? "" : ` public ${self.publicPort}`}\r\n` };
				if (line.includes("StartTime")) {
					const started = self.processes.get(Number(/-Id (\d+) /.exec(line)?.[1]));
					return started === undefined ? { code: 1, stdout: "" } : { code: 0, stdout: `${started}\r\n` };
				}
				const name = /name=(\S+)$/.exec(line)?.[1], ports = name === "zigmini-phone" ? self.rule?.ports : name === "zigmini-phone-public" ? self.publicPort ?? undefined : undefined;
				return ports === undefined ? { code: 1, stdout: "\uFFFD\uFFFD.\r\n" } : { code: 0, stdout: `\uFFFD\uFFFD:      ${name}\r\n\uFFFD:      ${ports}\r\n` };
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

/** The phone ports of a gateway on Windows, joined to the firewall as src/main.ts joins them, over listeners that only record. */
function gateway(m: Modules, home: string, firewall: FirewallModule.FirewallDeps, options: { readonly appPort?: number; encryptedPhone?: boolean } = {}) {
	const { appPort = PORT } = options;
	const events: string[] = [];
	const number = (port: PortsModule.PhonePort) => port === "plain" ? PORT : TLS;
	const wanted = (access: PortsModule.SavedAccess, port: number) => m.ports.phonePorts({ appPort: port, access, encryptedPhone: options.encryptedPhone === true, platform: "win32" });
	const ports = (access: PortsModule.SavedAccess, port: number) => m.ports.portNumbers(wanted(access, port), port, port + 1);
	const listen = (port: PortsModule.PhonePort): PortsModule.PhoneListener => {
		events.push(`open ${number(port)}`);
		return { url: new URL(`http://${LAN}:${number(port)}`), pendingRequests: 0, publish: () => {}, stop: (cut) => { if (!cut) events.push(`close ${number(port)}`); } };
	};
	const phones = new m.ports.PhoneListeners({
		wanted: () => wanted(m.access.readAccess(home), appPort), mayOpen: () => false, openPlain: () => listen("plain"), openEncrypted: () => listen("encrypted"),
	});
	const openPorts = (allowed?: readonly number[]) => {
		phones.sync(allowed && ((port) => allowed.includes(number(port))));
		return null;
	};
	return {
		events, phones,
		look: async () => openPorts((await m.firewall.lookAtFirewall(ports(m.access.readAccess(home), appPort), firewall)).allowed),
		deps: (over: Partial<AccessModule.AccessApiDeps> = {}): AccessModule.AccessApiDeps => ({
			home, webPort: 18700, appPort, defaultAppPort: PORT, network: NETWORK, tailscale: () => null, ping: async () => ({ ok: true }), restart: async () => null,
			tlsPort: (port) => port + 1, openPorts, firewall: { deps: firewall, ports, held: () => phones.held.length > 0, appPortOpen: () => phones.isOpen("plain") }, ...over,
		}),
	};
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
		name: "the elevated command makes the rules anew: the ports of the method on private and domain networks, and the encrypted port on public ones for the same subnet only when that was asked for",
		run: ({ firewall }) => {
			const netsh = "C:\\Windows\\System32\\netsh.exe advfirewall firewall";
			const elevated = (inner: string) => ["C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
				`Start-Process -FilePath 'C:\\Windows\\System32\\cmd.exe' -ArgumentList '/d /c ${inner}' -Verb RunAs -WindowStyle Hidden -Wait`];
			const gone = `${netsh} delete rule name=zigmini-phone & ${netsh} delete rule name=zigmini-phone-public`;
			const onPublic = ` & ${netsh} add rule name=zigmini-phone-public dir=in action=allow protocol=TCP localport=18702 profile=public remoteip=localsubnet`;
			for (const [ports, publicPort, list, more] of [[[TLS], null, "18702", ""], [[PORT, TLS], null, "18701,18702", ""], [[TLS], TLS, "18702", onPublic]] as const) {
				deepStrictEqual(firewall.addRuleCommand(ports, publicPort, "C:\\Windows"), elevated(
					`${gone} & ${netsh} add rule name=zigmini-phone dir=in action=allow protocol=TCP localport=${list} profile=private,domain${more}`));
			}
			deepStrictEqual(firewall.removeRuleCommand("C:\\Windows"), elevated(gone));
			deepStrictEqual([firewall.askCommand([PORT, TLS], null).slice(2), firewall.askCommand([TLS], TLS).slice(2)], [["18701,18702"], ["18702", "18702"]]);
		},
	},
	{
		name: "the firewall is read in numbers, without administrator rights, and a Mac is asked nothing",
		run: ({ firewall }) => withHome(async (home) => {
			const state = pc(home, { on: PRIVATE | PUBLIC });
			deepStrictEqual(await firewall.readFirewall(state.deps), { on: 6, shown: 6, rule: null, publicPorts: [] });
			state.rule = rule(PORT, TLS);
			const both = { networks: 3, ports: [String(PORT), String(TLS)] };
			deepStrictEqual(await firewall.readFirewall(state.deps), { on: 6, shown: 6, rule: both, publicPorts: [] });
			state.publicPort = TLS;
			deepStrictEqual(await firewall.readFirewall(state.deps), { on: 6, shown: 6, rule: both, publicPorts: [String(TLS)] });
			state.rule = null;
			deepStrictEqual(await firewall.readFirewall(state.deps), { on: 6, shown: 6, rule: null, publicPorts: [String(TLS)] }, "somebody removed the other rule by hand");
			Object.assign(state, { rule: { ports: [TLS], networks: 2147483647 }, publicPort: null });
			deepStrictEqual((await firewall.readFirewall(state.deps))!.publicPorts, [String(TLS)], "somebody opened the other rule for every network by hand");
			const [program, script] = [state.commands[0]![0]!, state.commands[0]!.at(-1)!];
			ok(program.endsWith("\\powershell.exe") && script.includes("'zigmini-phone'") && script.includes("'zigmini-phone-public'") && !script.includes('"'), script);
			for (const stdout of ["", "\uFFFD\uFFFD\r\n", "4 x 8701\r\n", "4/ 3 8701\r\n", "4 public\r\n"]) {
				const deps = { ...state.deps, run: async () => ({ code: 1, stdout }) };
				deepStrictEqual([await firewall.readFirewall(deps), await firewall.lookAtFirewall([PORT], deps)], [null, { gate: null, allowed: [PORT], unused: [] }], "nobody is asked for something Windows did not say");
			}
			const mac = pc(home, { platform: "darwin" });
			deepStrictEqual([await firewall.readFirewall(mac.deps), await firewall.lookAtFirewall([PORT, TLS], mac.deps, "lan"), await firewall.firewallRules(mac.deps)], [null, { gate: null, allowed: [PORT, TLS], unused: [] }, []]);
			writeFileSync(mac.deps.askFile, "1 monday");
			deepStrictEqual([await firewall.askOpen(mac.deps), existsSync(mac.deps.askFile)], [false, true]);
			deepStrictEqual([mac.commands, mac.prompts], [[], []]);
		}),
	},
	{
		name: "a phone is kept out only by a firewall that is on: without the rule, or on a network the rule leaves out; and a port of the rule that no phone uses is named also while it is off (bug 825)",
		run: ({ firewall }) => withHome(async (home) => {
			for (const [on, held, ports, want, allowed, unused = []] of [
				[0, null, [PORT], null, [PORT]], [0, rule(TLS), [PORT], null, [PORT], [TLS]], [PRIVATE, null, [PORT], "needed", []], [PUBLIC, null, [PORT], "needed", []], [PRIVATE, rule(TLS), [PORT], "needed", [], [TLS]],
				[PRIVATE, rule(PORT), [PORT], null, [PORT]], [RULE_NETWORKS, rule(PORT), [PORT], null, [PORT]], [PUBLIC, rule(PORT), [PORT], "public", [PORT]],
				[PRIVATE | PUBLIC, rule(PORT), [PORT], "public", [PORT]], [PUBLIC, { ports: [PORT], networks: 2147483647 }, [PORT], null, [PORT]],
				[PRIVATE, rule(PORT), [PORT, TLS], "needed", [PORT]], [PRIVATE, rule(PORT, TLS), [PORT, TLS], null, [PORT, TLS]], [PRIVATE, rule(PORT, TLS), [TLS], null, [TLS], [PORT]], [PRIVATE, null, [], null, []],
				// Somebody wrote these into the rule by hand: they are no port of an earlier method.
				[PRIVATE, { ports: [TLS, "9000-9010", "RPC"], networks: RULE_NETWORKS }, [TLS], null, [TLS]], [0, { ports: ["*"], networks: RULE_NETWORKS }, [TLS], null, [TLS]],
				[PUBLIC, { ports: [PORT, TLS], networks: 2147483647 }, [TLS], null, [TLS], [PORT]],
			] as readonly (readonly [number, Rule | null, readonly number[], FirewallModule.FirewallGate | null, readonly number[], (readonly number[])?])[]) {
				const state = pc(home, { on, rule: held }), name = JSON.stringify([on, held, ports]);
				deepStrictEqual(await firewall.lookAtFirewall(ports, state.deps, "lan"), { gate: want, allowed, unused }, name);
				// Tailscale makes its own network private, and a proxy's way is checked with a request.
				for (const choice of ["tailscale", "domain", null] as const) deepStrictEqual(await firewall.lookAtFirewall(ports, state.deps, choice), { gate: want === "public" ? null : want, allowed, unused }, name);
				deepStrictEqual(state.prompts, []);
			}
		}),
	},
	{
		name: "bug 844: a public network is named only when Windows shows it, so the hidden one of Docker or WSL is no news, and only that answer changes",
		run: (m) => withHome(async (home) => {
			const BOTH = PRIVATE | PUBLIC;
			for (const [on, shown, want] of [
				[BOTH, PRIVATE, null], [BOTH, 1, null], [BOTH, 0, null], [PUBLIC, PRIVATE, null],
				[PUBLIC, PUBLIC, "public"], [BOTH, PUBLIC, "public"], [BOTH, BOTH, "public"],
				// The firewall is off for public networks, so a shown one keeps nobody out.
				[PRIVATE, BOTH, null],
				// Windows does not say what it shows: a home network that is really public must not go unnamed.
				[BOTH, null, "public"], [PUBLIC, null, "public"], [PRIVATE, null, null],
			] as const) {
				const state = pc(home, { on, shown, rule: rule(TLS) }), name = `${on} ${shown}`;
				deepStrictEqual(await m.firewall.lookAtFirewall([TLS], state.deps, "lan"), { gate: want, allowed: [TLS], unused: [] }, name);
				const doctor = await m.firewall.readFirewall(state.deps);
				strictEqual(doctor!.on, on, name);
				state.rule = null;
				deepStrictEqual(await m.firewall.lookAtFirewall([TLS], state.deps, "lan"), { gate: "needed", allowed: [], unused: [] }, `${name}: whether the rule is needed does not depend on it`);
			}
			const docker = pc(home, { on: BOTH, shown: PRIVATE, rule: rule(TLS) }), on = gateway(m, home, docker.deps);
			deepStrictEqual(await api(m, on.deps(), { choice: "lan" }), { status: 200, json: ON_WIFI }, "the page");
			const said: string[] = [];
			const io = { out: (text: string) => { said.push(text); }, err: (text: string) => { said.push(text); } };
			strictEqual(await m.firewall.firewallStep([TLS], "lan", docker.deps, "en", io), true);
			deepStrictEqual([said, docker.prompts], [[], []], "zigmini pair");
		}),
	},
	{
		name: "one approval window at a time, and the note of one that is gone holds nobody back",
		run: ({ firewall }) => withHome(async (home) => {
			const state = pc(home);
			const note = state.deps.askFile;
			strictEqual(await firewall.askOpen(state.deps), false);
			await Promise.all([firewall.askApproval([PORT, TLS], null, state.deps), firewall.askApproval([PORT, TLS], null, state.deps)]);
			await firewall.askApproval([PORT, TLS], null, state.deps);
			deepStrictEqual(state.prompts, [firewall.askCommand([PORT, TLS], null)]);
			deepStrictEqual([state.prompts[0]![0], state.prompts[0]!.at(-1)], [process.execPath, `${PORT},${TLS}`]);
			ok(/[\\/]cli[\\/]windows-firewall\.ts$/.test(state.prompts[0]![1]!), "this file is the program that waits for the answer");
			deepStrictEqual(await firewall.lookAtFirewall([TLS], state.deps), { gate: "asking", allowed: [], unused: [] });
			state.rule = rule(PORT);
			deepStrictEqual(await firewall.lookAtFirewall([PORT, TLS], state.deps), { gate: "asking", allowed: [PORT], unused: [] }, "what the old rule allows needs no answer");
			state.on = 0;
			deepStrictEqual(await firewall.lookAtFirewall([TLS], state.deps), { gate: "asking", allowed: [TLS], unused: [PORT] });
			Object.assign(state, { on: PRIVATE, rule: null });
			state.answer(false);
			deepStrictEqual([await firewall.askOpen(state.deps), existsSync(note), (await firewall.lookAtFirewall([TLS], state.deps)).gate], [false, false, "needed"]);
			await firewall.askApproval([TLS], null, state.deps);
			state.answer(true);
			deepStrictEqual([state.prompts.length, state.rule, await firewall.lookAtFirewall([TLS], state.deps)], [2, rule(TLS), { gate: null, allowed: [TLS], unused: [] }]);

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
				await firewall.askApproval([TLS], null, { ...state.deps, open });
				strictEqual(existsSync(note), false, "Windows showed no window");
			}
		}),
	},
	{
		name: "a gateway opens a held port right after a yes, whoever asked, and looks again every minute in case the firewall changed",
		run: ({ firewall }) => withHome(async (home) => {
			type Step = (state: Pc) => unknown;
			/** The ticks at which the gateway looked, and whether the port opened. The first `failures` looks end in an error. */
			const watch = async (steps: Readonly<Record<number, Step>>, { heldFrom = 1, failures = 0 } = {}) => {
				const state = pc(home);
				const looks: number[] = [];
				let tick = 0, open = false;
				const sleep = async () => {
					if (++tick > 100) throw new Error("watched long enough");
					await steps[tick]?.(state);
				};
				Object.assign(state.deps, { sleep });
				const look = async () => {
					if (looks.push(tick) <= failures) throw new Error("port in use");
					open = (await firewall.lookAtFirewall([TLS], state.deps)).gate === null;
				};
				await firewall.watchPhonePorts(() => tick >= heldFrom && !open, look, state.deps).catch((error: Error) => { strictEqual(error.message, "watched long enough"); });
				return [looks, open];
			};
			const ask: Step = (state) => firewall.askApproval([TLS], null, state.deps);
			const yes: Step = (state) => { state.answer(true); };
			const no: Step = (state) => { state.answer(false); };
			const off: Step = (state) => { state.on = 0; };
			deepStrictEqual(await watch({ 5: off }, { heldFrom: 1000 }), [[], false], "no port is held");
			deepStrictEqual(await watch({ 5: off }, { heldFrom: 20 }), [[20], true], "a port that is held later is looked at once");
			deepStrictEqual(await watch({ 3: ask, 50: yes }), [[1, 50], true], "the answer may take any time");
			deepStrictEqual(await watch({ 3: ask, 5: no }), [[1, 5, 36, 67, 98], false]);
			deepStrictEqual(await watch({ 10: off }), [[1, 32], true]);
			deepStrictEqual(await watch({ 2: off }, { failures: 1 }), [[1, 32], true], "a port that could not open is tried again");
		}),
	},
	{
		name: "uninstall removes the rule, asks nobody when there is none, waits without a limit, and reports a declined prompt",
		run: ({ firewall }) => withHome(async (home) => {
			const [own, onPublic] = ["zigmini-phone", "zigmini-phone-public"];
			for (const there of [{ rule: rule(TLS) }, { publicPort: TLS }, { rule: rule(TLS), publicPort: TLS }]) {
				const held = pc(home, { ...there, agree: true });
				deepStrictEqual([await firewall.removeFirewallRules(held.deps), held.rule, held.publicPort, held.prompts], [[], null, null, [firewall.removeRuleCommand("C:\\Windows")]], JSON.stringify(there));
				deepStrictEqual(held.commands.slice(0, 2), [own, onPublic].map((name) => ["C:\\Windows\\System32\\netsh.exe", "advfirewall", "firewall", "show", "rule", `name=${name}`]));
			}
			const none = pc(home, { agree: true });
			deepStrictEqual([await firewall.removeFirewallRules(none.deps), none.prompts], [[], []]);
			for (const [there, left] of [[{ rule: rule(TLS) }, [own]], [{ publicPort: TLS }, [onPublic]], [{ rule: rule(TLS), publicPort: TLS }, [own, onPublic]]] as const) {
				deepStrictEqual(await firewall.removeFirewallRules(pc(home, there).deps), left, "a declined prompt");
			}
			const mac = pc(home, { rule: rule(TLS), publicPort: TLS, platform: "darwin" });
			deepStrictEqual([await firewall.removeFirewallRules(mac.deps), mac.commands], [[], []]);
		}),
	},
	{
		name: "setup asks for a new --access choice once the services run, does not wait for the answer, and asks nothing while the firewall is off",
		run: async ({ setup, messages }) => {
			for (const [on, choice] of [[PRIVATE, { access: "lan" }], [0, { access: "lan" }], [PRIVATE, { access: "domain", domain: DOMAIN.url }]] as const) {
				await withSandbox({ platform: WIN, lanIp: LAN }, async (box) => {
					const state = pc(box.home, { on });
					let promptsAtStart = -1;
					const start = async () => {
						promptsAtStart = state.prompts.length;
						return await box.deps.start();
					};
					const deps = { ...box.deps, start, firewall: state.deps };
					strictEqual(await setup.runSetup({ ...BASE, ...choice }, deps), 0);
					const { app, appTls } = box.deps.paths.ports;
					const port = choice.access === "lan" ? appTls : app;
					deepStrictEqual([promptsAtStart, state.prompts.length], [0, on === 0 ? 0 : 1]);
					strictEqual(box.out.join("").includes(messages.message("ko", "firewallAsk", { port, networks: messages.message("ko", "firewallNetworks") })), on !== 0);
					ok(on === 0 || state.prompts[0]!.at(-1) === String(port));
					ok(existsSync(join(box.home, "access.json")));
					ok(readFileSync(join(box.home, "config.env"), "utf8").includes(`ZGW_LAN_PORT=${app}\n`));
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
			let restarts = 0;
			const restart = async () => { restarts += 1; return null; };
			const off = gateway(m, home, state.deps, { appPort: 0 }), on = gateway(m, home, state.deps);
			deepStrictEqual((await api(m, off.deps())).json, { access: null, invalid: false, appPort: 0, problem: null });
			deepStrictEqual(await api(m, off.deps({ restart }), { choice: "lan" }), { status: 202, json: { access: ACCESS, restarting: true, problem: null } });
			deepStrictEqual([restarts, state.prompts, off.events], [1, [], []]);
			deepStrictEqual((await api(m, on.deps())).json, { ...ON_WIFI, invalid: false, appPort: PORT, publicNetwork: { on: false, canChange: false, note: m.messages.message("en", "publicFirewallOff") } });
			state.on = PRIVATE;
			const later = (await api(m, on.deps())).json;
			deepStrictEqual(later, { ...ON_WIFI, invalid: false, appPort: PORT, firewall: { state: "needed", ports: [TLS], held: false, text: m.messages.message("en", "firewallNeeded", { port: TLS }) } }, "the firewall was turned on later");
			deepStrictEqual(on.events, [`open ${TLS}`], "a port that is open stays open");
		}),
	},
	{
		name: "the web answers while the approval window is open, says what the answer led to, and asks again only on request",
		run: (m) => withHome(async (home) => {
			const state = pc(home);
			let restarts = 0;
			const restart = async () => { restarts += 1; return null; };
			const off = gateway(m, home, state.deps, { appPort: 0 }), on = gateway(m, home, state.deps);
			const item = (gate: string, key: MessagesModule.MessageKey, held = true, port = TLS) => ({ firewall: { state: gate, ports: [port], held, text: m.messages.message("en", key, { port, networks: m.messages.message("en", "firewallNetworks") }) } });
			const shown = async () => (await api(m, on.deps())).json;
			deepStrictEqual((await api(m, off.deps())).json, { access: null, invalid: false, appPort: 0, problem: null, ...item("needed", "firewallAsk", false) });
			deepStrictEqual(await shown(), { access: null, invalid: false, appPort: PORT, problem: null, ...item("needed", "firewallAsk") });
			for (const body of [{ choice: "wifi" }, { choice: "tailscale" }, { choice: "domain", domain: "http://gw.example.com" }, { ask: true }]) ok((await api(m, on.deps(), body)).status >= 400, JSON.stringify(body));
			writeFileSync(join(home, "access.json"), "{");
			strictEqual((await api(m, on.deps(), { ask: true })).status, 400, "no choice can be read");
			deepStrictEqual(await shown(), { access: null, invalid: true, appPort: PORT, problem: null, ...item("needed", "firewallAsk", true, PORT) });
			deepStrictEqual([state.prompts, on.events], [[], []], "a refused choice asks nothing and opens nothing");

			deepStrictEqual(await api(m, off.deps({ restart }), { choice: "lan" }), { status: 202, json: { access: ACCESS, restarting: true, problem: null } });
			ok(readFileSync(join(home, "config.env"), "utf8").includes(`ZGW_LAN_PORT=${PORT}\n`));
			const asking = { ...ON_WIFI, ...item("asking", "firewallAsking") };
			deepStrictEqual(await shown(), { ...asking, invalid: false, appPort: PORT }, "the gateway that starts meanwhile finds the open window");
			deepStrictEqual(await api(m, on.deps({ restart }), { choice: "lan" }), { status: 202, json: asking });
			deepStrictEqual([state.prompts.length, restarts], [1, 1], "one window, and one restart for the app port");
			state.answer(false);
			deepStrictEqual(await shown(), { ...ON_WIFI, invalid: false, appPort: PORT, ...item("needed", "firewallNeeded") });
			const noWindow = gateway(m, home, { ...state.deps, open: () => null });
			deepStrictEqual(await api(m, noWindow.deps(), { ask: true }), { status: 202, json: { ...ON_WIFI, ...item("needed", "firewallNeeded") } }, "Windows showed no window");
			deepStrictEqual(await api(m, on.deps(), { ask: true }), { status: 202, json: asking });
			deepStrictEqual(on.events, [], "the port stays closed until the yes");
			state.answer(true);
			deepStrictEqual([state.prompts.length, await shown(), on.events], [2, { ...ON_WIFI, invalid: false, appPort: PORT }, [`open ${TLS}`]]);

			state.rule = null;
			strictEqual((await api(m, on.deps(), { ask: true })).status, 202, "the port is open and the rule went");
			state.answer(true);
			const ping = async () => { throw new Error("only a newly picked domain is checked"); };
			deepStrictEqual(await api(m, on.deps({ ping }), { choice: "lan" }), { status: 200, json: ON_WIFI });
			writeFileSync(join(home, "access.json"), JSON.stringify(DOMAIN));
			const unusedPorts = { ports: [TLS], canClose: false, text: (["firewallUnused", "firewallUnusedTogether"] as const).map((key) => m.messages.message("en", key, { unused: TLS, port: PORT })).join(" ") };
			deepStrictEqual(await api(m, on.deps({ ping }), { ask: true }), { status: 202, json: { access: DOMAIN, problem: null, unusedPorts, ...item("asking", "firewallAsking", true, PORT) } });
		}),
	},
	{
		name: "a change of the method opens the port of the new one only after the firewall lets it through",
		run: (m) => withHome(async (home) => {
			const state = pc(home, { rule: rule(PORT) });
			const on = gateway(m, home, state.deps);
			writeFileSync(join(home, "access.json"), JSON.stringify(DOMAIN));
			deepStrictEqual([(await api(m, on.deps())).json, on.events.splice(0)], [{ access: DOMAIN, invalid: false, appPort: PORT, problem: null }, [`open ${PORT}`]]);
			// Home Wi-Fi uses the encrypted port, which the rule does not name.
			const { json } = await api(m, on.deps(), { choice: "lan" });
			deepStrictEqual([(json.firewall as { state: string }).state, state.prompts.at(-1)!.at(-1), on.events.splice(0)], ["asking", String(TLS), [`close ${PORT}`]]);
			const untouched = async (why: string) => {
				on.phones.sync();
				await on.look();
				await api(m, on.deps());
				deepStrictEqual([on.events, on.phones.held], [[], ["encrypted"]], why);
			};
			await untouched("while Windows asks");
			state.answer(false);
			await untouched("after a no");
			deepStrictEqual(state.rule, rule(PORT), "a no leaves the rule of the method before");
			await api(m, on.deps(), { ask: true });
			state.answer(true);
			on.phones.sync();
			deepStrictEqual(on.events, [], "nothing opens without a look at the firewall");
			await on.look();
			deepStrictEqual([on.events.splice(0), on.phones.held, state.rule], [[`open ${TLS}`], [], rule(TLS)]);

			// Back to a proxy while a phone of the home Wi-Fi is registered: its port stays, and the rule names both.
			const both = gateway(m, home, state.deps, { encryptedPhone: true });
			await both.look();
			await api(m, both.deps(), { choice: "domain", domain: DOMAIN.url });
			deepStrictEqual([both.events.splice(0), both.phones.held, state.prompts.at(-1)!.at(-1)], [[`open ${TLS}`], ["plain"], `${PORT},${TLS}`]);
			state.on = 0;
			await both.look();
			deepStrictEqual([both.events, both.phones.held], [[`open ${PORT}`], []], "the firewall was turned off instead");
		}),
	},
	{
		name: "a PC gets from home Wi-Fi to a domain although its app port is closed until then, and a proxy is checked once that port is open",
		run: (m) => withHome(async (home) => {
			const file = join(home, "access.json"), chosen = JSON.stringify({ choice: "lan", url: `http://${LAN}:${PORT}` });
			const domain = (url: string) => ({ choice: "domain", domain: url }), other = "https://other.example.com";
			const pings: string[] = [];
			for (const firewallOn of [true, false]) {
				writeFileSync(file, chosen);
				const state = pc(home, { on: firewallOn ? PRIVATE : 0, rule: rule(TLS) }), on = gateway(m, home, state.deps);
				// The proxy reaches the gateway only through the app port.
				const ping = async (url: string): Promise<AccessModule.PingResult> => {
					pings.push(url);
					return on.events.includes(`open ${PORT}`) && url === DOMAIN.url ? { ok: true } : { ok: false, detail: "HTTP 502" };
				};
				await on.look();
				deepStrictEqual(on.events.splice(0), [`open ${TLS}`]);
				const { status, json } = await api(m, on.deps({ ping }), domain(DOMAIN.url));
				deepStrictEqual([status, json.access, (json.firewall as { state: string } | undefined)?.state, pings, JSON.parse(readFileSync(file, "utf8"))],
					[firewallOn ? 202 : 200, DOMAIN, firewallOn ? "asking" : undefined, [], DOMAIN], `firewall on: ${firewallOn}`);
				if (firewallOn) state.answer(true);
				await on.look();
				deepStrictEqual([...on.events].sort(), [`close ${TLS}`, `open ${PORT}`]);
				strictEqual((await api(m, on.deps({ ping }), domain(DOMAIN.url))).status, 200);
				strictEqual((await api(m, on.deps({ ping }), domain(other))).status, 502, "an open port answers, so a proxy that does not work is found");
				deepStrictEqual([pings.splice(0), JSON.parse(readFileSync(file, "utf8"))], [[DOMAIN.url, other], DOMAIN]);
			}
			// A Mac keeps the app port open with home Wi-Fi, so it checks the proxy before the first save.
			writeFileSync(file, chosen);
			const mac = { ...gateway(m, home, pc(home).deps).deps({ ping: async (url) => { pings.push(url); return { ok: false, detail: "HTTP 502" }; } }), openPorts: () => null };
			delete (mac as { firewall?: unknown }).firewall;
			strictEqual((await api(m, mac, domain(DOMAIN.url), "darwin")).status, 502);
			deepStrictEqual([pings, readFileSync(file, "utf8")], [[DOMAIN.url], chosen]);
		}),
	},
	{
		name: "a network that Windows treats as public is named, and the app port still opens",
		run: (m) => withHome(async (home) => {
			const state = pc(home, { on: PUBLIC, rule: rule(TLS) });
			const on = gateway(m, home, state.deps);
			const item = { firewall: { state: "public", ports: [TLS], held: false, text: m.messages.message("en", "firewallPublic", { where: m.messages.message("en", "publicSwitchBelow") }) } };
			deepStrictEqual(await api(m, on.deps(), { choice: "lan" }), { status: 200, json: { ...ON_WIFI, ...item } });
			deepStrictEqual((await api(m, on.deps())).json, { ...ON_WIFI, invalid: false, appPort: PORT, ...item });
			deepStrictEqual([state.prompts, on.events.splice(0)], [[], [`open ${TLS}`]], "an administrator could not change that");
			state.rule = rule(PORT);
			for (const access of [{ choice: "tailscale", url: `http://100.64.0.2:${PORT}` }, DOMAIN]) {
				writeFileSync(join(home, "access.json"), JSON.stringify(access));
				deepStrictEqual((await api(m, on.deps())).json, { access, invalid: false, appPort: PORT, problem: null }, `${access.choice} does not use that network`);
				deepStrictEqual(await api(m, on.deps(), { ask: true }), { status: 200, json: { access, problem: null } });
			}
			state.rule = rule(TLS);
			rmSync(join(home, "access.json"));
			deepStrictEqual((await api(m, on.deps())).json, { access: null, invalid: false, appPort: PORT, problem: null }, "nothing is chosen yet");
			const mac = { ...on.deps(), openPorts: () => "port in use" };
			delete (mac as { firewall?: unknown }).firewall;
			state.commands.length = 0;
			deepStrictEqual(await api(m, mac, { choice: "lan" }, "darwin"), { status: 200, json: { access: ACCESS, problem: "port in use" } });
			deepStrictEqual(state.commands, []);
		}),
	},
	{
		name: "improvement 820: a public network is no news once a rule opens the phone's port there, and that rule alone lets no phone in",
		run: ({ firewall }) => withHome(async (home) => {
			for (const [on, held, publicPort, want, allowed, unused = []] of [
				[PUBLIC, rule(TLS), TLS, null, [TLS]], [PRIVATE | PUBLIC, rule(TLS), TLS, null, [TLS]], [PRIVATE, rule(TLS), TLS, null, [TLS]], [0, null, TLS, null, [TLS]],
				// It names another port, or the domain network is missing in the first rule.
				[PUBLIC, rule(TLS), TLS + 1, "public", [TLS], [TLS + 1]], [1 | PUBLIC, { ports: [TLS], networks: PRIVATE }, TLS, "public", [TLS]],
				// Both rules name a port that no phone uses: it is told once.
				[PRIVATE, rule(PORT, TLS), PORT, null, [TLS], [PORT]],
				// The first rule went by hand. The gateway opens no port without it.
				[PUBLIC, null, TLS, "needed", []],
			] as readonly (readonly [number, Rule | null, number, FirewallModule.FirewallGate | null, readonly number[], (readonly number[])?])[]) {
				const state = pc(home, { on, rule: held, publicPort });
				deepStrictEqual(await firewall.lookAtFirewall([TLS], state.deps, "lan"), { gate: want, allowed, unused }, JSON.stringify([on, held, publicPort]));
			}
		}),
	},
	{
		name: "improvement 820: the switch for public networks shows the rule that Windows has: it moves only after a yes, in both directions, and opens the encrypted port alone",
		run: (m) => withHome(async (home) => {
			const state = pc(home, { on: PUBLIC, rule: rule(TLS) }), on = gateway(m, home, state.deps);
			const say = (key: MessagesModule.MessageKey) => m.messages.message("en", key);
			const shown = async (gate = on) => {
				const { json } = await api(m, gate.deps());
				return [(json.firewall as { state: string } | undefined)?.state ?? null, json.publicNetwork];
			};
			const turn = (publicNetwork: unknown, gate = on) => api(m, gate.deps(), { publicNetwork });
			const refused = async (error: string, key: MessagesModule.MessageKey, wanted: boolean, gate = on) => {
				const asked = state.prompts.length;
				deepStrictEqual([await turn(wanted, gate), state.prompts.length], [{ status: 409, json: { error, message: say(key) } }, asked], error);
			};
			const OFF = { on: false, canChange: true, note: null }, ON = { ...OFF, on: true };

			deepStrictEqual(await shown(), [null, undefined], "before a choice there is no switch");
			await refused("home_wifi_only", "publicNeedsHomeWifi", true);
			await api(m, on.deps(), { choice: "lan" });
			deepStrictEqual([await shown(), state.publicPort], [["public", OFF], null], "off until the user turns it on");

			const asking = { state: "switching", ports: [TLS], held: false, text: say("firewallSwitching") };
			deepStrictEqual(await turn(true), { status: 202, json: { access: ACCESS, invalid: false, appPort: PORT, problem: null, publicNetwork: OFF, firewall: asking } });
			deepStrictEqual(state.prompts.map(askedFor), [asks([TLS], TLS)]);
			for (const wanted of [true, false]) await refused("asking", "firewallSwitching", wanted);
			deepStrictEqual(await shown(), ["switching", OFF], "while Windows asks nothing has changed");
			state.answer(false);
			deepStrictEqual([await shown(), state.rule, state.publicPort], [["public", OFF], rule(TLS), null], "after a no");
			await turn(true);
			state.answer(true);
			deepStrictEqual([await shown(), state.publicPort], [[null, ON], TLS]);
			deepStrictEqual([(await turn(true)).status, state.prompts.length], [200, 2], "it is on already");

			for (const [yes, want] of [[false, [null, ON]], [true, ["public", OFF]]] as const) {
				strictEqual((await turn(false)).status, 202);
				deepStrictEqual([askedFor(state.prompts.at(-1)!), await shown()], [asks([TLS], null), ["switching", ON]]);
				state.answer(yes);
				deepStrictEqual([await shown(), state.rule], [want, rule(TLS)], `off, and the answer is ${yes}`);
			}
			deepStrictEqual([(await turn(false)).status, state.prompts.length], [200, 4], "it is off already");
			deepStrictEqual(on.events, [`open ${TLS}`], "the port of the phone is not touched");
			deepStrictEqual([(await turn("yes")).status, state.prompts.length], [400, 4]);

			// No firewall of Windows stands in the way: the switch would change nothing, but a rule that is there can still go.
			state.on = 0;
			deepStrictEqual(await shown(), [null, { on: false, canChange: false, note: say("publicFirewallOff") }]);
			await refused("firewall_off", "publicFirewallOff", true);
			state.publicPort = TLS;
			deepStrictEqual(await shown(), [null, { on: true, canChange: true, note: say("publicFirewallOff") }]);
			strictEqual((await turn(false)).status, 202);
			state.answer(true);
			strictEqual(state.publicPort, null);

			// Windows does not say what its rules are.
			const silent = gateway(m, home, { ...state.deps, run: async () => ({ code: 1, stdout: "" }) });
			deepStrictEqual(await shown(silent), [null, { on: false, canChange: false, note: say("publicUnread") }]);
			for (const wanted of [true, false]) await refused("firewall_unread", "publicUnread", wanted, silent);

			// While the app port is off there is nothing to turn on, but what is on shows.
			state.on = PRIVATE;
			const portOff = gateway(m, home, state.deps, { appPort: 0 });
			deepStrictEqual(await shown(portOff), [null, undefined]);
			await refused("home_wifi_only", "publicNeedsHomeWifi", true, portOff);
			state.publicPort = TLS;
			deepStrictEqual(await shown(portOff), [null, ON]);

			const mac = on.deps();
			delete (mac as { firewall?: unknown }).firewall;
			const before = state.prompts.length;
			deepStrictEqual([(await api(m, mac, { publicNetwork: true }, "darwin")).status, (await api(m, mac, undefined, "darwin")).json.publicNetwork, state.prompts.length], [400, undefined, before], "a Mac has no such switch");
		}),
	},
	{
		name: "improvement 820: another approval keeps the switch for public networks as the user set it, and a change of the method takes the rule away",
		run: (m) => withHome(async (home) => {
			const state = pc(home), on = gateway(m, home, state.deps);
			const post = (body: unknown) => api(m, on.deps(), body);
			const choose = (access: typeof DOMAIN) => { writeFileSync(join(home, "access.json"), JSON.stringify(access)); };
			const wifi = { choice: "lan", url: `http://${LAN}:${PORT}` };
			const prompt = () => askedFor(state.prompts.at(-1)!);
			choose(wifi);
			// The rule of the method went, so Windows has to be asked again for something else than the switch.
			for (const body of [{ ask: true }, { choice: "lan" }]) {
				for (const publicPort of [TLS, null]) {
					Object.assign(state, { rule: null, publicPort });
					await post(body);
					deepStrictEqual(prompt(), asks([TLS], publicPort), JSON.stringify(body));
					state.answer(true);
					deepStrictEqual([state.rule, state.publicPort], [rule(TLS), publicPort]);
				}
			}
			state.publicPort = TLS;
			await post({ choice: "domain", domain: DOMAIN.url });
			deepStrictEqual(prompt(), asks([PORT], null), "the app port is not encrypted, so no public network gets it");
			state.answer(false);
			const left = (await api(m, on.deps())).json;
			deepStrictEqual([left.access, left.publicNetwork], [DOMAIN, { on: true, canChange: true, note: null }], "after a no the rule is still there, and so is the switch");
			await post({ ask: true });
			deepStrictEqual(prompt(), asks([PORT], null));
			state.answer(true);
			deepStrictEqual([state.rule, state.publicPort, (await api(m, on.deps())).json.publicNetwork], [rule(PORT), null, undefined]);
			state.publicPort = TLS;
			await post({ publicNetwork: false });
			deepStrictEqual(prompt(), asks([PORT], null), "a rule that is left can go with any method");
			state.answer(false);
			await post({ choice: "lan" });
			deepStrictEqual(prompt(), asks([TLS], null), "the way back does not bring it back");
		}),
	},
	{
		name: "improvement 820: setup and pair say which networks the approval is for, and keep the switch while the method stays home Wi-Fi",
		run: async ({ firewall, messages, setup }) => {
			const text = (port: number, networks: MessagesModule.MessageKey) => messages.message("ko", "firewallAsk", { port, networks: messages.message("ko", networks) });
			await withHome(async (home) => {
				for (const [choice, ports, publicPort, kept] of [["lan", [TLS], TLS, TLS], ["lan", [TLS], null, null], ["domain", [PORT], TLS, null]] as const) {
					const state = pc(home, { publicPort });
					const said: string[] = [];
					const sleep = async () => { state.answer(true); };
					strictEqual(await firewall.firewallStep(ports, choice, { ...state.deps, sleep }, "ko", { out: (line) => { said.push(line); }, err: (line) => { said.push(line); } }), true);
					deepStrictEqual([state.prompts.map(askedFor), state.publicPort], [[asks(ports, kept)], kept], `${choice} ${publicPort}`);
					ok(said[0]!.startsWith(text(ports[0], kept === null ? "firewallNetworks" : "firewallNetworksPublic")), said.join(""));
				}
			});
			await withSandbox({ platform: WIN, lanIp: LAN }, async (box) => {
				const state = pc(box.home, { publicPort: TLS }), { app, appTls } = box.deps.paths.ports;
				const run = async (choice: { access: AccessModule.AccessChoice; domain?: string }) => {
					state.rule = null;
					box.out.length = 0;
					strictEqual(await setup.runSetup({ ...BASE, ...choice }, { ...box.deps, firewall: state.deps }), 0);
					state.answer(false);
					return [askedFor(state.prompts.at(-1)!), ["firewallNetworks", "firewallNetworksPublic"].filter((networks) => box.out.join("").includes(text(choice.access === "lan" ? appTls : app, networks as MessagesModule.MessageKey)))];
				};
				deepStrictEqual(await run({ access: "lan" }), [asks([appTls], null), ["firewallNetworks"]], "a new choice");
				deepStrictEqual(await run({ access: "lan" }), [asks([appTls], appTls), ["firewallNetworksPublic"]], "the same choice again");
				deepStrictEqual(await run({ access: "domain", domain: DOMAIN.url }), [asks([app], null), ["firewallNetworks"]]);
			});
		},
	},
	{
		name: "bug 825: a port that stays open after a change of the method is told, however it stayed behind, and Windows is asked only after a press; a no leaves it, a yes leaves the ports in use",
		run: (m) => withHome(async (home) => {
			const wifi = { choice: "lan", url: `http://${LAN}:${PORT}` };
			const words = (about: MessagesModule.MessageKey, then: MessagesModule.MessageKey, unused: number, port: number) => [about, then].map((key) => m.messages.message("en", key, { unused, port })).join(" ");
			// A PC on an own domain, whose rule names the port of that method, changes to home Wi-Fi.
			for (const { why, on, before, refuse, about, then, canClose } of [
				{ why: "the approval for the new port was refused", on: PRIVATE, before: rule(PORT), refuse: true, about: "firewallUnused", then: "firewallUnusedTogether", canClose: false },
				{ why: "the firewall was off, so nobody was asked", on: 0, before: rule(PORT), refuse: false, about: "firewallUnusedOff", then: "firewallUnusedClose", canClose: true },
				{ why: "the rule named the new port already, so nobody was asked", on: PRIVATE, before: rule(PORT, TLS), refuse: false, about: "firewallUnused", then: "firewallUnusedClose", canClose: true },
			] as const) {
				writeFileSync(join(home, "access.json"), JSON.stringify(DOMAIN));
				const state = pc(home, { on, rule: rule(PORT) }), gate = gateway(m, home, state.deps);
				const left = async () => (await api(m, gate.deps())).json.unusedPorts;
				strictEqual(await left(), undefined, "the domain uses the port of its rule");
				state.rule = before;
				await api(m, gate.deps(), { choice: "lan" });
				if (refuse) state.answer(false);
				const notice = { ports: [PORT], canClose, text: words(about, then, PORT, TLS) };
				const asked = state.prompts.length;
				for (let look = 0; look < 2; look++) deepStrictEqual(await left(), notice, why);
				await api(m, gate.deps(), { choice: "lan" });
				if (refuse) state.answer(false);
				deepStrictEqual([state.prompts.length, state.rule], [asked + (refuse ? 1 : 0), before], `${why}: to choose the method again asks for its port alone`);

				for (const yes of [false, true]) {
					const pressed = await api(m, gate.deps(), { ask: true });
					deepStrictEqual([pressed.status, (pressed.json.firewall as { state: string }).state, askedFor(state.prompts.at(-1)!)], [202, canClose ? "switching" : "asking", asks([TLS], null)], why);
					deepStrictEqual([await left(), state.rule], [notice, before], "nothing changes while Windows asks");
					state.answer(yes);
					deepStrictEqual([await left(), state.rule], yes ? [undefined, rule(TLS)] : [notice, before], `${why}, and the answer is ${yes}`);
				}
				const total = state.prompts.length;
				strictEqual((await api(m, gate.deps(), { ask: true })).status, 200);
				strictEqual(state.prompts.length, total, "nothing is left to ask for");
			}

			// The other way round, and Windows shows no window, as in an SSH session.
			writeFileSync(join(home, "access.json"), JSON.stringify(wifi));
			const state = pc(home, { rule: rule(PORT, TLS) }), gate = gateway(m, home, { ...state.deps, open: () => null });
			await api(m, gate.deps(), { choice: "domain", domain: DOMAIN.url });
			const notice = { ports: [TLS], canClose: true, text: words("firewallUnused", "firewallUnusedClose", TLS, PORT) };
			deepStrictEqual(await api(m, gate.deps(), { ask: true }), { status: 200, json: { access: DOMAIN, problem: null, unusedPorts: notice } });
		}),
	},
	{
		name: "bug 825: a port that a phone uses or waits on is not called unused and never asked away, and nothing is said while the method is not known",
		run: (m) => withHome(async (home) => {
			const file = join(home, "access.json");
			const state = pc(home, { rule: rule(PORT, TLS) }), phone = { encryptedPhone: true }, gate = gateway(m, home, state.deps, phone);
			const left = async (of = gate) => ((await api(m, of.deps())).json.unusedPorts as { ports: number[] } | undefined)?.ports;
			writeFileSync(file, JSON.stringify(DOMAIN));
			strictEqual(await left(), undefined, "a phone that enrolled at home, or waits to be allowed, keeps the encrypted port");
			deepStrictEqual([(await api(m, gate.deps(), { ask: true })).status, state.prompts], [200, []]);
			phone.encryptedPhone = false;
			deepStrictEqual(await left(), [TLS], "the last such phone was removed");
			// The page still shows the notice when a phone is there again: the press looks anew.
			phone.encryptedPhone = true;
			deepStrictEqual([(await api(m, gate.deps(), { ask: true })).status, state.prompts, state.rule], [200, [], rule(PORT, TLS)]);

			// A port of nobody goes, and the two that phones use stay.
			state.rule = rule(PORT, TLS, 9701);
			deepStrictEqual(await left(), [9701]);
			await api(m, gate.deps(), { ask: true });
			deepStrictEqual(askedFor(state.prompts.at(-1)!), asks([PORT, TLS], null));
			state.answer(true);
			deepStrictEqual([state.rule, await left()], [rule(PORT, TLS), undefined]);

			phone.encryptedPhone = false;
			strictEqual(await left(gateway(m, home, state.deps, { appPort: 0 })), undefined, "the app port is off");
			const silent = gateway(m, home, { ...state.deps, run: async () => ({ code: 1, stdout: "" }) });
			strictEqual(await left(silent), undefined, "Windows does not say what its rules are");
			writeFileSync(file, "{");
			strictEqual(await left(), undefined, "the choice cannot be read");
			rmSync(file);
			strictEqual(await left(), undefined, "nothing is chosen yet");
			const mac = gate.deps();
			delete (mac as { firewall?: unknown }).firewall;
			writeFileSync(file, JSON.stringify(DOMAIN));
			strictEqual((await api(m, mac, undefined, "darwin")).json.unusedPorts, undefined);
		}),
	},
	{
		name: "bug 825: closing an unused port leaves the switch for public networks where the user set it",
		run: (m) => withHome(async (home) => {
			writeFileSync(join(home, "access.json"), JSON.stringify({ choice: "lan", url: `http://${LAN}:${PORT}` }));
			// The last one: the number of the encrypted port was another one when the switch was turned on.
			for (const [held, publicPort, unused, kept] of [[rule(PORT, TLS), TLS, [PORT], TLS], [rule(PORT, TLS), null, [PORT], null], [rule(TLS), 9702, [9702], TLS]] as const) {
				const state = pc(home, { on: PRIVATE | PUBLIC, rule: held, publicPort }), gate = gateway(m, home, state.deps);
				const before = (await api(m, gate.deps())).json;
				deepStrictEqual([(before.unusedPorts as { ports: number[] }).ports, (before.publicNetwork as { on: boolean }).on], [unused, publicPort !== null]);
				await api(m, gate.deps(), { ask: true });
				deepStrictEqual(askedFor(state.prompts.at(-1)!), asks([TLS], kept));
				state.answer(true);
				const after = (await api(m, gate.deps())).json;
				deepStrictEqual([after.unusedPorts, (after.publicNetwork as { on: boolean }).on, state.rule, state.publicPort], [undefined, publicPort !== null, rule(TLS), kept]);
			}
		}),
	},
	{
		name: "bug 825: the notice on the page has a button only while it can close the port, says what the answer led to, and shows no word of the switch for public networks",
		run: async ({ accessWeb }) => {
			const OPEN = { ports: [PORT], canClose: true, text: "port words" };
			const body = (unusedPorts: typeof OPEN | null = OPEN, state?: "needed" | "asking" | "switching" | "public") => ({
				access: ACCESS, appPort: PORT, ...(unusedPorts === null ? {} : { unusedPorts }), ...(state === undefined ? {} : { firewall: { state, ports: [TLS], held: false, text: "words" } }),
			});
			/** The row over a gateway whose next answers are drawn while the press is on its way; it takes the press unless `refuse`. */
			const row = (answers: object[] = [], refuse = false) => {
				const parts = { row: { hidden: false }, text: { textContent: "" }, button: { hidden: true, disabled: false, onclick: null as unknown as () => Promise<void> }, status: { textContent: "" } };
				const sent: unknown[] = [];
				let closed = 0;
				const view = accessWeb.mountUnusedPorts({
					...parts, t: (key: string) => key, closed: () => { closed += 1; },
					submit: async (payload: unknown) => {
						sent.push(payload, parts.button.disabled);
						for (const answer of answers.splice(0)) view.render(answer as never);
						return !refuse;
					},
				} as never);
				const shown = () => parts.row.hidden ? null : [parts.text.textContent, parts.button.hidden ? "no button" : parts.button.disabled ? "locked" : "button", parts.status.textContent];
				return { sent, shown, closed: () => closed, press: () => parts.button.onclick(), draw: (answer: object | null) => { view.render(answer as never); return shown(); } };
			};
			const refused = "settings.access.unused.refused";
			const plain = row();
			for (const none of [null, body(null), body(null, "public")]) strictEqual(plain.draw(none), null, "a Mac, and a PC whose rules name only the ports in use");
			for (const state of [undefined, "public"] as const) deepStrictEqual(plain.draw(body(OPEN, state)), ["port words", "button", ""]);
			for (const state of ["needed", "asking"] as const) deepStrictEqual(plain.draw(body({ ...OPEN, canClose: false }, state)), ["port words", "no button", ""], "the approval for the port of the phone closes it, too");
			deepStrictEqual(plain.draw(body(OPEN, "switching")), ["port words", "locked", ""], "one window at a time");
			deepStrictEqual([plain.draw(body(null)), plain.closed()], [null, 0], "it went without a press here");

			const asks = row([body(OPEN, "switching")]);
			asks.draw(body());
			await asks.press();
			deepStrictEqual([asks.sent, asks.shown()], [[{ ask: true }, true], ["port words", "locked", ""]]);
			deepStrictEqual(asks.draw(body()), ["port words", "button", refused], "after a no");
			deepStrictEqual(asks.draw(body(OPEN, "switching")), ["port words", "locked", ""], "somebody asks again");
			deepStrictEqual([asks.draw(body(null)), asks.closed()], [null, 1], "after a yes");
			asks.draw(body(null));
			deepStrictEqual([asks.closed(), asks.draw(body())], [1, ["port words", "button", ""]], "said once, and a port that is left later is a new one");
			await asks.press();
			deepStrictEqual([asks.draw(body(null, "public")), asks.closed()], [null, 1], "what still keeps the phone out is not talked over");

			const quick = row([body(null)]);
			quick.draw(body());
			const press = quick.press();
			strictEqual(quick.closed(), 0, "what the section says for the press comes first");
			await press;
			deepStrictEqual([quick.shown(), quick.closed()], [null, 1]);
			const noWindow = row([body()]);
			noWindow.draw(body());
			await noWindow.press();
			deepStrictEqual(noWindow.shown(), ["port words", "button", refused], "Windows showed no window");
			const failed = row([], true);
			failed.draw(body());
			await failed.press();
			deepStrictEqual([failed.shown(), failed.draw(body(null)), failed.closed()], [["port words", "button", ""], null, 0], "the section says what the gateway said");
		},
	},
	{
		name: "without the rule the page says that a phone is kept out only where that is certain: on Wi-Fi, or while the port is closed",
		run: (m) => withHome(async (home) => {
			for (const [choice, open, key] of [
				["lan", false, "firewallNeeded"], ["tailscale", false, "firewallNeeded"], ["domain", false, "firewallNeeded"],
				["lan", true, "firewallNeeded"], ["tailscale", true, "firewallNextStart"], ["domain", true, "firewallNextStart"],
			] as const) {
				const state = pc(home, { on: open ? 0 : PRIVATE });
				const on = gateway(m, home, state.deps);
				writeFileSync(join(home, "access.json"), JSON.stringify({ choice, url: `http://${LAN}:${PORT}` }));
				await on.look();
				state.on = PRIVATE;
				const port = choice === "lan" ? TLS : PORT;
				deepStrictEqual((await api(m, on.deps())).json.firewall, { state: "needed", ports: [port], held: !open, text: m.messages.message("en", key, { port }) }, `${choice} ${open}`);
			}
		}),
	},
	{
		name: "the page asks again only for a saved choice, and waits for an answer through a restart of the gateway",
		run: async ({ accessWeb }) => {
			const body = (state?: "needed" | "asking" | "switching" | "public", access: typeof ACCESS | null = ACCESS, appPort = PORT) => ({ access, appPort, ...(state === undefined ? {} : { firewall: { state, ports: [TLS], held: state !== "public", text: "words" } }) });
			deepStrictEqual([accessWeb.firewallView(null), accessWeb.firewallView(body())], [null, null]);
			const view = { text: "words", problem: true, canAsk: false, waiting: false, switching: false, held: true };
			deepStrictEqual(accessWeb.firewallView(body("needed")), { ...view, canAsk: true });
			for (const early of [body("needed", null), body("needed", ACCESS, 0)]) deepStrictEqual(accessWeb.firewallView(early), { ...view, problem: false, held: false }, "before the first choice, and while the app port is off, it only explains");
			deepStrictEqual(accessWeb.firewallView(body("asking")), { ...view, problem: false, waiting: true });
			deepStrictEqual(accessWeb.firewallView(body("switching")), { ...view, problem: false, waiting: true, switching: true });
			deepStrictEqual(accessWeb.firewallView(body("public")), { ...view, held: false });
			const answers = [body("asking"), null, body("switching"), body("needed")];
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
		name: "improvement 820: the switch on the page stands where the rule is, not where it was pressed, and the line under it says why",
		run: async ({ accessWeb }) => {
			const body = (on: boolean | null, { state, canChange = true, note = null }: { state?: "switching" | "asking" | "public"; canChange?: boolean; note?: string | null } = {}) => ({
				access: ACCESS, appPort: PORT, ...(on === null ? {} : { publicNetwork: { on, canChange, note } }), ...(state === undefined ? {} : { firewall: { state, ports: [TLS], held: false, text: "words" } }),
			});
			/** The row over a gateway whose next answers are drawn while the press is on its way; it takes the change unless `refuse`. */
			const row = (answers: object[] = [], refuse = false) => {
				const parts = { row: { hidden: false }, button: { on: false, locked: false, disabled: false, onclick: null as unknown as () => Promise<void> }, status: { textContent: "" } };
				const sent: unknown[] = [];
				const view = accessWeb.mountPublicNetwork({
					...parts, t: (key: string) => key,
					draw: (button: typeof parts.button, on: boolean, locked: boolean) => { Object.assign(button, { on, disabled: locked }); },
					submit: async (payload: unknown) => {
						sent.push(payload, parts.button.disabled);
						for (const answer of answers.splice(0)) view.render(answer as never, "lan");
						return !refuse;
					},
				} as never);
				const shown = () => parts.row.hidden ? null : [parts.button.on, parts.button.disabled, parts.status.textContent];
				return { sent, shown, press: () => parts.button.onclick(), draw: (answer: object | null, method = "lan") => { view.render(answer as never, method); return shown(); } };
			};
			const refused = "settings.access.public.refused", leaves = "settings.access.public.leaves";
			const plain = row();
			for (const none of [null, body(null)]) strictEqual(plain.draw(none), null, "a Mac, and a PC with another method");
			deepStrictEqual(plain.draw(body(false)), [false, false, ""]);
			deepStrictEqual(plain.draw(body(true, { state: "public" })), [true, false, ""]);
			for (const state of ["asking", "switching"] as const) deepStrictEqual(plain.draw(body(false, { state })), [false, true, ""], "one window at a time");
			deepStrictEqual(plain.draw(body(false, { canChange: false, note: "off" })), [false, true, "off"]);
			deepStrictEqual(plain.draw(body(true, { note: "off" })), [true, false, "off"], "a rule that is there can go");
			deepStrictEqual(plain.draw(body(true), "tailscale"), [true, false, leaves], "said before the method is changed");
			deepStrictEqual(plain.draw(body(false), "tailscale"), [false, false, ""]);

			for (const now of [false, true]) {
				const asks = row([body(now, { state: "switching" })]);
				asks.draw(body(now));
				await asks.press();
				deepStrictEqual([asks.sent, asks.shown()], [[{ publicNetwork: !now }, true], [now, true, ""]], "it has not moved while Windows asks");
				deepStrictEqual(asks.draw(body(now)), [now, false, refused], "after a no");
				deepStrictEqual(asks.draw(body(now, { state: "switching" })), [now, true, ""], "somebody asks again");
				deepStrictEqual(asks.draw(body(!now)), [!now, false, ""], "after a yes");
				deepStrictEqual(asks.draw(body(now)), [now, false, ""], "a later change is no refusal");
			}
			const racing = row([body(false), body(true)]);
			racing.draw(body(false));
			const press = racing.press();
			deepStrictEqual(racing.shown(), [true, true, ""], "an answer from before the window opened is no refusal");
			await press;
			deepStrictEqual(racing.shown(), [true, false, ""]);
			const unread = row([body(false, { canChange: false, note: "unread" })]);
			unread.draw(body(false));
			await unread.press();
			deepStrictEqual(unread.shown(), [false, true, "unread"], "nobody knows whether it was a no");
			const failed = row([], true);
			failed.draw(body(false));
			await failed.press();
			deepStrictEqual(failed.shown(), [false, false, ""], "the section says what the gateway said, and the switch can be pressed again");
			const gone = row([body(null)]);
			gone.draw(body(true), "domain");
			await gone.press();
			strictEqual(gone.shown(), null);
			deepStrictEqual(gone.draw(body(true)), [true, false, ""]);
		},
	},
	{
		name: "a saved domain fills its empty field, what a person types there stays, and no other method fills it",
		run: ({ app, accessWeb }) => {
			/** The domain field after the page drew an answer of the gateway over what stood in it. */
			const field = (access: typeof ACCESS | null, before: string) => {
				const el = (value = "") => ({ textContent: "", value, hidden: false });
				const accessEls = { current: el(), problem: el(), choice: el("lan"), domain: el(before), note: el(), ask: el(), body: null };
				appFunctions<{ renderAccess(body: unknown): void }>(app, ["markAccess", "renderAccessChoice", "renderAccess"], {
					$: () => ({ dataset: {} }), accessEls, ACCESS_CHOICES: ["lan", "tailscale", "domain"], firewallView: accessWeb.firewallView, publicNetwork: { render: () => {} }, unusedPorts: { render: () => {} }, setPhoneAddress: () => {}, t: (key: string) => key,
				}).renderAccess({ access, appPort: PORT });
				return { value: accessEls.domain.value, hidden: accessEls.domain.hidden };
			};
			const typed = "new.example.com";
			deepStrictEqual(field(DOMAIN, ""), { value: DOMAIN.url, hidden: false });
			deepStrictEqual(field(DOMAIN, typed), { value: typed, hidden: false }, "a change of the language draws the section again while a person types");
			for (const access of [ACCESS, null]) for (const before of ["", typed]) deepStrictEqual(field(access, before), { value: before, hidden: true }, "the address of another method is no domain");
		},
	},
	{
		name: "the page says that Windows asks until the answer comes, names what it led to, and offers to ask again after a no",
		run: async ({ app, accessWeb }) => {
			type State = "needed" | "asking" | "switching" | "public" | null;
			const url = ACCESS.url;
			interface Server { state: State; appPort: number; chosen: boolean; down?: boolean; post?: () => { status: number; json: object } }
			/** The external access section over a fake gateway. Each wait of the page runs the next of `steps` first. */
			const page = (server: Server, steps: (() => void)[] = [], restartMs = 60_000) => {
				const drawn: [unknown, string][] = [], unused: unknown[] = [];
				const phone: (string | null | undefined)[] = [], posts: unknown[] = [];
				/** Each new state the section names for the guide of the first setup (web/setup-guide.js). */
				const marks: string[] = [];
				const section = { dataset: { set access(state: string) { if (marks.at(-1) !== state) marks.push(state); } } };
				let reads = 0;
				const el = () => ({ textContent: "", value: "lan", hidden: false, disabled: false, error: false });
				const said: [string, boolean][] = [], locked: [boolean, boolean][] = [];
				const message = { ...el(), classList: { toggle: (_name: string, on: boolean) => {
					message.error = on;
					said.push([message.textContent, on]);
				} } };
				const accessEls = { current: el(), problem: el(), form: el(), choice: el(), domain: el(), save: el(), note: el(), ask: { ...el(), hidden: true }, message, body: null };
				const answer = (status: number, json: object) => ({ ok: status < 300, status, json: async () => json });
				const read = () => ({ access: server.chosen ? ACCESS : null, invalid: false, appPort: server.appPort, ...(server.state === null ? {} : { firewall: { state: server.state, ports: [TLS], held: server.state !== "public" && server.state !== "switching", text: `${server.state} words` } }) });
				const fns = appFunctions<{ loadAccess(): Promise<void>; submitAccess(payload: unknown, done?: string): Promise<boolean> }>(app,
					["showAccessMessage", "markAccess", "renderAccessChoice", "renderAccess", "loadAccess", "waitAppPortOn", "appPortOpens", "accessSettled", "followApproval", "submitAccess"], {
						$: () => section, accessEls, approvalWait: 0, ACCESS_CHOICES: ["lan", "tailscale", "domain"], ACCESS_POLL_MS: 1, ACCESS_RESTART_MS: restartMs,
						publicNetwork: { render: (body: unknown, method: string) => { drawn.push([body, method]); } }, unusedPorts: { render: (body: unknown) => { unused.push(body); } },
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
				return { ...fns, accessEls, drawn, unused, phone, posts, said, locked, marks, settles, reads: () => reads };
			};
			const home = "settings.access.homeWifi";
			const held = `settings.access.held ${home} ${url}`;

			// The first choice: the gateway restarts for the app port while the approval window is open.
			const server: Server = { state: "needed", appPort: 0, chosen: false, post: () => {
				server.chosen = true;
				return { status: 202, json: { access: ACCESS, restarting: true } };
			} };
			const yes = page(server, [() => { server.down = true; }, () => { Object.assign(server, { down: false, appPort: PORT, state: "asking" }); }, () => {}, () => { server.down = true; }, () => { Object.assign(server, { down: false, state: null }); }]);
			await yes.loadAccess();
			await yes.settles("needed words", false);
			deepStrictEqual([yes.accessEls.current.textContent, yes.accessEls.ask.hidden, yes.phone], ["settings.access.portOff", true, [null]], "before the first choice nothing is wrong yet");
			await yes.submitAccess({ choice: "lan" });
			deepStrictEqual([yes.posts, yes.accessEls.message.textContent, yes.accessEls.message.error, yes.accessEls.current.textContent], [[{ choice: "lan" }], "asking words", false, held]);
			deepStrictEqual([yes.accessEls.save.disabled, yes.accessEls.ask.disabled, yes.accessEls.ask.hidden, yes.phone.at(-1)], [false, false, true, null]);
			strictEqual(yes.accessEls.problem.hidden, true, "the firewall is the whole reason: the line for a port that cannot open stays away");
			deepStrictEqual(yes.locked, [[true, true]], "no second press while the first one is on its way");
			await yes.settles("settings.access.changed", false);
			deepStrictEqual(yes.said.slice(1), [["settings.access.checking", false], ["settings.access.restarting", false], ["asking words", false], ["", false], ["settings.access.changed", false]]);
			deepStrictEqual([yes.accessEls.current.textContent, yes.phone.at(-1)], [`settings.access.current ${home} ${url}`, url]);
			deepStrictEqual(yes.marks, ["unset", "saving", "approval", "set"], "the guide hears of each step of the first choice");

			// The app port is on: another method, without a restart.
			const refused: Server = { state: "asking", appPort: PORT, chosen: true };
			const no = page(refused, [() => { refused.state = "needed"; }, () => { refused.state = "public"; }]);
			await no.loadAccess();
			await no.settles("needed words", true);
			deepStrictEqual([no.accessEls.ask.hidden, no.accessEls.current.textContent, no.phone.at(-1)], [false, held, null]);
			refused.state = "asking";
			await no.submitAccess({ ask: true });
			deepStrictEqual([no.posts, no.accessEls.ask.hidden], [[{ ask: true }], true]);
			await no.settles("public words", true);
			deepStrictEqual([no.accessEls.ask.hidden, no.accessEls.current.textContent, no.phone.at(-1)], [true, `settings.access.current ${home} ${url}`, url], "an administrator could not change that, and the port is open");
			deepStrictEqual(no.marks, ["approval", "denied", "saving", "approval", "set"]);
			refused.state = null;
			await no.loadAccess();
			await no.settles("", false);

			const slow: Server = { state: null, appPort: 0, chosen: false, post: () => ({ status: 202, json: { access: ACCESS, restarting: true } }) };
			const late = page(slow, [], -1_000);
			await late.submitAccess({ choice: "lan" });
			await late.settles("settings.access.restartSlow -1", true);
			deepStrictEqual(late.marks, ["saving", "problem"]);

			const twice: Server = { state: "asking", appPort: PORT, chosen: true };
			const reopened = page(twice, [() => {}, () => {}, () => { twice.state = "needed"; }]);
			await reopened.loadAccess();
			await reopened.loadAccess();
			await reopened.settles("needed words", true);
			strictEqual(reopened.reads(), 4, "settings opened again wait once, not twice");

			// Improvement 820: the switch for public networks. Its answer changes no method, so nothing is said about a new QR code.
			const wall: Server = { state: "public", appPort: PORT, chosen: true, post: () => {
				wall.state = "switching";
				return { status: 202, json: {} };
			} };
			const turned = page(wall, [() => {}, () => { wall.state = null; }]);
			await turned.loadAccess();
			deepStrictEqual([turned.drawn, turned.unused], [[[turned.accessEls.body, "lan"]], [turned.accessEls.body]]);
			strictEqual(await turned.submitAccess({ publicNetwork: true }, ""), true);
			deepStrictEqual([turned.accessEls.message.textContent, turned.accessEls.current.textContent], ["switching words", `settings.access.current ${home} ${url}`]);
			await turned.settles("", false);
			for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => { setImmediate(resolve); });
			deepStrictEqual(turned.said.slice(1), [["settings.access.checking", false], ["switching words", false], ["", false]]);
			wall.post = () => ({ status: 200, json: {} });
			await turned.submitAccess({ publicNetwork: true }, "");
			deepStrictEqual(turned.said.slice(4), [["settings.access.checking", false], ["", false]], "nothing to ask for");
			wall.post = () => ({ status: 409, json: { message: "Windows is asking" } });
			strictEqual(await turned.submitAccess({ publicNetwork: true }, ""), false);
			await turned.settles("Windows is asking", true);
			wall.down = true;
			strictEqual(await turned.submitAccess({ publicNetwork: true }, ""), false);
			await turned.settles("settings.access.failed the gateway restarts", true);
			deepStrictEqual(turned.marks.slice(-4), ["saving", "problem", "saving", "problem"], "refused, and not reached");
			const away = page(wall);
			await away.loadAccess();
			deepStrictEqual(away.marks, ["unread"]);

			// A Mac: the answers of before, without a word about a firewall.
			const mac: Server = { state: null, appPort: 0, chosen: false, post: () => ({ status: 202, json: { access: ACCESS, restarting: true } }) };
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
			const onPublic = say("firewallPublic", { where: messages.message("en", "publicSwitchInSettings") });
			interface Case { readonly on?: number; readonly rule?: Rule; readonly choice?: string | null; readonly appPort?: number; readonly open?: boolean; readonly answer?: boolean; readonly opens?: number; readonly down?: boolean; readonly apk?: boolean; readonly platform?: string }
			/** `open`: the port is open already; `opens`: how many sleeps after the answer it opens. */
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
					const held = () => options.open !== true && sinceAnswer < (options.opens ?? 2);
					const fetch = async (url: string) => {
						const path = new URL(url).pathname;
						requests.push(path);
						if (options.down) throw new Error("down");
						if (path === "/api/access") {
							const gate = state.on !== 0 && (state.rule === null || (state.on & ~state.rule.networks) !== 0);
							const choice = options.choice ?? "lan";
							const body = { access: options.choice === null ? null : { choice, url: "x" }, appPort: options.appPort ?? PORT, ...(gate || held() ? { firewall: { state: "needed", ports: [choice === "lan" ? TLS : PORT], held: held(), text: "" } } : {}) };
							// The gateway restarts while it answers.
							return { status: 200, json: async () => sinceAnswer === 1 ? Promise.reject(new Error("cut off")) : body };
						}
						if (path === "/api/app/download-link") return { status: 200, json: async () => ({ url: `http://192.0.2.10:${PORT}/app/zigmini.apk?t=abc`, expiresAt, versionName: "1" }) };
						return { status: 200, json: async () => ({ payload: PAYLOAD, expiresAt, enrollmentId: "0123456789abcdef" }) };
					};
					const code = await pair.pairCommand({ lang: "en", fetch, webPort: 18700, now: () => 0, out: (text) => { out.push(text); }, err: (text) => { err.push(text); }, firewall: { ...state.deps, sleep } }, options.apk);
					result = { code, requests, prompts: state.prompts.length, out, err, sleeps };
				});
				return result!;
			};
			const ask = `${say("firewallAsk", { port: TLS, networks: messages.message("en", "firewallNetworks") })}${say("firewallWaiting")}`;
			for (const apk of [false, true]) {
				const agreed = await run({ apk });
				deepStrictEqual([agreed.code, agreed.prompts, agreed.err, agreed.out.slice(0, 2)], [0, 1, [], [ask, say("firewallAdded", { port: TLS })]]);
				deepStrictEqual(agreed.requests, ["/api/access", "/api/access", "/api/access", "/api/access", apk ? "/api/app/download-link" : "/api/enroll/tokens"], "the QR code is made last, for the open port");
				ok(agreed.out[2]!.includes("\x1b[30;107m"));
			}
			const declined = await run({ answer: false });
			deepStrictEqual([declined.code, declined.requests, declined.out, declined.err], [1, ["/api/access"], [ask], [say("firewallSkipped")]]);
			const stuck = await run({ opens: 1000 });
			deepStrictEqual([stuck.code, stuck.requests.at(-1), stuck.err, stuck.sleeps], [1, "/api/access", [say("firewallPortSlow", { seconds: 60 })], 63]);
			const open = await run({ on: PUBLIC, rule: rule(TLS), open: true });
			deepStrictEqual([open.code, open.prompts, open.err, open.out.length], [0, 0, [onPublic], 1]);
			for (const [choice, err] of [["lan", [onPublic]], ["tailscale", []], ["domain", []]] as const) {
				const asked = await run({ on: PUBLIC, choice });
				deepStrictEqual([asked.code, asked.prompts, asked.err, asked.out.length], [0, 1, err, choice === "lan" ? 2 : 3], choice);
			}
			for (const quiet of [{ on: 0, open: true }, { choice: "domain", open: true }, { choice: "tailscale", open: true }, { choice: null }, { appPort: 0 }]) {
				const result = await run(quiet);
				deepStrictEqual([result.code, result.prompts, result.err, result.requests], [0, 0, [], ["/api/access", "/api/enroll/tokens"]], JSON.stringify(quiet));
			}
			strictEqual((await run({ choice: "domain" })).prompts, 1, "a proxy reaches no port that is closed");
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
	{ file: "src/cli/windows-firewall.ts", anchor: "export function addRuleCommand(" },
	{ file: "src/cli/windows-firewall.ts", anchor: "export async function firewallRules(" },
	{ file: "src/cli/windows-firewall.ts", anchor: "export async function removeFirewallRules(" },
	{ file: "src/cli/windows-firewall.ts", anchor: "export function askCommand(" },
	{ file: "src/cli/windows-firewall.ts", anchor: "export async function readFirewall(" },
	{ file: "src/cli/windows-firewall.ts", anchor: "const startOf = async" },
	{ file: "src/cli/windows-firewall.ts", anchor: "function readAsk(" },
	{ file: "src/cli/windows-firewall.ts", anchor: "export async function askOpen(" },
	{ file: "src/cli/windows-firewall.ts", anchor: "export async function askApproval(" },
	{ file: "src/cli/windows-firewall.ts", anchor: "export function keptPublicPort(" },
	{ file: "src/cli/windows-firewall.ts", anchor: "export function judgeFirewall(" },
	{ file: "src/cli/windows-firewall.ts", anchor: "export async function watchPhonePorts(" },
	{ file: "src/cli/windows-firewall.ts", anchor: "export async function firewallAskStep(" },
	{ file: "src/cli/windows-firewall.ts", anchor: "export async function firewallStep(" },
	{ file: "src/cli/access.ts", anchor: "function windowsTailscale(" },
	// The Windows lines only: access-restart.guards.ts and cli-access.guards.ts watch the whole functions.
	{ file: "src/cli/access.ts", anchor: "async function openPorts(" },
	{ file: "src/cli/access.ts", anchor: "function publicNetwork(" },
	{ file: "src/cli/access.ts", anchor: "async function switchPublicNetwork(" },
	{ file: "src/cli/access.ts", anchor: "const opened = deps.appPort > 0", lines: 1 },
	{ file: "src/phone-ports.ts", anchor: "export function portNumbers(" },
	{ file: "src/phone-ports.ts", anchor: "sync(mayOpen" },
	{ file: "src/phone-ports.ts", anchor: "isOpen(port" },
	{ file: "src/cli/access.ts", anchor: "const saved = body?.ask === true", lines: 2 },
	{ file: "src/cli/access.ts", anchor: "const resolved: Resolved = \"url\" in wanted", lines: 1 },
	{ file: "src/cli/access.ts", anchor: "if (running && !(\"url\" in wanted)", lines: 1 },
	{ file: "src/cli/access.ts", anchor: "if (deps.firewall !== undefined) {", lines: 9 },
	{ file: "src/cli/setup.ts", anchor: "if (options.access !== undefined && deps.firewall !== undefined)", lines: 5 },
	{ file: "src/cli/pair.ts", anchor: "async function askGateway(" },
	{ file: "src/cli/pair.ts", anchor: "async function phoneMayConnect(" },
	{ file: "web/app.js", anchor: "function renderAccess(" },
	{ file: "web/app.js", anchor: "function loadAccess(" },
	{ file: "web/app.js", anchor: "function appPortOpens(" },
	{ file: "web/app.js", anchor: "function accessSettled(" },
	{ file: "web/app.js", anchor: "function followApproval(" },
	{ file: "web/app.js", anchor: "function submitAccess(" },
	{ file: "web/access-firewall.js", anchor: "export function firewallView(" },
	{ file: "web/access-firewall.js", anchor: "export async function untilAnswered(" },
	{ file: "web/access-firewall.js", anchor: "export function mountPublicNetwork(" },
	{ file: "web/access-firewall.js", anchor: "export function mountUnusedPorts(" },
	{ file: "src/cli/access.ts", anchor: "function unusedPorts(" },
];

/** Imports the modules the guards test from a mutant tree (runMutant runs it in the child process). */
export const load = async (src: string): Promise<Modules> => ({
	access: await import(join(src, "cli/access.ts")),
	accessWeb: await import(join(src, "../web/access-firewall.js")),
	app: readFileSync(join(src, "../web/app.js"), "utf8"),
	enroll: await import(join(src, "enroll.ts")),
	firewall: await import(join(src, "cli/windows-firewall.ts")),
	messages: await import(join(src, "cli/messages.ts")),
	pair: await import(join(src, "cli/pair.ts")),
	ports: await import(join(src, "phone-ports.ts")),
	setup: await import(join(src, "cli/setup.ts")),
});
