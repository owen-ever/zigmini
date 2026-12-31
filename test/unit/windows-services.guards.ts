import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Cli from "../../src/cli/main.ts";
import type * as Launchd from "../../src/cli/launchd.ts";
import type * as Paths from "../../src/runtime/paths.ts";
import type * as Account from "../../src/supervisor/account.ts";
import type * as Commands from "../../src/supervisor/commands.ts";
import type * as Control from "../../src/supervisor/control.ts";
import type * as Core from "../../src/supervisor/core.ts";
import type * as Launch from "../../src/supervisor/launch.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as portFollow from "./port-follow.guards.ts";

// Improvement 700: `zigmini start`, `stop`, `restart` and `status`, the updater and the gateway restarter on Windows, and what
// zigmini leaves in and takes out of a Windows account. A fake supervisor and a fake account stand in for the system; a guard
// that reached a real one would fail on the Mac first, because its dependencies have no launchctl either.

export interface Modules {
	readonly launchd: typeof Launchd;
	readonly paths: typeof Paths;
	readonly account: typeof Account;
	readonly commands: typeof Commands;
	readonly control: typeof Control;
	readonly core: typeof Core;
	readonly launch: typeof Launch;
	readonly cli: typeof Cli;
}

export const load = async (src: string): Promise<Modules> => ({
	launchd: await import(join(src, "cli/launchd.ts")),
	paths: await import(join(src, "runtime/paths.ts")),
	account: await import(join(src, "supervisor/account.ts")),
	commands: await import(join(src, "supervisor/commands.ts")),
	control: await import(join(src, "supervisor/control.ts")),
	core: await import(join(src, "supervisor/core.ts")),
	launch: await import(join(src, "supervisor/launch.ts")),
	cli: await import(join(src, "cli/main.ts")),
});

export const HOME = "C:\\Users\\u\\.zigmini";
const BUN = "C:\\Users\\u\\.bun\\bin\\bun.exe";
const PACKAGE = "C:\\Users\\u\\.bun\\install\\global\\node_modules\\zigmini";
export const FOLDER = `${HOME}\\bin`;
/** The installed package version of the fake PC, and by default the one its supervisor wrote. */
export const VERSION = "4.1.0-beta";
const APP_DATA = "C:\\Users\\u\\AppData\\Roaming";
const MENU_ENTRY = `${APP_DATA}\\Microsoft\\Windows\\Start Menu\\Programs\\Zigmini.url`;

interface Ran { readonly command: readonly string[]; readonly cwd: string; readonly env: Readonly<Record<string, string>> }

interface AccountOptions { files?: Record<string, string>; fails?: (command: readonly string[]) => boolean; stdout?: () => string }

function fakeAccount(options: AccountOptions = {}) {
	const files = new Map(Object.entries(options.files ?? {}));
	const ran: Ran[] = [];
	const removed: string[] = [];
	const io: Account.AccountIo = {
		run: (command, cwd, env) => {
			ran.push({ command, cwd, env });
			if (options.fails?.(command)) return { code: 1, stdout: "", stderr: "refused by Windows\nmore" };
			const out = command.indexOf("--outfile");
			if (out >= 0) files.set(command[out + 1]!, "a program");
			return { code: 0, stdout: options.stdout?.() ?? "", stderr: "" };
		},
		readText: (path) => files.get(path) ?? null,
		writeText: (path, text) => { files.set(path, text); },
		exists: (path) => files.has(path),
		mkdir: () => {},
		remove: (path) => { removed.push(path); },
	};
	return { io, files, ran, removed };
}

const script = (ran: Ran) => ran.command.at(-1)!;
const compiles = (ran: readonly Ran[]) => ran.filter(({ command }) => command.includes("--compile"));

export interface World {
	deps: Launchd.LaunchdDeps;
	ctx: Launchd.LaunchdContext;
	out: string[];
	err: string[];
	requests: Control.ControlRequest[];
	launched: (readonly string[])[];
	account: ReturnType<typeof fakeAccount>;
	removedFiles: string[];
	saved: Core.ServiceRecord[];
	services: Core.ServiceStatus[];
	config: Record<string, string>;
	/** The commands an administrator was asked for. */
	elevated: (readonly string[])[];
}

const PID = 700;

