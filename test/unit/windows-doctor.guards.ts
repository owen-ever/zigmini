import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Doctor from "../../src/cli/doctor.ts";
import type * as DoctorWindows from "../../src/cli/doctor-windows.ts";
import type * as Rotate from "../../src/cli/rotate-main.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FOLDER, HOME, load as loadServices, type Modules as ServiceModules, sent, VERSION, world, type World } from "./windows-services.guards.ts";

// Improvement 700: `zigmini doctor` and `zigmini rotate-main` on Windows, on the fake PC of windows-services.guards.ts. Nothing here
// starts a program: a dependency that would reach the system throws.

export interface Modules extends ServiceModules {
	readonly doctor: typeof Doctor;
	readonly windows: typeof DoctorWindows;
	readonly rotate: typeof Rotate;
}

export const load = async (src: string): Promise<Modules> => ({
	...await loadServices(src),
	doctor: await import(join(src, "cli/doctor.ts")),
	windows: await import(join(src, "cli/doctor-windows.ts")),
	rotate: await import(join(src, "cli/rotate-main.ts")),
});

const GOOD_ACCOUNT = "PATH ok\r\nRUN ok\r\n";
/** Windows on a private network with its firewall on and the rule for the app port, as src/cli/windows-firewall.ts reads it. */
const FIREWALL = "2 3 8702\r\n";
const LAN = { choice: "lan", url: "http://192.0.2.5:8701" } as const;
const TAILSCALE = { choice: "tailscale", url: "http://pc.example.com:8701" } as const;

interface PcOptions {
	readonly doctor?: Partial<Doctor.DoctorDeps>;
	readonly checks?: Partial<Doctor.WindowsChecks>;
	readonly firewall?: string;
	readonly asked?: (readonly string[])[];
}

/** The doctor's dependencies on the PC of `w`, where everything a test does not name is fine. */
function doctorDeps(w: World, options: PcOptions = {}): Doctor.DoctorDeps {
	return {
		...w.deps,
		portOpen: async () => true, probe: async () => { throw new Error("reached:probe"); }, unknownRuleIds: () => [],
		doctorApi: async () => ({ devices: { approved: 1 }, conversations: { turns: 2 }, providers: 1 }),
		pinnedEngine: () => "5.1.79", pinnedOmo: () => "5.1.79", globalEngine: () => null, latestEngine: async () => "5.1.79", rpcDaemons: () => [],
		schema: () => ({ state: "ok", store: 7, supported: 7, globalVersion: null, message: null }), diskFree: () => 50 * 1024 ** 3,
		consent: () => ({ state: "valid", version: 1, noticeVersion: 1 }),
		windowsChecks: {
			gitBash: () => "D:\\Git\\bin\\bash.exe", bridgeEngine: async () => "running", access: () => LAN, installedVersion: () => VERSION,
			firewall: { platform: "win32", systemRoot: "C:\\Windows", askFile: join(HOME, "run", "firewall-ask"), open: () => null, alive: () => false, sleep: async () => {}, run: async (command) => {
				options.asked?.push(command);
				return { code: 0, stdout: options.firewall ?? FIREWALL };
			} },
			...options.checks,
		},
		...options.doctor,
	};
}

/** A PC whose account is set up the way `zigmini start` leaves it. */
async function installed(m: Modules, options: Parameters<typeof world>[1] = {}): Promise<World> {
	const w = world(m, { up: true, account: { stdout: () => GOOD_ACCOUNT }, ...options });
	await m.commands.commandStep(w.deps, w.ctx);
	await m.commands.loginStep(w.deps, w.ctx);
	w.account.ran.length = 0;
	w.out.length = 0;
	return w;
}

const collect = async (m: Modules, w: World, options?: PcOptions) => await m.doctor.collect(doctorDeps(w, options), w.ctx, "win32");
const find = (report: Doctor.DoctorReport, id: string) => report.items.find((item) => item.id === id);
const status = (report: Doctor.DoctorReport, ...ids: string[]) => ids.map((id) => find(report, id)?.status);
const run = async (m: Modules, w: World, argv: string[], options?: PcOptions) => await m.doctor.doctorCommand(argv, doctorDeps(w, options), w.ctx, "win32");
const SILENT = async () => null;

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a-healthy-pc-shows-the-mac-items-that-apply-and-its-own-and-nothing-of-launchd-or-voice",
		run: async (m) => {
			const w = await installed(m, { config: "ZGW_LAN_PORT=8701\n" });
			const report = await collect(m, w, { doctor: { voiceInstall: () => ({ on: true, installed: false }) } });
			deepStrictEqual(Object.fromEntries(report.items.map((item) => [item.id, item.status])), {
				supervisor: "ok", "service.gateway": "ok", "service.bridge": "ok", "bridge.port": "ok", "gateway.health": "ok", "gateway.omo": "ok", "gateway.counts": "info",
				"omo.version": "info", "omo.rpc": "info", schema: "ok", disk: "ok", "account.command": "ok", "account.path": "ok", "account.login": "ok",
				"git.bash": "ok", firewall: "ok", consent: "ok",
			});
			strictEqual(report.ok, true);
			deepStrictEqual([find(report, "supervisor")!.detail, find(report, "service.gateway")!.label, find(report, "service.gateway")!.detail], ["pid 700", "gateway", "pid 1007"]);
			ok(!/launchd|launchctl|plist|Mac|맥/.test(JSON.stringify(report)), JSON.stringify(report));
			deepStrictEqual(w.requests, []);
			await rejects(m.doctor.collect({ ...doctorDeps(w), windowsChecks: undefined }, w.ctx, "win32"), /windows_dependencies_missing/);
		},
	},
	{
		name: "the-heavy-slots-item-is-on-the-pc-as-on-a-mac-beside-the-checks-of-windows",
		run: async (m) => {
			const home = mkdtempSync(join(tmpdir(), "zgw-win-doctor-"));
			try {
				mkdirSync(join(home, "heavy-slots"));
				writeFileSync(join(home, "heavy-slots", ".switch"), "on\n");
				const w = await installed(m);
				const system = (platform: string) => m.doctor.systemDoctorDeps(w.deps, { ...w.ctx, env: { ...w.ctx.env, ZIGMINI_HOME: home } }, "checkout", platform);
				const [pc, mac] = [system("win32"), system("darwin")];
				const report = await collect(m, w, { doctor: { heavySlots: pc.heavySlots! } });
				deepStrictEqual(find(report, "heavy-slots"), { id: "heavy-slots", label: "헤비슬롯", status: "warn", detail: "기본값 2 사용 (사용 중 0/2)" });
				deepStrictEqual(mac.heavySlots!(), find(report, "heavy-slots"));
				deepStrictEqual([typeof pc.windowsChecks, mac.windowsChecks, report.ok], ["object", undefined, true]);
			} finally {
				rmSync(home, { recursive: true, force: true });
			}
		},
	},
	{
		name: "every-windows-item-speaks-both-languages-without-a-word-about-a-mac",
		run: async (m) => {
			for (const firewall of ["2", "4 3 8702", "", "0"]) for (const [lang, word] of [["en", /[가-힣]/], ["ko", /launchd|this Mac|맥/]] as const) {
				const w = world(m, { account: { stdout: () => "PATH late\r\nRUN old\r\n" }, config: "ZGW_LAN_PORT=8701\n" });
				const deps = { ...w.deps, readText: (path: string) => path === join(HOME, "language") ? lang : w.deps.readText(path) };
				const own = await m.windows.inspectWindows({ ...doctorDeps(w, { firewall, checks: { gitBash: () => null, bridgeEngine: SILENT } }), readText: deps.readText }, w.ctx);
				const items = [...own.services, ...await own.engine("connecting", true), ...own.account];
				deepStrictEqual(items.map((item) => item.id), ["supervisor", "service.gateway", "service.bridge", "bridge.engine", "account.command", "account.path", "account.login", "git.bash", "firewall"]);
				for (const item of items) ok(!word.test(item.label + item.detail) && item.detail !== "", `${lang} ${JSON.stringify(item)}`);
				ok(!word.test(own.hostsUnknown));
			}
			for (const [version, updates] of [["4.0.0-beta", false], [null, false], [null, true]] as const) for (const [lang, word] of [["en", /[가-힣]|supervisor|process/i], ["ko", /launchd|this Mac|맥|감독|프로세스|supervisor|process|—/i]] as const) {
				const w = world(m, { up: true, version });
				if (updates) w.services = [...w.services, { name: "updater", pid: 9, state: "running", oneShot: true, lastExit: null }];
				const own = await m.windows.inspectWindows({ ...doctorDeps(w), readText: (path) => path === join(HOME, "language") ? lang : w.deps.readText(path) }, w.ctx);
				const item = own.services.find(({ id }) => id === "supervisor.version")!;
				ok(!word.test(item.label + item.detail) && item.label !== "" && item.detail !== "" && !item.detail.includes("{"), `${lang} ${JSON.stringify(item)}`);
			}
		},
	},
	{
		name: "a-dead-supervisor-is-bad-and-its-services-are-unknown-not-down",
		run: async (m) => {
			const w = await installed(m, { up: false, gone: true });
			const report = await collect(m, w);
			deepStrictEqual(status(report, "supervisor", "service.gateway", "service.bridge"), ["bad", "warn", "warn"]);
			deepStrictEqual([report.ok, m.windows.windowsTargets(report)], [false, []]);
			const stopped = await installed(m);
			stopped.services = stopped.services.map((service) => service.name === "bridge" ? { ...service, pid: null, state: "waiting", lastExit: { code: 3, signal: null } } : service);
			const down = await collect(m, stopped);
			deepStrictEqual(status(down, "supervisor", "service.gateway", "service.bridge"), ["ok", "ok", "bad"]);
			ok(find(down, "service.bridge")!.detail.includes("3"));
		},
	},
	{
		name: "970-a-supervisor-of-another-version-or-of-none-warns-and-changes-nothing-else",
		run: async (m) => {
			for (const [version, installedVersion] of [["4.0.0-beta", VERSION], [null, VERSION], ["4.0.0-beta", null], [null, null]] as const) {
				const w = await installed(m, { version });
				const options = { checks: { installedVersion: () => installedVersion } };
				const report = await collect(m, w, options);
				const at = report.items.findIndex(({ id }) => id === "supervisor");
				const item = report.items[at + 1]!;
				const seen = JSON.stringify([version, installedVersion, item]);
				deepStrictEqual([report.items[at]!.status, report.items[at]!.detail, item.id, item.status], ["ok", "pid 700", "supervisor.version", "warn"], seen);
				ok(item.detail.includes("`zigmini stop`") && item.detail.includes("`zigmini start`") && !item.detail.includes("--fix") && !item.detail.includes("null"), seen);
				for (const named of [version, installedVersion]) ok(named === null || item.detail.includes(named), seen);
				deepStrictEqual([report.ok, m.windows.windowsTargets(report)], [true, []]);
				// Bug 982: whoever reads only the last line sees this warning, too.
				ok(m.doctor.render(report).trimEnd().split("\n").at(-1)!.startsWith("이상은 없지만 경고가 있습니다: ") && m.doctor.render(report).trimEnd().split("\n").at(-1)!.includes(item.label), seen);
				strictEqual(await run(m, w, ["--fix"], options), 0);
				deepStrictEqual([w.requests, w.launched, w.err], [[], [], []]);
			}
		},
	},
	{
		name: "970-while-an-update-runs-the-old-supervisor-is-information-and-asks-for-nothing",
		run: async (m) => {
			for (const [state, want] of [["running", "info"], ["waiting", "info"], ["ended", "warn"]] as const) {
				const w = await installed(m, { version: "4.0.0-beta" });
				w.services = [...w.services, { name: "updater", pid: state === "running" ? 9 : null, state, oneShot: true, lastExit: null }];
				const item = find(await collect(m, w), "supervisor.version")!;
				deepStrictEqual([item.status, item.detail.includes("zigmini stop")], [want, want === "warn"], state);
				const view = await m.commands.inspectServices(w.deps, w.ctx);
				deepStrictEqual([view.supervisorVersion, view.updating], ["4.0.0-beta", want === "info"], state);
			}
		},
	},
	{
		name: "970-without-an-answering-supervisor-there-is-no-version-item",
		run: async (m) => {
			const w = await installed(m, { up: false, gone: true });
			strictEqual(find(await collect(m, w), "supervisor.version"), undefined);
			const view = await m.commands.inspectServices(w.deps, w.ctx);
			deepStrictEqual([view.supervisor, view.supervisorVersion, view.updating], [null, null, false]);
		},
	},
	{
		name: "970-the-installed-version-the-doctor-compares-with-is-the-one-of-its-package",
		run: async (m) => {
			const root = mkdtempSync(join(tmpdir(), "zgw-win-doctor-"));
			try {
				writeFileSync(join(root, "package.json"), '{"version":"7.7.7"}');
				const w = await installed(m);
				const checks = m.doctor.systemDoctorDeps(w.deps, { ...w.ctx, packageRoot: root }, "checkout", "win32").windowsChecks!;
				strictEqual(checks.installedVersion(), "7.7.7");
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		},
	},
	{
		name: "a-supervisor-that-refuses-is-bad-with-its-reason-and-says-nothing-of-the-services",
		run: async (m) => {
			const refusing = await installed(m, { answers: () => { throw new m.control.SupervisorRequestError(409, "protocol_version"); } });
			const refused = await collect(m, refusing);
			deepStrictEqual([find(refused, "supervisor")!.status, find(refused, "service.gateway")], ["bad", undefined]);
			ok(find(refused, "supervisor")!.detail.includes("protocol_version"));
		},
	},
	{
		name: "the-port-of-the-active-slot-is-checked-not-always-the-first",
		run: async (m) => {
			const dir = mkdtempSync(join(tmpdir(), "zgw-win-doctor-"));
			try {
				const w = await installed(m);
				const slotsFile = join(dir, "slots.json");
				const slot = (name: "a" | "b", state: "active" | "draining", port: number) => ({ slot: name, state, port, version: "1", snapshot: null, engine: null, since: "" });
				writeFileSync(slotsFile, JSON.stringify({ schema: 1, slots: [slot("a", "draining", 18990), slot("b", "active", 18991)] }));
				w.services = [...w.services, { name: "bridge-b", pid: 44, state: "running", oneShot: false, lastExit: null }];
				const ports: number[] = [];
				const report = await m.doctor.collect(doctorDeps(w, { doctor: { portOpen: async (port) => { ports.push(port); return true; } } }), { ...w.ctx, paths: { ...w.ctx.paths, slotsFile } }, "win32");
				deepStrictEqual([ports, find(report, "service.bridge")!.label, find(report, "service.bridge")!.detail], [[18991], "bridge-b", "pid 44"]);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
	},
	{
		name: "a-gateway-without-its-engine-restarts-the-bridge-only-when-the-bridges-engine-is-gone",
		run: async (m) => {
			const targets = async (omo: string, checks: Partial<Doctor.WindowsChecks>, more: Partial<Doctor.DoctorDeps> = {}) => {
				const report = await collect(m, await installed(m), { checks, doctor: { health: async () => ({ status: 200, omo, voice: null }), ...more } });
				return [find(report, "bridge.engine")?.status, m.windows.windowsTargets(report)];
			};
			deepStrictEqual(await targets("disconnected", { bridgeEngine: async () => "running" }), ["ok", ["gateway"]]);
			deepStrictEqual(await targets("disconnected", { bridgeEngine: async () => "exited" }), ["bad", ["bridge"]]);
			deepStrictEqual(await targets("disconnected", { bridgeEngine: SILENT }), ["bad", ["bridge"]]);
			deepStrictEqual(await targets("schema_too_new", { bridgeEngine: SILENT }), [undefined, []]);
			deepStrictEqual(await targets("ready", { bridgeEngine: SILENT }), [undefined, []]);
			deepStrictEqual(await targets("disconnected", { bridgeEngine: SILENT }, { portOpen: async () => false }), [undefined, ["bridge"]]);
			deepStrictEqual(await targets("ready", {}, { health: SILENT }), [undefined, ["gateway"]]);
		},
	},
	{
		name: "the-account-is-read-in-one-call-that-changes-nothing-and-each-difference-has-its-own-word",
		run: async (m) => {
			const w = await installed(m);
			const read = async (stdout?: string) => {
				if (stdout === undefined) return await m.commands.accountState(w.deps, w.ctx);
				const win = await w.deps.windows!(w.ctx);
				return await m.commands.accountState({ ...w.deps, windows: async () => ({ ...win, account: { ...win.account, run: () => ({ code: 0, stdout, stderr: "" }) } }) }, w.ctx);
			};
			deepStrictEqual(await read(), { command: "ok", path: "ok", login: "ok" });
			strictEqual(w.account.ran.length, 1);
			const { command, env } = w.account.ran[0]!;
			ok(!/SetValue|New-Item|Remove-|Set-Item/.test(command.at(-1)!) && !command.at(-1)!.includes('"'), command.at(-1)!);
			deepStrictEqual(env, { ZGW_ACCOUNT_FOLDER: FOLDER, ZGW_ACCOUNT_BUN: w.ctx.bunPath.replace("\\bun.exe", ""), ZGW_ACCOUNT_NAME: "com.zigmini", ZGW_ACCOUNT_STARTER: `${FOLDER}\\zigmini-login.exe` });
			deepStrictEqual(await read("PATH late\r\nRUN missing\r\n"), { command: "ok", path: "late", login: "missing" });
			deepStrictEqual(await read("\ufffd\ufffd\r\n"), { command: "ok", path: null, login: null });
			const login = `${FOLDER}\\zigmini-login.json`;
			const good = w.account.files.get(login)!;
			for (const text of ["not json", good.replace('"version": 1', '"version": 2'), good.replace("bun.exe", "old.exe")]) {
				w.account.files.set(login, text);
				strictEqual((await read()).login, "old", text);
			}
			w.account.files.set(login, good);
			w.account.files.delete(`${FOLDER}\\zigmini-login.exe`);
			strictEqual((await read()).login, "old");
			strictEqual((await read("PATH ok\r\nRUN missing\r\n")).login, "missing");
			w.account.files.set(`${FOLDER}\\zigmini`, "other");
			strictEqual((await read()).command, "old");
			w.account.files.delete(`${FOLDER}\\zigmini.cmd`);
			strictEqual((await read()).command, "missing");
			const refused = await installed(m, { account: { fails: () => true } });
			deepStrictEqual([(await m.commands.accountState(refused.deps, refused.ctx)).path, status(await collect(m, refused), "account.path", "account.login")], [null, ["warn", "warn"]]);
			const win = await w.deps.windows!(w.ctx);
			const locked = { ...w, deps: { ...w.deps, windows: async () => ({ ...win, account: { ...win.account, readText: () => { throw new Error("EACCES"); } } }) } };
			const unread = find(await collect(m, locked), "account.command")!;
			deepStrictEqual([unread.status, unread.detail], ["warn", "EACCES"]);
		},
	},
	{
		name: "a-pc-without-a-model-account-is-sent-to-the-web-page-and-to-no-terminal-command",
		run: async (m) => {
			const report = await collect(m, await installed(m), { doctor: { doctorApi: async () => ({ devices: { approved: 1 }, conversations: { turns: 2 }, providers: 0 }) } });
			const item = find(report, "accounts")!;
			deepStrictEqual([item.status, /http:\/\/127\.0\.0\.1:\d+\/setup/.test(item.detail), item.detail.includes("터미널")], ["warn", true, false], item.detail);
		},
	},
	{
		name: "git-bash-is-needed-and-the-firewall-counts-only-while-the-phone-connection-is-on",
		run: async (m) => {
			const none = await collect(m, await installed(m), { checks: { gitBash: () => null } });
			deepStrictEqual([status(none, "git.bash"), none.ok, m.windows.windowsTargets(none)], [["bad"], false, []]);
			// Improvement 1027: zigmini brings Git itself, so the person is sent to no web page.
			ok(find(none, "git.bash")!.detail.includes("`zigmini doctor --fix`"));
			const asked: (readonly string[])[] = [];
			for (const config of [undefined, "ZGW_LAN_PORT=0\n"]) deepStrictEqual(status(await collect(m, await installed(m, { config }), { asked }), "firewall"), [undefined], String(config));
			deepStrictEqual(asked, []);
			for (const [firewall, access, want, detail] of [
				["2", LAN, "warn", "TCP port 8702"], ["2 3 8701", LAN, "warn", "Ask again"], ["4 3 8702", LAN, "warn", "Private"], ["6/6 3 8702", LAN, "warn", "Private"], ["6/2 3 8702", LAN, "ok", "TCP 8702"], ["4 3 8701", TAILSCALE, "ok", "TCP 8701"], ["2 3 8702", TAILSCALE, "warn", "TCP port 8701"],
				["", LAN, "warn", "did not say"], ["0", LAN, "ok", "off"], ["2 3 8702", LAN, "ok", "TCP 8702"], ["2 3 8702", null, "ok", "TCP 8702"], ["2 3 8701", "invalid", "ok", "TCP 8701"],
				// Improvement 820: the switch for public networks. The warning names it, and what is open there shows with every method.
				["4 3 8702", LAN, "warn", "Allow phones on public networks"], ["4 3 8702 public 8702", LAN, "ok", "on public networks, too: TCP 8702"], ["6 3 8702 public 9702", LAN, "warn", "Private"],
				["2 3 8701 public 8702", TAILSCALE, "ok", "TCP 8701 (on public networks, too: TCP 8702)"], ["0 3 8702 public 8702", LAN, "ok", "off"], ["4 public 8702", LAN, "warn", "TCP port 8702"],
			] as const) {
				const seen = await collect(m, await installed(m, { config: "ZGW_LAN_PORT=8701\n" }), { firewall, checks: { access: () => access } });
				deepStrictEqual([status(seen, "firewall"), seen.ok], [[want], true], `${firewall} ${JSON.stringify(access)}`);
				ok(find(seen, "firewall")!.detail.includes(detail), find(seen, "firewall")!.detail);
			}
			deepStrictEqual(status(await collect(m, await installed(m, { config: "ZGW_LAN_PORT=8702\n" })), "firewall"), ["warn"]);
			const w = await installed(m);
			const shell = await m.doctor.collect(doctorDeps(w), { ...w.ctx, env: { ...w.ctx.env, ZGW_LAN_PORT: "8701" } }, "win32");
			deepStrictEqual(status(shell, "firewall"), ["ok"]);
		},
	},
	{
		name: "bug-825-a-port-that-the-rules-open-for-no-phone-is-a-warning-that-says-what-to-do-and-one-that-a-phone-may-use-is-not",
		run: async (m) => {
			const both = "2 3 8701,8702", close = "In the web settings, choose Close the port", together = "When an administrator allows the port your phone uses now (TCP port 8702)";
			// `phone`: whether the gateway says that a phone uses the encrypted port; an older gateway does not say.
			for (const [firewall, access, phone, port, words] of [
				[both, LAN, false, "8701", close], [both, LAN, undefined, "8701", close], ["2 3 8701", LAN, false, "8701", together], ["0 3 8701", LAN, false, "8701", "off right now"], ["0 3 8701", LAN, false, "8701", close],
				["6/2 3 8702 public 9702", LAN, false, "9702", close],
				[both, TAILSCALE, false, "8702", close], [both, TAILSCALE, true, null, ""], [both, TAILSCALE, undefined, null, ""], ["2 3 8701,8702,9701", TAILSCALE, undefined, "9701", close],
				// Nobody will ask for the encrypted port here, so its approval closes nothing.
				["2 3 8701,9701", TAILSCALE, undefined, "9701", close],
				["2 3 8702", LAN, false, null, ""], ["2 3 8701", TAILSCALE, false, null, ""], ["", LAN, false, null, ""], [both, null, false, null, ""], [both, "invalid", false, null, ""],
			] as const) {
				const name = `${firewall} ${JSON.stringify(access)} ${phone}`;
				const doctorApi = async () => ({ devices: { approved: 1, ...(phone === undefined ? {} : { encrypted: phone }) }, conversations: { turns: 2 }, providers: 1 });
				const seen = await collect(m, await installed(m, { config: "ZGW_LAN_PORT=8701\n" }), { firewall, checks: { access: () => access }, doctor: { doctorApi } });
				deepStrictEqual([status(seen, "firewall.unused"), seen.ok], [[port === null ? undefined : "warn"], true], name);
				if (port !== null) for (const part of [`(TCP port ${port})`, words]) ok(find(seen, "firewall.unused")!.detail.includes(part), `${name}: ${find(seen, "firewall.unused")!.detail}`);
			}
			const down = { doctor: { health: async () => null } };
			for (const [access, want] of [[LAN, "warn"], [TAILSCALE, undefined]] as const) {
				deepStrictEqual(status(await collect(m, await installed(m, { config: "ZGW_LAN_PORT=8701\n" }), { ...down, firewall: both, checks: { access: () => access } }), "firewall.unused"), [want], "the gateway does not answer");
			}
			deepStrictEqual(status(await collect(m, await installed(m), { firewall: both }), "firewall.unused"), [undefined], "the phone connection is off");
			for (const [lang, word] of [["en", /[가-힣]/], ["ko", /port|firewall|맥/]] as const) for (const firewall of [both, "2 3 8701", "0 3 8701"]) {
				const w = await installed(m, { config: "ZGW_LAN_PORT=8701\n" });
				const own = await m.windows.inspectWindows({ ...doctorDeps(w, { firewall }), readText: (path) => path === join(HOME, "language") ? lang : w.deps.readText(path) }, w.ctx);
				const [item, ...more] = own.unusedPorts(false);
				deepStrictEqual([more, word.test(item!.label + item!.detail)], [[], false], `${lang} ${JSON.stringify(item)}`);
			}
		},
	},
	{
		name: "fix-restarts-the-broken-service-alone-and-a-healthy-pc-not-at-all",
		run: async (m) => {
			const healthy = await installed(m);
			strictEqual(await run(m, healthy, ["--fix"]), 0);
			deepStrictEqual([healthy.requests, healthy.launched, healthy.err], [[], [], []]);
			strictEqual(await m.windows.fixWindows(doctorDeps(healthy), healthy.ctx, await collect(m, healthy), false, () => {}), null);
			for (const broken of ["gateway", "bridge"] as const) {
				const w: World = await installed(m, { answers: (request) => {
					if (request.action === "restart") w.services = w.services.map((service) => service.name === request.name ? { ...service, pid: 5, state: "running" } : service);
					return undefined;
				} });
				w.services = w.services.map((service) => service.name === broken ? { ...service, pid: null, state: "ended" } : service);
				strictEqual(await run(m, w, ["--json"]), 1);
				deepStrictEqual(w.requests, []);
				w.out.length = 0;
				strictEqual(await run(m, w, ["--fix", "--json"]), 0);
				deepStrictEqual([sent(w), w.launched], [[`restart ${broken}`], []]);
				deepStrictEqual((JSON.parse(w.out.join("")) as Doctor.DoctorReport).fix, { targets: [broken], failed: [] });
				ok(w.err.join("").includes(`Restarted: ${broken}`), w.err.join(""));
			}
		},
	},
	{
		name: "1018-fix-gives-a-gateway-that-is-connecting-time-and-restarts-nothing-once-it-is-connected",
		run: async (m) => {
			const fix = async (readyAt: number, bridge: "running" | "ended" = "running") => {
				const w = await installed(m);
				if (bridge === "ended") w.services = w.services.map((service) => service.name === "bridge" ? { ...service, pid: null, state: "ended" } : service);
				let waited: number | null = null;
				const health = async () => ({ status: 200, omo: w.requests.length > 0 || w.deps.now() >= readyAt ? "ready" : "connecting", voice: null });
				const sleep = async (ms: number) => { await w.deps.sleep(ms); if (w.requests.length === 0) waited = w.deps.now(); };
				await run(m, w, ["--fix"], { doctor: { health, sleep } });
				return [sent(w), waited];
			};
			deepStrictEqual(await fix(40_000), [[], 40_000]);
			deepStrictEqual(await fix(Number.POSITIVE_INFINITY), [["restart gateway"], 60_000]);
			deepStrictEqual(await fix(Number.POSITIVE_INFINITY, "ended"), [["restart gateway", "restart bridge"], null]);
		},
	},
	{
		name: "fix-brings-a-dead-supervisor-back-and-leaves-the-services-it-took-over-running",
		run: async (m) => {
			const gone = async (options: { comesUp?: boolean } = {}) => {
				const w = await installed(m, { up: false, gone: true, ...options });
				w.saved = w.saved.map((record) => ({ ...record, process: { pid: 1000 + record.spec.name.length, started: "t" } }));
				return w;
			};
			const w = await gone();
			strictEqual(await run(m, w, ["--fix"]), 0);
			deepStrictEqual([w.launched, w.requests], [[[]], []]);
			// The gateway hung before and was taken over as it was; a bridge the supervisor has just started needs no second start.
			const hung = await gone();
			hung.services = hung.services.map((service) => service.name === "bridge" ? { ...service, pid: 77 } : service);
			const result = await m.commands.reviveServices(hung.deps, hung.ctx, ["gateway", "bridge"]);
			deepStrictEqual([sent(hung), result], [["restart gateway"], { failed: [], changed: true }]);
			// Bringing the supervisor back is a change by itself: the caller then waits for the gateway.
			const back = await gone();
			deepStrictEqual(await m.commands.reviveServices(back.deps, back.ctx, []), { failed: [], changed: true });
			const silent = await gone({ comesUp: false });
			deepStrictEqual(await m.commands.reviveServices(silent.deps, silent.ctx, ["gateway"]), { failed: ["gateway"], changed: false });
			ok(silent.err.join("").includes("supervisor.log"));
			const never = world(m);
			deepStrictEqual(await m.commands.reviveServices(never.deps, never.ctx, ["bridge"]), { failed: ["bridge"], changed: false });
			deepStrictEqual([never.launched, never.err.join("").includes("zigmini start")], [[], true]);
		},
	},
	{
		name: "fix-names-a-service-it-could-not-restart-and-one-that-was-never-started",
		run: async (m) => {
			const w = await installed(m, { answers: (request) => { if (request.action === "restart") throw new Error("supervisor_request_500"); return undefined; } });
			w.services = w.services.filter((service) => service.name === "gateway");
			deepStrictEqual(await m.commands.reviveServices(w.deps, w.ctx, ["gateway", "bridge"]), { failed: ["gateway", "bridge"], changed: false });
			deepStrictEqual(sent(w), ["restart gateway"]);
			ok(w.err[0]!.includes("supervisor_request_500") && w.err[1]!.includes("zigmini start"), w.err.join(""));
			const refusing = await installed(m, { answers: () => { throw new m.control.SupervisorRequestError(409, "protocol_version"); } });
			deepStrictEqual(await m.commands.reviveServices(refusing.deps, refusing.ctx, ["bridge"]), { failed: ["bridge"], changed: false });
			ok(refusing.err.join("").includes("protocol_version"));
		},
	},
	{
		name: "fix-repairs-the-account-without-touching-a-service-and-says-when-nothing-can-be-fixed",
		run: async (m) => {
			let account = "PATH missing\r\nRUN ok\r\n";
			const w = await installed(m, { account: { stdout: () => account } });
			const writes = () => w.account.ran.filter(({ env }) => "ZGW_ACCOUNT_ADD" in env || !("ZGW_ACCOUNT_BUN" in env)).map(({ env }) => "ZGW_ACCOUNT_ADD" in env ? "path" : "run");
			strictEqual(await run(m, w, []), 0);
			deepStrictEqual(writes(), []);
			strictEqual(await run(m, w, ["--fix"]), 0);
			deepStrictEqual(writes(), ["path"]);
			const notes: string[] = [];
			deepStrictEqual(await m.windows.fixWindows(doctorDeps(w), w.ctx, await collect(m, w), false, (text) => { notes.push(text); }), { targets: [], failed: [] });
			ok(notes.length === 1 && notes[0]!.startsWith("Repaired: "), notes.join(""));
			account = "PATH ok\r\nRUN missing\r\n";
			w.account.ran.length = 0;
			strictEqual(await run(m, w, ["--fix"]), 0);
			deepStrictEqual([writes(), w.requests, w.launched, w.err], [["run"], [], [], []]);
			account = GOOD_ACCOUNT;
			w.account.files.delete(`${FOLDER}\\zigmini.cmd`);
			strictEqual(await run(m, w, ["--fix"]), 0);
			ok(w.account.files.has(`${FOLDER}\\zigmini.cmd`));
			const git = await installed(m);
			strictEqual(await run(m, git, ["--fix"], { checks: { gitBash: () => null } }), 1);
			deepStrictEqual([git.requests, git.err.length], [[], 1]);
			ok(git.err[0]!.includes("--fix"));
			// Improvement 1027: --fix brings Git to a PC that was set up before setup did that.
			let bash: string | null = null, brought = 0;
			const own = await installed(m);
			const bringing = { checks: { gitBash: () => bash }, doctor: { bringGit: async () => { brought++; bash = "C:\\zigmini\\tools\\git\\bin\\bash.exe"; } } };
			strictEqual(await run(m, own, [], bringing), 1);
			strictEqual(brought, 0);
			strictEqual(await run(m, own, ["--fix"], bringing), 0);
			deepStrictEqual([brought, own.out.join("").includes("Git을 설치했습니다"), status(await collect(m, own, bringing), "git.bash")], [1, true, ["ok"]]);
		},
	},
	{
		name: "the-program-outside-the-job-is-the-supervisor-unless-a-command-is-named",
		run: async (m) => {
			const { ctx } = world(m);
			const main = (file: string) => join(ctx.packageRoot, "src", file, "main.ts");
			// An update helper of an older version hands over the supervisor's options alone.
			deepStrictEqual(m.launch.programOf(ctx, ["--take-over"]), { command: [ctx.bunPath, main("supervisor"), "--take-over"], log: join(ctx.paths.logs, "supervisor.log") });
			const started: (readonly string[])[] = [];
			const outside: (readonly string[])[] = [];
			const launch = (accepts: boolean) => m.launch.launchCommand(ctx, "r.log", ["_run", "--wait", "3"], (command) => { outside.push(command); return accepts; }, (_ctx, args) => { started.push(args); });
			launch(true);
			strictEqual(started.length, 0);
			deepStrictEqual(outside[0]!.slice(0, 2), [ctx.bunPath, join(ctx.packageRoot, "src", "supervisor", "launch.ts")]);
			deepStrictEqual(m.launch.programOf(ctx, outside[0]!.slice(2)), { command: [ctx.bunPath, main("cli"), "_run", "--wait", "3"], log: join(ctx.paths.logs, "r.log") });
			launch(false);
			deepStrictEqual(started, [outside[1]!.slice(2)]);
		},
	},
	{
		name: "the-rotate-runner-starts-outside-the-job-with-its-own-log-and-names-no-pid",
		run: async (m) => {
			const dir = mkdtempSync(join(tmpdir(), "zgw-win-rotate-"));
			try {
				const w = world(m);
				const ctx = { ...w.ctx, paths: { ...w.ctx.paths, logs: join(dir, "logs") } };
				const launched: unknown[] = [];
				const options = { restart: true, force: false, waitMs: 30_000, foreground: false };
				strictEqual(await m.rotate.launchDetached(ctx, options, "win32", (_ctx, log, command) => { launched.push([log, command]); }), null);
				deepStrictEqual(launched, [["rotate-main.log", ["_rotate-main-run", "--restart", "--wait", "30"]]]);
				for (const args of [[], ["--restart"], ["--force"]]) strictEqual(await m.rotate.rotateCommand(args, w.deps, ctx, () => null), 0);
				ok(w.out.every((line) => line.includes(join(dir, "logs", "rotate-main.log")) && !/pid|null|[가-힣]/.test(line)), w.out.join(""));
				strictEqual(new Set(w.out).size, 3);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
	},
	{
		name: "a-stop-that-throws-is-a-failed-stop-so-the-runner-turns-the-gateway-on-again",
		run: async (m) => {
			const dir = mkdtempSync(join(tmpdir(), "zgw-win-rotate-"));
			try {
				const broken = (up: boolean) => {
					const w = world(m, { up, answers: () => { throw new m.control.SupervisorRequestError(500, "internal_error"); } });
					return m.rotate.systemRotateDeps(w.deps, { ...w.ctx, paths: { ...w.ctx.paths, logs: dir } }, "win32");
				};
				const deps = broken(true);
				strictEqual(await deps.stop(), 1);
				ok(/ services: .*supervisor_request_500_internal_error/.test(readFileSync(join(dir, "rotate-main.log"), "utf8")));
				const left = await deps.processes();
				ok(left.length === 1 && left[0]!.includes("internal_error"), left.join());
				// A Mac keeps the error itself: only the Windows commands throw where launchctl has an exit code.
				const mac = world(m);
				await rejects(m.rotate.systemRotateDeps(mac.deps, { ...mac.ctx, paths: { ...mac.ctx.paths, logs: dir } }, "darwin").stop(), /reached:readAgent/);
				const off = broken(false);
				deepStrictEqual([await off.stop(), await off.processes()], [0, []]);
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
	},
	{
		name: "what-is-left-after-a-stop-comes-from-the-supervisor-its-records-and-the-engine-pipes",
		run: async (m) => {
			const up = world(m, { up: true });
			deepStrictEqual(await m.commands.leftServices(up.deps, up.ctx, "agent"), ["700 supervisor", "1006 bridge", "1007 gateway"]);
			up.services = up.services.map((service) => ({ ...service, pid: null, state: "stopped" }));
			deepStrictEqual(await m.commands.leftServices(up.deps, up.ctx, "agent"), ["700 supervisor"]);
			const down = world(m, { gone: true, engines: ["engine (slot a)"] });
			deepStrictEqual(await m.commands.leftServices(down.deps, down.ctx, "agent"), ["engine (slot a)"]);
			down.saved = down.saved.map((record, index) => ({ ...record, process: { pid: 40 + index, started: "t" } }));
			const win = await down.deps.windows!(down.ctx);
			const deps = { ...down.deps, windows: async () => ({ ...win, alive: (pid: number) => pid === 41, engines: async () => [] }) };
			deepStrictEqual(await m.commands.leftServices(deps, down.ctx, "agent"), ["41 gateway"]);
		},
	},
	{
		name: "an-engine-is-left-while-its-pipe-answers-or-hangs-and-gone-when-it-refuses",
		run: async (m) => {
			const { ctx } = world(m);
			const asked: { socketPath: string; binary: string; agentDir: string }[] = [];
			let closed = 0;
			const answer = async (options: typeof asked[number]) => { asked.push(options); return { destroy: () => { closed++; } }; };
			deepStrictEqual(await m.commands.enginesLeft(ctx, "agent", answer), ["engine (slot a)"]);
			strictEqual(closed, 1);
			deepStrictEqual([asked[0]!.socketPath, asked[0]!.agentDir], [join(ctx.paths.run, "omo-rpc.sock"), "agent"]);
			ok(asked[0]!.binary.startsWith(ctx.paths.omoCurrent));
			deepStrictEqual(await m.commands.enginesLeft(ctx, "agent", async () => { throw new Error("ENOENT"); }), []);
			deepStrictEqual(await m.commands.enginesLeft(ctx, "agent", () => new Promise(() => {}), 1), ["engine (slot a)"]);
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/doctor.ts", anchor: "heavySlots: () => heavySlotsItem(", lines: 2 },
	{ file: "src/cli/doctor-windows.ts", anchor: "async function serviceItems(" },
	{ file: "src/cli/doctor-windows.ts", anchor: "function versionItems(" },
	{ file: "src/cli/doctor-windows.ts", anchor: "services: await serviceItems(", lines: 1 },
	{ file: "src/cli/doctor.ts", anchor: "installedVersion: () => installedVersion(ctx.packageRoot),", lines: 1 },
	{ file: "src/supervisor/commands.ts", anchor: "export async function inspectServices(" },
	{ file: "src/cli/doctor-windows.ts", anchor: "async function accountItems(" },
	{ file: "src/cli/doctor-windows.ts", anchor: "async function firewallItems(" },
	{ file: "src/cli/doctor-windows.ts", anchor: "function portsInUse(" },
	{ file: "src/cli/doctor-windows.ts", anchor: "function unusedPortItems(" },
	{ file: "src/cli/doctor-windows.ts", anchor: "function ruleItem(" },
	{ file: "src/cli/doctor.ts", anchor: "windows.unusedPorts(", lines: 1 },
	{ file: "src/cli/doctor-windows.ts", anchor: "async function engineItems(" },
	{ file: "src/cli/doctor-windows.ts", anchor: "export function windowsTargets(" },
	{ file: "src/cli/doctor-windows.ts", anchor: "export async function fixWindows(" },
	{ file: "src/cli/doctor.ts", anchor: "const broken = report.items.some(", lines: 1 },
	{ file: "src/supervisor/account.ts", anchor: "export function inspectAccount(" },
	{ file: "src/supervisor/commands.ts", anchor: "export async function inspectServices(" },
	{ file: "src/supervisor/commands.ts", anchor: "export async function reviveServices(" },
	{ file: "src/supervisor/commands.ts", anchor: "export async function leftServices(" },
	{ file: "src/supervisor/commands.ts", anchor: "export async function enginesLeft(" },
	{ file: "src/supervisor/launch.ts", anchor: "export function programOf(" },
	{ file: "src/supervisor/launch.ts", anchor: "function launch(" },
	{ file: "src/cli/rotate-main.ts", anchor: "if (isWindows(platform)) {", lines: 4 },
	{ file: "src/cli/rotate-main.ts", anchor: "const settled = async (" },
];