/** A PC with a supervisor (`up`), without one, or with services whose supervisor is `gone`; `launch` brings one up, as the real one does. */
export function world(m: Modules, options: { rule?: "kept" | "removed"; up?: boolean; gone?: boolean; account?: AccountOptions; engines?: string[]; comesUp?: boolean; config?: string; slots?: string; left?: string[]; keepers?: { ended: number[]; left: number[] }; version?: string | null; answers?: (request: Control.ControlRequest) => unknown } = {}): World {
	const config = options.config === undefined ? {} : m.launchd.parseConfigEnv(options.config);
	// As systemContext does: config.env over the shell, at the home whose file it is.
	const env = { HOME: "C:\\Users\\u", LANG: "en_US.UTF-8", ...config, ZIGMINI_HOME: HOME };
	const ctx: Launchd.LaunchdContext = { packageRoot: PACKAGE, bunPath: BUN, paths: m.paths.runtimePaths(env, () => false), env, userHome: "C:\\Users\\u", uid: 0 };
	const account = fakeAccount(options.account);
	let supervisor: number | null = options.up ? PID : null;
	let rule = options.rule !== undefined;
	let clock = 0;
	const w: World = { ctx, account, out: [], err: [], requests: [], launched: [], removedFiles: [], saved: [], services: [], elevated: [], config, deps: undefined! };
	const spec = (name: string, config: Readonly<Record<string, string>>) => m.core.serviceSpec(name,
		name === "gateway" ? m.launchd.agentSpec(ctx, "gateway", config) : m.launchd.agentSpec(ctx, "bridge", config), BUN, config, { SystemRoot: "C:\\Windows" }, "win32");
	const run = (name: string, state: Core.ServiceStatus["state"] = "running") => {
		w.services = [...w.services.filter((service) => service.name !== name), { name, pid: state === "running" ? 1000 + name.length : null, state, oneShot: false, lastExit: null }];
	};
	if (options.up || options.gone) for (const name of ["bridge", "gateway"]) {
		run(name);
		w.saved.push({ spec: spec(name, w.config), process: null, stopped: false, lastExit: null });
	}
	const windows: Commands.WindowsDeps = {
		control: () => supervisor === null ? null : { pid: supervisor, port: 1, token: "t", protocol: 1, ...options.version === null ? {} : { version: options.version ?? VERSION } },
		alive: (pid) => pid === supervisor,
		request: async (record, request) => {
			strictEqual(record.pid, supervisor);
			if (request.action !== "status") w.requests.push(request);
			const special = options.answers?.(request);
			if (special !== undefined) return special;
			if (request.action === "stopAll") {
				w.services = w.services.map((service) => ({ ...service, pid: null, state: "stopped" }));
				supervisor = null;
			}
			return { services: w.services };
		},
		launch: (args) => {
			w.launched.push(args);
			if (options.comesUp === false) return;
			supervisor = supervisor === null ? PID : supervisor + 1;
			if (w.services.length === 0) for (const name of ["bridge", "gateway"]) {
				run(name);
				w.saved.push({ spec: spec(name, w.config), process: null, stopped: false, lastExit: null });
			}
		},
		endLeft: async () => options.left ?? [],
		endKeepers: async () => options.keepers ?? { ended: [], left: [] },
		saved: () => w.saved,
		engines: async () => options.engines ?? [],
		services: (config) => [spec("bridge", config), spec("gateway", config)],
		account: account.io,
		firewall: { platform: "win32", systemRoot: "C:\\Windows", askFile: "firewall-ask", open: () => null, alive: () => false, sleep: async () => {}, run: async (command) => {
			// Only the elevated command carries RunAs; the check needs no administrator.
			if (command.join(" ").includes("RunAs")) {
				w.elevated.push(command);
				rule = options.rule === "kept";
			}
			return { code: rule ? 0 : 1, stdout: "" };
		} },
		base: { SystemRoot: "C:\\Windows" },
	};
	const reached = (name: string) => () => { throw new Error(`reached:${name}`); };
	w.deps = {
		launchctl: reached("launchctl"), readAgent: reached("readAgent"), alive: reached("alive"), children: reached("children"), running: reached("running"), command: reached("command"), signal: reached("signal"),
		writeText: reached("writeText"), mkdir: () => {}, remove: (path) => { w.removedFiles.push(path); },
		readText: (path) => path === join(HOME, "config.env") ? options.config ?? null : null,
		health: async () => ({ status: 200, omo: "ready", voice: "off" }),
		sleep: async (ms) => { clock += ms; }, now: () => clock,
		out: (text) => { w.out.push(text); }, err: (text) => { w.err.push(text); },
		windows: async () => windows,
	};
	return w;
}

export const sent = (w: World) => w.requests.map((request) => `${request.action} ${"name" in request ? request.name : "spec" in request ? request.spec.name : ""}`.trim());

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the-command-files-name-bun-and-the-package-from-their-own-folder-and-survive-their-removal",
		run: ({ account }) => {
			const files = Object.fromEntries(account.commandFiles({ home: HOME, bunPath: BUN, packageRoot: PACKAGE }).map((file) => [file.name, file.text]));
			strictEqual(files["zigmini.cmd"], '@(goto) 2>nul & "%~dp0..\\..\\.bun\\bin\\bun.exe" "%~dp0..\\..\\.bun\\install\\global\\node_modules\\zigmini\\src\\cli\\main.ts" %*\r\n');
			strictEqual(files.zigmini, '#!/bin/sh\nhere=$(cd "$(dirname "$0")" && pwd)\nexec "$here/../../.bun/bin/bun.exe" "$here/../../.bun/install/global/node_modules/zigmini/src/cli/main.ts" "$@"\n');
			// The user's own name never appears, so Korean letters in it are fine; the same letters below it or on another drive are not.
			const korean = account.commandFiles({ home: "C:\\Users\\홍길동\\.zigmini", bunPath: "C:\\Users\\홍길동\\.bun\\bin\\bun.exe", packageRoot: "C:\\Users\\홍길동\\p" });
			ok(korean.every((file) => /^[\x00-\x7f]*$/.test(file.text)));
			throws(() => account.commandFiles({ home: HOME, bunPath: "D:\\도구\\bun.exe", packageRoot: PACKAGE }), account.AccountError);
			const other = Object.fromEntries(account.commandFiles({ home: HOME, bunPath: "D:\\100%\\$x\\bun.exe", packageRoot: PACKAGE }).map((file) => [file.name, file.text]));
			ok(other["zigmini.cmd"]!.includes('& "D:\\100%%\\$x\\bun.exe" "%~dp0'), other["zigmini.cmd"]!);
			ok(other.zigmini!.includes('exec "D:/100%/\\$x/bun.exe" "$here/'), other.zigmini!);
		},
	},
	{
		name: "the-command-is-written-anew-and-its-folder-leads-the-path-through-values-not-script-text",
		run: ({ account }) => {
			const { io, files, ran } = fakeAccount({ files: { [`${FOLDER}\\zigmini.cmd`]: "old" } });
			strictEqual(account.installCommand(io, { home: HOME, bunPath: BUN, packageRoot: PACKAGE }), FOLDER);
			ok(files.get(`${FOLDER}\\zigmini.cmd`)!.startsWith("@(goto)") && files.has(`${FOLDER}\\zigmini`));
			deepStrictEqual(ran.map(({ cwd, env }) => [cwd, env]), [[HOME, { ZGW_ACCOUNT_FOLDER: FOLDER, ZGW_ACCOUNT_ADD: "1" }]]);
			ok(!script(ran[0]!).includes("Users") && !script(ran[0]!).includes('"'), script(ran[0]!));
			ok(script(ran[0]!).includes("DoNotExpandEnvironmentNames"));
			throws(() => account.installCommand(fakeAccount({ fails: () => true }).io, { home: HOME, bunPath: BUN, packageRoot: PACKAGE }),
				(error: unknown) => error instanceof account.AccountError && error.message.includes("refused by Windows") && !error.message.includes("more"));
		},
	},
	{
		name: "the-sign-in-program-is-built-once-and-again-only-for-another-settings-shape",
		run: ({ account }) => {
			const install = { home: HOME, bunPath: BUN, packageRoot: PACKAGE };
			const settings = { args: [BUN, "main.ts", "start"], cwd: HOME, env: { ZIGMINI_HOME: HOME }, log: `${HOME}\\logs\\l.log` };
			const { io, files, ran } = fakeAccount();
			account.installLoginStart(io, install, "com.zigmini", settings);
			const [build] = compiles(ran);
			deepStrictEqual(build!.command, [BUN, "build", "--compile", "--windows-hide-console", `${PACKAGE}\\src\\supervisor\\login.ts`, "--outfile", `${FOLDER}\\zigmini-login.exe`]);
			deepStrictEqual(JSON.parse(files.get(`${FOLDER}\\zigmini-login.json`)!), { version: 1, ...settings });
			deepStrictEqual(ran.at(-1)!.env, { ZGW_ACCOUNT_NAME: "com.zigmini", ZGW_ACCOUNT_STARTER: `${FOLDER}\\zigmini-login.exe` });
			account.installLoginStart(io, install, "com.zigmini", { ...settings, args: [BUN, "main.ts", "start", "x"] });
			strictEqual(compiles(ran).length, 1);
			ok(files.get(`${FOLDER}\\zigmini-login.json`)!.includes('"x"'));
			for (const text of ['{"version":2}', "not json", "null"]) {
				files.set(`${FOLDER}\\zigmini-login.json`, text);
				const before = compiles(ran).length;
				account.installLoginStart(io, install, "com.zigmini", settings);
				strictEqual(compiles(ran).length, before + 1, text);
			}
			const refused = fakeAccount({ fails: (command) => command.includes("--compile") });
			throws(() => account.installLoginStart(refused.io, install, "com.zigmini", settings), (error: unknown) => error instanceof account.AccountError && error.message.endsWith(": more"));
			strictEqual(refused.files.has(`${FOLDER}\\zigmini-login.json`), false);
		},
	},
	{
		name: "the-removal-tries-every-step-and-reports-the-ones-that-failed",
		run: ({ account }) => {
			const clean = fakeAccount();
			deepStrictEqual(account.removeAccount(clean.io, HOME, "com.zigmini", APP_DATA), []);
			deepStrictEqual(clean.ran.map(({ env }) => env), [{ ZGW_ACCOUNT_NAME: "com.zigmini" }, { ZGW_ACCOUNT_FOLDER: FOLDER, ZGW_ACCOUNT_ADD: "0" }]);
			deepStrictEqual(clean.removed, [MENU_ENTRY, FOLDER]);
			const refused = fakeAccount({ fails: () => true });
			strictEqual(account.removeAccount(refused.io, HOME, "com.zigmini", APP_DATA).length, 2);
			deepStrictEqual(refused.removed, [MENU_ENTRY, FOLDER]);
		},
	},
	{
		name: "start-brings-the-supervisor-up-and-leaves-running-services-alone",
		run: async (m) => {
			const first = world(m, { config: "ZGW_X=1\n" });
			strictEqual(await m.launchd.startCommand(first.deps, first.ctx, "win32"), 0);
			deepStrictEqual([first.launched, first.requests, first.err], [[[]], [], []]);
			ok(first.account.files.has(`${FOLDER}\\zigmini.cmd`) && first.account.files.has(`${FOLDER}\\zigmini-login.json`));
			const login = JSON.parse(first.account.files.get(`${FOLDER}\\zigmini-login.json`)!) as Account.LoginSettings;
			strictEqual(login.args.at(-1), "start");
			strictEqual(first.account.files.get(MENU_ENTRY), "[InternetShortcut]\r\nURL=http://127.0.0.1:8700/\r\n");
			deepStrictEqual([login.env.ZIGMINI_HOME, "PATH" in login.env, "ZGW_X" in login.env], [HOME, false, false]);
			ok(first.out.join("").includes("Ready:"), first.out.join(""));
			strictEqual(await m.launchd.startCommand(first.deps, first.ctx, "win32"), 0);
			deepStrictEqual([first.launched.length, first.requests], [1, []]);
		},
	},
	{
		name: "start-restarts-only-what-the-settings-changed-and-the-app-port-is-not-the-bridges-concern",
		run: async (m) => {
			for (const [config, want] of [["ZGW_X=1\n", ["restart bridge", "restart gateway"]], ["ZGW_LAN_PORT=9\nZGW_LAN_HOST=0.0.0.0\n", ["restart gateway"]], ["TOKEN=1\n", ["restart bridge", "restart gateway"]]] as const) {
				const w = world(m, { up: true });
				const { deps } = w;
				const changed = { ...deps, readText: (path: string) => path === join(HOME, "config.env") ? config : null };
				strictEqual(await m.launchd.startCommand(changed, w.ctx, "win32"), 0);
				deepStrictEqual(sent(w), [...want], config);
				ok(w.requests.every((request) => request.action === "restart" && request.spec !== undefined));
			}
			// What the starting shell had is not a setting.
			const spec = (env: Record<string, string>): Core.ServiceSpec => ({ name: "gateway", args: ["a"], workingDirectory: HOME, log: "l", env });
			strictEqual(m.commands.sameService(spec({ ZGW_PORT: "1", TERM: "x" }), spec({ TERM: "y", ZGW_PORT: "1" }), {}), true);
			strictEqual(m.commands.sameService(spec({ ZGW_PORT: "1" }), { ...spec({ ZGW_PORT: "1" }), args: ["b"] }, {}), false);
		},
	},
	{
		name: "start-starts-a-stopped-service-and-reports-a-supervisor-that-never-answers",
		run: async (m) => {
			const w = world(m, { up: true });
			w.services = w.services.map((service) => service.name === "bridge" ? { ...service, pid: null, state: "stopped" } : service);
			strictEqual(await m.launchd.startCommand(w.deps, w.ctx, "win32"), 0);
			deepStrictEqual(sent(w), ["start bridge"]);
			const silent = world(m, { comesUp: false });
			strictEqual(await m.launchd.startCommand(silent.deps, silent.ctx, "win32"), 1);
			ok(silent.err.length === 1 && silent.err[0]!.includes("supervisor.log"), silent.err.join(""));
			strictEqual(silent.deps.now() >= m.commands.SUPERVISOR_WAIT_MS, true);
			const refused = world(m, { up: true, answers: (request) => { if (request.action === "restart") throw new Error("supervisor_request_500"); return undefined; } });
			const changed = { ...refused.deps, readText: (path: string) => path === join(HOME, "config.env") ? "ZGW_X=1\n" : null };
			strictEqual(await m.launchd.startCommand(changed, refused.ctx, "win32"), 1);
			ok(refused.err.join("").includes("supervisor_request_500"));
		},
	},
	{
		name: "a-slow-first-engine-start-is-no-reason-to-advise-a-new-install-before-a-minute",
		run: async (m) => {
			const said = async (platform: string, seconds: number) => {
				const w = world(m, { up: true });
				const ready = () => w.deps.now() >= seconds * 1000;
				const deps = { ...w.deps, health: async () => ({ status: 200, omo: ready() ? "ready" : "disconnected", voice: null }), readText: () => null };
				strictEqual(await m.launchd.waitReady(deps, w.ctx, platform), true);
				return w.out.join("");
			};
			const hint = "--engine-only";
			ok(!(await said("win32", 55)).includes(hint));
			ok((await said("win32", 85)).includes(hint));
			ok((await said("darwin", 25)).includes(hint), "a Mac keeps its 10 seconds");
			const silent = world(m, { up: true });
			await m.launchd.waitReady({ ...silent.deps, health: async () => silent.deps.now() >= 15_000 ? { status: 200, omo: "ready", voice: null } : null, readText: () => null }, silent.ctx, "win32");
			ok(silent.out.join("").includes("gateway last log line") && !silent.out.join("").includes("launchd"), silent.out.join(""));
		},
	},
	{
		name: "a-refused-account-setting-is-said-and-the-services-still-start",
		run: async (m) => {
			const w = world(m);
			const io = fakeAccount({ fails: () => true }).io;
			const windows = await w.deps.windows!(w.ctx);
			strictEqual(await m.launchd.startCommand({ ...w.deps, windows: async () => ({ ...windows, account: io }) }, w.ctx, "win32"), 0);
			deepStrictEqual([w.launched.length, w.err.length], [1, 2]);
			ok(w.err.join("").includes("sign in"), w.err.join(""));
		},
	},
	{
		name: "stop-ends-every-service-also-those-of-a-dead-supervisor-and-keeps-the-sign-in-start",
		run: async (m) => {
			const w = world(m, { up: true });
			strictEqual(await m.launchd.stopCommand(w.deps, w.ctx, false, "win32"), 0);
			deepStrictEqual([sent(w), w.out, w.account.ran, w.removedFiles], [["stopAll"], ["Stopped: bridge\n", "Stopped: gateway\n"], [], []]);
			const left = world(m, { left: ["gateway"] });
			strictEqual(await m.launchd.stopCommand(left.deps, left.ctx, false, "win32"), 0);
			deepStrictEqual([left.out, left.launched], [["Stopped: gateway\n"], []]);
			const nothing = world(m);
			strictEqual(await m.launchd.stopCommand(nothing.deps, nothing.ctx, false, "win32"), 0);
			deepStrictEqual(nothing.out, ["Nothing was running.\n"]);
		},
	},
	{
		name: "stop-ends-the-command-keepers-also-without-a-supervisor-and-names-one-that-stays",
		run: async (m) => {
			for (const up of [true, false]) {
				const w = world(m, { up, keepers: { ended: [41], left: [] } });
				strictEqual(await m.launchd.stopCommand(w.deps, w.ctx, false, "win32"), 0);
				deepStrictEqual(w.out, [...up ? ["Stopped: bridge\n", "Stopped: gateway\n"] : [], "Stopped: command-keeper\n"]);
				const stuck = world(m, { up, keepers: { ended: [], left: [42] } });
				strictEqual(await m.launchd.stopCommand(stuck.deps, stuck.ctx, true, "win32"), 1);
				ok(stuck.err.join("").includes("command-keeper pid 42"), stuck.err.join(""));
				deepStrictEqual([stuck.account.removed, stuck.removedFiles], [[], []]);
			}
		},
	},
	{
		name: "uninstall-takes-the-account-back-but-not-while-a-service-still-runs",
		run: async (m) => {
			const w = world(m, { up: true });
			strictEqual(await m.launchd.stopCommand(w.deps, w.ctx, true, "win32"), 0);
			deepStrictEqual(w.account.removed, [MENU_ENTRY, FOLDER]);
			deepStrictEqual(w.removedFiles.map((path) => path.split(/[\\/]/).at(-1)).sort(), ["runtime-slots.json", "supervisor-services.json", "supervisor.json", "supervisor.lock"]);
			deepStrictEqual(w.elevated, []);
			const stuck = world(m, { up: true, answers: (request) => request.action === "stopAll" ? { services: [{ name: "gateway", pid: 5, state: "running", oneShot: false, lastExit: null }] } : undefined });
			strictEqual(await m.launchd.stopCommand(stuck.deps, stuck.ctx, true, "win32"), 1);
			deepStrictEqual([stuck.account.removed, stuck.removedFiles], [[], []]);
			ok(stuck.err.join("").includes("gateway pid 5"));
			const refused = world(m, { up: true, account: { fails: () => true } });
			strictEqual(await m.launchd.stopCommand(refused.deps, refused.ctx, true, "win32"), 1);
			ok(refused.err.join("").includes("refused by Windows") && !refused.out.join("").includes("Removed"), refused.out.join(""));
		},
	},
	{
		name: "uninstall-asks-an-administrator-only-for-a-firewall-rule-that-is-there-and-a-refusal-is-no-failure",
		run: async (m) => {
			const stopped = world(m, { up: true, rule: "removed" });
			strictEqual(await m.launchd.stopCommand(stopped.deps, stopped.ctx, false, "win32"), 0);
			deepStrictEqual(stopped.elevated, []);
			const removed = world(m, { up: true, rule: "removed" });
			strictEqual(await m.launchd.stopCommand(removed.deps, removed.ctx, true, "win32"), 0);
			strictEqual(removed.elevated.length, 1);
			ok(removed.out.join("").includes("administrator") && removed.err.length === 0, removed.err.join(""));
			const kept = world(m, { up: true, rule: "kept" });
			strictEqual(await m.launchd.stopCommand(kept.deps, kept.ctx, true, "win32"), 0);
			ok(kept.err.join("").includes(": netsh advfirewall firewall delete rule name=zigmini-phone; netsh advfirewall firewall delete rule name=zigmini-phone-public\n"), kept.err.join(""));
			deepStrictEqual(kept.account.removed, [MENU_ENTRY, FOLDER]);
		},
	},
	{
		name: "uninstall-waits-for-the-answer-to-an-approval-window-that-is-open-because-a-later-yes-would-bring-the-rules-back",
		run: async (m) => {
			const folder = mkdtempSync(join(tmpdir(), "zgw-win-uninstall-")), askFile = join(folder, "firewall-ask");
			try {
				// An empty note: a window is just being opened.
				writeFileSync(askFile, "");
				const w = world(m, { up: true, rule: "removed" }), windows = await w.deps.windows!(w.ctx);
				const removedBefore: number[] = [];
				const sleep = async () => {
					removedBefore.push(w.elevated.length);
					rmSync(askFile);
				};
				strictEqual(await m.launchd.stopCommand({ ...w.deps, windows: async () => ({ ...windows, firewall: { ...windows.firewall, askFile, sleep } }) }, w.ctx, true, "win32"), 0);
				deepStrictEqual([removedBefore, w.elevated.length], [[0], 1]);
				const said = w.out.join("");
				ok(said.indexOf("Answer that window first") >= 0 && said.indexOf("Answer that window first") < said.indexOf("to remove the firewall rule"), said);
			} finally {
				rmSync(folder, { recursive: true, force: true });
			}
			const none = world(m, { up: true, rule: "removed" });
			strictEqual(await m.launchd.stopCommand(none.deps, none.ctx, true, "win32"), 0);
			ok(!none.out.join("").includes("Answer that window first"));
		},
	},
	{
		name: "restart-asks-for-the-named-services-and-needs-a-running-supervisor",
		run: async (m) => {
			for (const [target, want] of [["gateway", ["restart gateway"]], ["bridge", ["restart bridge"]], [undefined, ["restart bridge", "restart gateway"]]] as const) {
				const w = world(m, { up: true });
				strictEqual(await m.launchd.restartCommand(w.deps, w.ctx, target, "win32"), 0);
				deepStrictEqual(sent(w), [...want]);
				// Unchanged settings: as it was saved, like `launchctl kickstart -k`.
				ok(w.requests.every((request) => !("spec" in request)));
			}
			const down = world(m);
			strictEqual(await m.launchd.restartCommand(down.deps, down.ctx, "gateway", "win32"), 1);
			deepStrictEqual(down.launched, []);
			ok(down.err.length === 1 && down.err[0]!.includes("zigmini start"), down.err.join(""));
			const failing = world(m, { up: true, answers: (asked) => { if (asked.action === "restart") throw new Error("no"); return undefined; } });
			strictEqual(await m.launchd.restartCommand(failing.deps, failing.ctx, undefined, "win32"), 1);
			deepStrictEqual([sent(failing), failing.out], [["restart bridge"], []]);
		},
	},
	{
		name: "840-restart-hands-a-changed-service-its-new-settings-and-leaves-the-other-alone",
		run: async (m) => {
			const CONFIG = join(HOME, "config.env");
			/** `was` is what the services were started with, `now` what the file says at the restart. */
			const restart = async (was: string, now: string, target?: "gateway" | "bridge", webPort = 8700) => {
				const w = world(m, { up: true, config: was });
				const ctx = { ...w.ctx, paths: { ...w.ctx.paths, ports: { ...w.ctx.paths.ports, web: webPort } } };
				const code = await m.launchd.restartCommand({ ...w.deps, readText: (path) => path === CONFIG ? now : null }, ctx, target, "win32");
				const specs = w.requests.map((request) => request.action === "restart" ? [request.name, request.spec?.env.ZGW_X] : [request.action]);
				return { code, specs, requests: w.requests, menu: w.account.files.get(MENU_ENTRY), err: w.err.join("") };
			};
			deepStrictEqual((await restart("", "ZGW_X=1\n")).specs, [["bridge", "1"], ["gateway", "1"]]);
			deepStrictEqual((await restart("ZGW_X=1\n", "ZGW_X=2\n", "gateway")).specs, [["gateway", "2"]]);
			deepStrictEqual((await restart("ZGW_X=1\n", "ZGW_X=2\n", "bridge")).specs, [["bridge", "2"]]);
			// A line that was taken out goes as well.
			const removed = await restart("ZGW_X=1\n", "");
			deepStrictEqual(removed.requests.map((request) => request.action === "restart" && request.spec !== undefined && !("ZGW_X" in request.spec.env)), [true, true]);
			// The app port is no reason to restart a bridge, but one that restarts anyway gets it.
			const appPort = await restart("", "ZGW_LAN_PORT=9\n", "bridge");
			deepStrictEqual(appPort.requests.map((request) => request.action === "restart" && request.spec?.env.ZGW_LAN_PORT), ["9"]);
			// The Start menu opens the port the gateway now has.
			ok((await restart("", "ZGW_X=1\n", "gateway", 18900)).menu?.includes("http://127.0.0.1:18900/"));
			deepStrictEqual([(await restart("", "ZGW_X=1\n", "bridge")).menu, (await restart("ZGW_X=1\n", "ZGW_X=1\n")).menu], [undefined, undefined]);
			const broken = await restart("", "ZGW_X=1\nbroken\n");
			deepStrictEqual([broken.code, broken.specs, broken.err.includes("config.env 2")], [1, [], true]);
		},
	},
	{
		name: "838-the-sign-in-start-keeps-the-shells-settings-and-none-of-config-env",
		run: async (m) => {
			// It reads the file again at every sign-in, so a copy would bring a line back that was taken out since.
			const w = world(m, { config: "ZGW_PORT=18700\nZGW_LAN_PORT=18701\nZIGMINI_HOME=C:\\other\n" });
			const ctx = { ...w.ctx, paths: { ...w.ctx.paths, ports: { ...w.ctx.paths.ports, web: 18700, app: 18701, stt: 18783 } } };
			strictEqual(await m.commands.loginStep(w.deps, ctx), 0);
			const { env } = JSON.parse(w.account.files.get(`${FOLDER}\\zigmini-login.json`)!) as Account.LoginSettings;
			deepStrictEqual([env.ZGW_PORT, env.ZGW_LAN_PORT, env.ZGW_STT_PORT, env.ZIGMINI_HOME], [undefined, undefined, "18783", HOME]);
			strictEqual(await m.commands.loginStep(world(m, { account: { fails: () => true } }).deps, w.ctx), 1);
		},
	},
	{
		name: "status-needs-both-services-and-the-health",
		run: async (m) => {
			const w = world(m, { up: true });
			strictEqual(await m.launchd.statusCommand(w.deps, w.ctx, "win32"), 0);
			ok(w.out[0]!.startsWith("gateway: running (pid ") && w.out[1]!.startsWith("bridge: running (pid ") && w.out[2]!.includes("omo=ready"), w.out.join(""));
			w.services = w.services.filter((service) => service.name === "gateway");
			strictEqual(await m.launchd.statusCommand(w.deps, w.ctx, "win32"), 1);
			const down = world(m);
			strictEqual(await m.launchd.statusCommand(down.deps, down.ctx, "win32"), 1);
			deepStrictEqual([down.launched, down.requests], [[], []]);
		},
	},
	{
		name: "status-tells-services-that-run-without-their-supervisor-from-stopped-ones",
		run: async (m) => {
			const w = world(m, { up: true });
			w.saved = w.saved.map((record) => ({ ...record, process: { pid: 4242, started: "t" } }));
			const windows = await w.deps.windows!(w.ctx);
			const said = async (alive: (pid: number) => boolean) => {
				w.out.length = 0;
				strictEqual(await m.launchd.statusCommand({ ...w.deps, windows: async () => ({ ...windows, control: () => null, alive }) }, w.ctx, "win32"), 1);
				return w.out.join("");
			};
			const orphaned = await said((pid) => pid === 4242);
			ok(orphaned.includes("doctor --fix") && !orphaned.includes("not running (last"), orphaned);
			const stopped = await said(() => false);
			ok(!stopped.includes("doctor --fix") && stopped.includes("gateway: not running"), stopped);
		},
	},
	{
		name: "the-jobs-run-once-beside-the-services-and-never-bring-a-supervisor-up",
		run: async (m) => {
			for (const [run, name, arg] of [[m.launchd.launchUpdater, "updater", m.launchd.UPDATER_COMMAND], [m.launchd.launchGatewayRestart, "restarter", m.launchd.GATEWAY_RESTART_ARG]] as const) {
				const w = world(m, { up: true });
				strictEqual(await run(w.deps, w.ctx, "win32"), null);
				const [request] = w.requests;
				ok(request?.action === "runOnce" && request.spec.name === name && request.spec.args.at(-1) === arg && request.spec.oneShot === true, JSON.stringify(request));
				const down = world(m);
				ok((await run(down.deps, down.ctx, "win32"))!.includes("zigmini start"));
				deepStrictEqual(down.launched, []);
				const broken = world(m, { up: true, config: "" });
				strictEqual(typeof await run({ ...broken.deps, readText: () => "no equals sign" }, broken.ctx, "win32"), "string");
				deepStrictEqual(broken.requests, []);
			}
		},
	},
	{
		name: "bug-835-the-supervisor-or-the-saved-services-tell-whether-the-update-helper-runs",
		run: async (m) => {
			const ask = (w: World, over: Partial<Commands.WindowsDeps> = {}) =>
				m.launchd.updaterJob({ ...w.deps, windows: async (ctx) => ({ ...await w.deps.windows!(ctx), ...over }) }, w.ctx, "npm", "win32");
			const w = world(m, { up: true });
			strictEqual(await ask(w), "stopped");
			const services = w.services;
			for (const [state, pid, job] of [["running", 4242, "running"], ["waiting", null, "running"], ["ended", null, "stopped"]] as const) {
				w.services = [...services, { name: "updater", pid, state, oneShot: true, lastExit: null }];
				strictEqual(await ask(w), job, state);
			}
			// Another version's supervisor refuses the request; one that hangs or hands its services over gives no answer.
			strictEqual(await ask(w, { request: async () => { throw new m.control.SupervisorRequestError(409, "protocol_version"); } }), "unknown");
			const silent = { request: async () => { throw new Error("timeout"); } };
			const saved = (pid: number | null): Partial<Commands.WindowsDeps> => ({ saved: () => [...w.saved, { spec: { ...w.saved[0]!.spec, name: "updater" },
				process: pid === null ? null : { pid, started: "t" }, stopped: false, lastExit: null }] });
			const alive = (...pids: number[]) => ({ alive: (pid: number) => pids.includes(pid) });
			strictEqual(await ask(w, silent), "unknown");
			strictEqual(await ask(w, { ...silent, ...saved(null) }), "unknown");
			strictEqual(await ask(w, { ...silent, ...saved(4242), ...alive(PID, 4242) }), "running");
			strictEqual(await ask(w, { ...silent, ...saved(4242), ...alive(PID) }), "unknown");
			// The supervisor is gone; the job outlives it.
			strictEqual(await ask(w, { ...saved(4242), ...alive(4242) }), "running");
			strictEqual(await ask(w, { ...saved(4242), ...alive() }), "stopped");
			strictEqual(await ask(w, { ...saved(4242), ...alive(4242), control: () => null }), "running");
			strictEqual(await ask(world(m)), "stopped");
			strictEqual(await ask(world(m), { saved: () => { throw new Error("supervisor_store_invalid"); } }), "unknown");
			deepStrictEqual([w.requests, w.launched], [[], []]);
		},
	},
	{
		name: "the-restarter-restarts-the-gateway-alone-with-the-settings-read-again",
		run: async (m) => {
			const w = world(m, { up: true, config: "ZGW_LAN_PORT=9\n" });
			strictEqual(await m.launchd.restartGatewayJob(w.deps, w.ctx, "win32"), 0);
			const [request] = w.requests;
			ok(w.requests.length === 1 && request?.action === "restart" && request.name === "gateway" && request.spec?.env.ZGW_LAN_PORT === "9", JSON.stringify(request));
			deepStrictEqual(w.err, []);
			const failing = world(m, { up: true, answers: (asked) => { if (asked.action === "restart") throw new Error("no"); return undefined; } });
			strictEqual(await m.launchd.restartGatewayJob(failing.deps, failing.ctx, "win32"), 1);
			deepStrictEqual(failing.err, ["no\n"]);
		},
	},
	{
		name: "a-slot-bridge-replaces-a-stopped-one-of-its-name-and-goes-away-without-the-other",
		run: async (m) => {
			const slot = { slot: "b", state: "starting", port: 4, version: "2.0.0", snapshot: "C:\\g\\2", engine: "e2", since: "" } as const;
			const w = world(m, { up: true });
			strictEqual(await m.commands.startSlot(w.deps, w.ctx, slot, {}), null);
			deepStrictEqual(sent(w), ["start bridge-b"]);
			const [request] = w.requests;
			ok(request?.action === "start" && request.spec.env.ZGW_OMO_PORT === "4" && request.spec.env.ZGW_RUNTIME_ENGINE === "e2" && request.spec.env.SystemRoot === "C:\\Windows");
			w.services = [...w.services, { name: "bridge-b", pid: null, state: "ended", oneShot: false, lastExit: null }];
			strictEqual(await m.commands.startSlot(w.deps, w.ctx, slot, {}), null);
			strictEqual(await m.commands.removeSlot(w.deps, w.ctx, "a"), null);
			deepStrictEqual(sent(w).slice(1), ["remove bridge-b", "start bridge-b", "remove bridge"]);
			w.services = w.services.filter((service) => service.name !== "bridge-b");
			strictEqual(await m.commands.removeSlot(w.deps, w.ctx, "b"), null);
			strictEqual(w.requests.length, 4);
		},
	},
	{
		name: "the-update-helper-starts-a-dead-supervisor-and-hands-its-services-to-the-new-version",
		run: async (m) => {
			const w = world(m);
			strictEqual(await m.commands.restartService(w.deps, w.ctx, "gateway"), null);
			deepStrictEqual([w.launched, sent(w)], [[[]], ["restart gateway"]]);
			strictEqual(await m.commands.stopService(w.deps, w.ctx, "bridge"), null);
			strictEqual(sent(w).at(-1), "stop bridge");
			strictEqual(await m.commands.renewSupervisor(w.deps, w.ctx), null);
			deepStrictEqual(w.launched.at(-1), ["--take-over"]);
			// The old one still answers: that is no takeover.
			const stuck = world(m, { up: true, comesUp: false });
			ok((await m.commands.renewSupervisor(stuck.deps, stuck.ctx))!.includes("supervisor.log"));
			const failing = world(m, { up: true, answers: (asked) => { if (asked.action === "restart") throw new Error("no"); return undefined; } });
			strictEqual(await m.commands.restartService(failing.deps, failing.ctx, "gateway"), "no");
		},
	},
	{
		name: "a-refusal-of-the-supervisor-is-an-error-and-a-dead-address-is-no-supervisor",
		run: async (m) => {
			const refusing = world(m, { up: true, answers: () => { throw new m.control.SupervisorRequestError(409, "protocol_version"); } });
			await rejects(m.commands.reportServices(refusing.deps, refusing.ctx), m.control.SupervisorRequestError);
			strictEqual(await m.commands.renewSupervisor(refusing.deps, refusing.ctx), "supervisor_request_409_protocol_version");
			const dead = world(m, { up: true, answers: () => { throw new TypeError("connection refused"); } });
			strictEqual(await m.commands.reportServices(dead.deps, dead.ctx), false);
			strictEqual(await m.launchd.restartCommand(dead.deps, dead.ctx, "gateway", "win32"), 1);
			ok(dead.err.join("").includes("zigmini start"), dead.err.join(""));
			// The number of a supervisor that is gone may be another program's by now: nothing asks its port.
			const gone = world(m, { up: true });
			const windows = await gone.deps.windows!(gone.ctx);
			const asked: string[] = [];
			const reused = { ...windows, alive: () => false, request: async (_record: Control.ControlRecord, request: Control.ControlRequest) => { asked.push(request.action); return { services: [] }; } };
			strictEqual(await m.commands.reportServices({ ...gone.deps, windows: async () => reused }, gone.ctx), false);
			deepStrictEqual(asked, []);
			await rejects(m.commands.reportServices({ ...dead.deps, windows: undefined }, dead.ctx), /windows_dependencies_missing/);
		},
	},
	{
		name: "a-service-gets-the-systems-variables-but-no-session-settings",
		run: ({ launch }) => {
			deepStrictEqual(launch.serviceBase({ SystemRoot: "C:\\Windows", ZGW_PORT: "1", zigmini_home: "x", SENPI_A: "1", OMO_B: "1", PI_C: "1", PICTURES: "p", Path: "P" }),
				{ SystemRoot: "C:\\Windows", PICTURES: "p", Path: "P" });
			strictEqual(launch.commandLine(["C:\\Program Files\\bun.exe", "a.ts"]), '"C:\\Program Files\\bun.exe" "a.ts"');
		},
	},
	{
		name: "the-install-root-of-bun-is-read-from-a-windows-path-only-on-windows",
		run: ({ launchd }) => {
			strictEqual(launchd.bunInstallRoot("D:\\b\\install\\global\\node_modules\\zigmini", BUN, {}, "win32"), "D:\\b");
			strictEqual(launchd.bunInstallRoot("D:/b/install/global/node_modules/zigmini", BUN, {}, "win32"), "D:/b");
			strictEqual(launchd.bunInstallRoot("/b/install/global/node_modules/zigmini", "/x/bin/bun", {}, "darwin"), "/b");
			strictEqual(launchd.bunInstallRoot("/b\\install\\global\\node_modules\\zigmini", "/x/bin/bun", {}, "darwin"), "/x");
		},
	},
	...borrowed(portFollow, (own: Modules) => own, "842 on Windows restart and start move the saved port too, and the gateway restarts with the bridge"),
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/supervisor/account.ts", anchor: "export function commandFiles(" },
	{ file: "src/supervisor/account.ts", anchor: "export function installCommand(" },
	{ file: "src/supervisor/account.ts", anchor: "export function installLoginStart(" },
	{ file: "src/supervisor/account.ts", anchor: "export function removeAccount(" },
	{ file: "src/supervisor/commands.ts", anchor: "async function connect(" },
	{ file: "src/supervisor/commands.ts", anchor: "async function bringUp(" },
	{ file: "src/supervisor/commands.ts", anchor: "export async function loginStep(" },
	{ file: "src/supervisor/commands.ts", anchor: "export function sameService(" },
	{ file: "src/supervisor/commands.ts", anchor: "export async function startServices(" },
	{ file: "src/supervisor/commands.ts", anchor: "export async function stopServices(" },
	{ file: "src/supervisor/commands.ts", anchor: "export async function restartServices(" },
	{ file: "src/supervisor/commands.ts", anchor: "export async function reportServices(" },
	{ file: "src/supervisor/commands.ts", anchor: "async function withSupervisor(" },
	{ file: "src/supervisor/commands.ts", anchor: "export async function jobState(" },
	{ file: "src/supervisor/commands.ts", anchor: "export async function startSlot(" },
	{ file: "src/supervisor/commands.ts", anchor: "export async function removeSlot(" },
	{ file: "src/supervisor/commands.ts", anchor: "export async function renewSupervisor(" },
	{ file: "src/supervisor/launch.ts", anchor: "export function serviceBase(", lines: 2 },
	{ file: "src/cli/launchd.ts", anchor: "const repairAfter =", lines: 1 },
];
