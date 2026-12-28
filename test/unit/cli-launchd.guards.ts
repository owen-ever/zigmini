import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import type * as LaunchdModule from "../../src/cli/launchd.ts";
import type * as MainModule from "../../src/cli/main.ts";
import { type Env, runtimePaths } from "../../src/runtime/paths.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as portFollow from "./port-follow.guards.ts";
import * as windowsServices from "./windows-services.guards.ts";
import { join } from "node:path";
import { message } from "../../src/cli/messages.ts";

// Mutation guard tests for plan Todo 9 (src/cli/launchd.ts, the command dispatch in src/cli/main.ts). They take the
// modules as parameters so the mutation run can execute them against a mutated copy of src/. node:assert keeps a killed
// mutant from failing the test. launchctl, the plist files, the health URL and the clock are an in-memory fake.

export interface Modules { readonly launchd: typeof LaunchdModule; readonly main: typeof MainModule }
type Ctx = LaunchdModule.LaunchdContext;
type Health = LaunchdModule.HealthSummary;

export const PKG = "/b/install/global/node_modules/zigmini";
export const QA_ENV: Env = {
	LANG: "ko_KR.UTF-8",
	HOME: "/u", ZIGMINI_HOME: "/z", ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-9",
	ZGW_PORT: "18180", ZGW_OMO_PORT: "18182", ZGW_STT_PORT: "18183", ZGW_TTS_PORT: "18184",
};
export const LAUNCH_AGENTS = "/u/Library/LaunchAgents";
export const GATEWAY_PLIST = `${LAUNCH_AGENTS}/com.zigmini.qa-9.gateway.plist`;
export const BRIDGE_PLIST = `${LAUNCH_AGENTS}/com.zigmini.qa-9.bridge.plist`;
export const READY: Health = { status: 200, omo: "ready", voice: "off" };

export function context(env: Env = QA_ENV, packageRoot = PKG): Ctx {
	return { packageRoot, bunPath: "/b/bin/bun", paths: runtimePaths(env, () => false), env, userHome: "/u", uid: 501 };
}

/** The plist install.sh writes today (the old launch method): bash running the checkout's start.sh. */
export function legacyPlist(root: string, label = "com.zigmini.qa-9.gateway"): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>${label}</string>
	<key>ProgramArguments</key>
	<array>
		<string>/bin/bash</string>
		<string>${root}/start.sh</string>
	</array>
	<key>RunAtLoad</key>
	<true/>
</dict>
</plist>
`;
}

function unescape(text: string): string {
	return text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&amp;", "&");
}

export interface FakeOptions {
	readonly files?: Record<string, string>;
	readonly loaded?: Record<string, number | null>;
	readonly health?: (call: number, now: number) => Health | null;
	readonly bootstrapFailures?: number;
	readonly stubbornPids?: boolean;
	/** Processes that survive SIGKILL too (Todo 52). */
	readonly unkillable?: boolean;
	/** Every kickstart fails (work 63902443). */
	readonly kickstartFails?: boolean;
	/** Labels launchd registered from another plist than this user's own one (another HOME ran the same label). */
	readonly registeredFrom?: Record<string, string>;
}

export function fakeSystem(options: FakeOptions = {}) {
	const files = new Map(Object.entries(options.files ?? {}));
	const loaded = new Map(Object.entries(options.loaded ?? {}));
	const registered = new Map(Object.entries(options.registeredFrom ?? {}));
	const alive = new Set<number>([...loaded.values()].filter((pid): pid is number => pid !== null));
	const calls: string[] = [];
	const writes: string[] = [];
	const removed: string[] = [];
	const sleeps: number[] = [];
	const signals: string[] = [];
	let healthCalls = 0;
	let nextPid = 1000;
	let failures = options.bootstrapFailures ?? 0;
	let now = 0;
	let stdout = "";
	let stderr = "";
	const labelOf = (target: string) => target.split("/").pop()!;
	const spawn = (label: string) => {
		const pid = nextPid++;
		loaded.set(label, pid);
		alive.add(pid);
	};
	const deps: LaunchdModule.LaunchdDeps = {
		launchctl: (args) => {
			calls.push(args.join(" "));
			const label = labelOf(args[args.length - 1]!);
			if (args[0] === "print") {
				if (!loaded.has(label)) return { code: 113, stdout: "", stderr: "Could not find service" };
				const pid = loaded.get(label);
				// The real output: the job's own entries follow one tab, the entries of an inner block two.
				const head = `gui/501/${label} = {\n\tendpoints = {\n\t\tpath = /inner/block.plist\n\t\tstate = active\n\t}\n\tpath = ${registered.get(label) ?? `${LAUNCH_AGENTS}/${label}.plist`}\n`;
				return { code: 0, stdout: pid === null
					? `${head}\tstate = not running\n\tlast exit code = 78: EX_CONFIG\n}\n`
					: `${head}\tstate = running\n\tpid = ${pid}\n\tlast exit code = 0\n}\n`, stderr: "" };
			}
			if (args[0] === "bootstrap") {
				if (failures > 0) {
					failures--;
					return { code: 5, stdout: "", stderr: "Bootstrap failed: 5: Input/output error" };
				}
				if (!files.has(args[2]!)) return { code: 5, stdout: "", stderr: "no plist" };
				const job = label.replace(/\.plist$/, "");
				if (loaded.has(job)) return { code: 5, stdout: "", stderr: "Bootstrap failed: 5: Input/output error" };
				spawn(job);
				registered.set(job, args[2]!);
				return { code: 0, stdout: "", stderr: "" };
			}
			if (args[0] === "bootout") {
				if (!loaded.has(label)) return { code: 3, stdout: "", stderr: "No such process" };
				const pid = loaded.get(label);
				loaded.delete(label);
				if (pid != null && !options.stubbornPids) alive.delete(pid);
				return { code: 0, stdout: "", stderr: "" };
			}
			if (args[0] === "kickstart") {
				if (!loaded.has(label)) return { code: 113, stdout: "", stderr: "Could not find service" };
				if (options.kickstartFails) return { code: 5, stdout: "", stderr: "Kickstart failed" };
				const pid = loaded.get(label);
				if (args.includes("-k") || pid === null) {
					if (pid != null) alive.delete(pid);
					spawn(label);
				}
				return { code: 0, stdout: "", stderr: "" };
			}
			return { code: 64, stdout: "", stderr: "unknown subcommand" };
		},
		readAgent: (path) => {
			const text = files.get(path);
			if (text === undefined) return { kind: "missing" };
			const array = /<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(text);
			if (!array) return { kind: "present", args: null };
			return { kind: "present", args: [...array[1]!.matchAll(/<string>(.*?)<\/string>/g)].map((match) => unescape(match[1]!)) };
		},
		readText: (path) => files.get(path) ?? null,
		writeText: (path, text) => { writes.push(path); files.set(path, text); },
		remove: (path) => { removed.push(path); files.delete(path); },
		mkdir: () => {},
		health: async () => (options.health ?? (() => READY))(healthCalls++, now),
		alive: (pid) => alive.has(pid),
		children: () => [],
		running: () => [],
		command: () => `/b/bin/bun ${PKG}/host/omo-bridge/bridge.ts`,
		signal: (pid, signal) => {
			signals.push(`${signal} ${pid}`);
			if (signal === "SIGKILL" ? !options.unkillable : !options.stubbornPids) alive.delete(pid);
		},
		sleep: async (ms) => {
			if (sleeps.length >= 10_000) throw new Error("fake_clock_runaway: a wait loop never ended");
			sleeps.push(ms);
			now += ms;
		},
		now: () => now,
		out: (text) => { stdout += text; },
		err: (text) => { stderr += text; },
	};
	return {
		deps, files, loaded, registered, alive, calls, writes, removed, sleeps, signals,
		get healthCalls() { return healthCalls; },
		get now() { return now; },
		get stdout() { return stdout; },
		get stderr() { return stderr; },
	};
}

/** A real home for systemContext, which reads config.env itself. */
async function withConfig(body: (home: string, write: (text: string) => void) => Promise<void> | void): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-config-env-"));
	try {
		await body(home, (text) => writeFileSync(join(home, "config.env"), text));
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

/** The prints a command starts with: whose plist each of its jobs is registered from, before it changes any of them. */
export const checked = (...names: LaunchdModule.ServiceName[]) => names.map((name) => `print gui/501/com.zigmini.qa-9.${name}`);

export const EXPECTED_GATEWAY_PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>com.zigmini.qa-9.gateway</string>
	<key>ProgramArguments</key>
	<array>
		<string>/b/bin/bun</string>
		<string>${PKG}/src/main.ts</string>
	</array>
	<key>WorkingDirectory</key>
	<string>/z</string>
	<key>EnvironmentVariables</key>
	<dict>
		<key>BUN_INSTALL</key>
		<string>/b</string>
		<key>PATH</key>
		<string>/b/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
		<key>ZGW_OMO_PORT</key>
		<string>18182</string>
		<key>ZGW_PORT</key>
		<string>18180</string>
		<key>ZGW_STT_PORT</key>
		<string>18183</string>
		<key>ZGW_TTS_PORT</key>
		<string>18184</string>
		<key>ZIGMINI_HOME</key>
		<string>/z</string>
		<key>ZIGMINI_LAUNCHD_PREFIX</key>
		<string>com.zigmini.qa-9</string>
	</dict>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<dict>
		<key>SuccessfulExit</key>
		<false/>
	</dict>
	<key>ThrottleInterval</key>
	<integer>10</integer>
	<key>StandardOutPath</key>
	<string>/z/logs/gateway.log</string>
	<key>StandardErrorPath</key>
	<string>/z/logs/gateway.log</string>
</dict>
</plist>
`;

const UNINSTALL_PATHS = ["gateway", "bridge", "updater", "stt", "tts"].map((name) => `${LAUNCH_AGENTS}/com.zigmini.qa-9.${name}.plist`);

const RPC_HOST = "/b/bin/bun /z/omo/5.1.30-zgw/node_modules/@code-yeongyu/senpi/dist/modes/rpc/host-lifecycle.js --socket /z/run/omo.sock";
const RPC_CHILD = "/b/bin/bun /z/omo/5.1.30-zgw/node_modules/@code-yeongyu/senpi/dist/cli-main.js --mode rpc --multi-session";

/**
 * Todo 52: the bridge (pid 7) exits on bootout, but the OMO RPC host (8) and its child (9) run detached in their own
 * session, so bootout does not reach them. `commands` gives each pid's command line per call; `ignore` the signals a pid survives.
 */
function detachedTree(commands: Record<number, (call: number) => string | null>, ignore: Record<number, readonly string[]> = {}) {
	const files = { [BRIDGE_PLIST]: "<key>ProgramArguments</key><array><string>" + `${PKG}/host/omo-bridge/bridge.ts</string></array>` };
	const fake = fakeSystem({ files, loaded: { "com.zigmini.qa-9.bridge": 7 } });
	fake.alive.add(8);
	fake.alive.add(9);
	const calls: Record<number, number> = {};
	const deps: LaunchdModule.LaunchdDeps = {
		...fake.deps,
		children: (pid) => fake.loaded.has("com.zigmini.qa-9.bridge") && pid === 7 ? [8, 9] : [],
		command: (pid) => {
			calls[pid] = (calls[pid] ?? 0) + 1;
			return fake.alive.has(pid) ? (commands[pid] ?? (() => `/b/bin/bun ${PKG}/host/omo-bridge/bridge.ts`))(calls[pid]!) : null;
		},
		signal: (pid, signal) => {
			fake.signals.push(`${signal} ${pid}`);
			if (!(ignore[pid] ?? []).includes(signal)) fake.alive.delete(pid);
		},
	};
	return { fake, deps };
}

const TREE_KILL_GUARDS: readonly Guard<Modules>[] = [
	{ name: "stop-and-uninstall-sigterm-the-detached-rpc-host-tree-that-bootout-leaves-behind", run: async ({ launchd }) => {
		for (const uninstall of [false, true]) {
			const { fake, deps } = detachedTree({ 8: () => RPC_HOST, 9: () => RPC_CHILD });
			strictEqual(await launchd.stopCommand(deps, context(), uninstall), 0, fake.stderr);
			deepStrictEqual([fake.signals, fake.now, fake.stderr, [...fake.alive]], [["SIGTERM 8", "SIGTERM 9"], 0, "", []]);
			deepStrictEqual(fake.removed, uninstall ? [BRIDGE_PLIST] : []);
		}
	} },
	{ name: "stop-sigkills-a-tree-process-that-ignores-sigterm-after-exactly-15-seconds", run: async ({ launchd }) => {
		const { fake, deps } = detachedTree({ 8: () => RPC_HOST, 9: () => RPC_CHILD }, { 9: ["SIGTERM"] });
		strictEqual(await launchd.stopCommand(deps, context(), true), 0, fake.stderr);
		deepStrictEqual([fake.signals, fake.now, fake.stderr], [["SIGTERM 8", "SIGTERM 9", "SIGKILL 9"], 15_000, ""]);
		const stuck = detachedTree({ 8: () => RPC_HOST, 9: () => RPC_CHILD }, { 9: ["SIGTERM", "SIGKILL"] });
		strictEqual(await launchd.stopCommand(stuck.deps, context(), true), 1);
		deepStrictEqual([stuck.fake.signals, stuck.fake.now], [["SIGTERM 8", "SIGTERM 9", "SIGKILL 9"], 17_000]);
		strictEqual(stuck.fake.stderr, "SIGTERM 뒤 15초, SIGKILL 뒤 2초가 지나도 남은 프로세스: com.zigmini.qa-9.bridge pid 9\n");
	} },
	{ name: "stop-never-signals-a-foreign-process-or-a-reused-pid-and-reports-both", run: async ({ launchd }) => {
		// 8 is not this installation's process; 9 was the RPC child before bootout but its PID now runs something else.
		const { fake, deps } = detachedTree({ 8: () => "/usr/bin/caffeinate -i", 9: (call) => call === 1 ? RPC_CHILD : "/usr/bin/vim notes.txt" });
		strictEqual(await launchd.stopCommand(deps, context(), true), 1);
		deepStrictEqual([fake.signals, fake.now, [...fake.alive].sort()], [[], 17_000, [8, 9]]);
		strictEqual(fake.stderr, "SIGTERM 뒤 15초, SIGKILL 뒤 2초가 지나도 남은 프로세스: " +
			"com.zigmini.qa-9.bridge pid 8 (이 설치의 프로세스가 아니라 신호를 보내지 않음), com.zigmini.qa-9.bridge pid 9\n");
	} },
	{ name: "704 stop ends the command keepers, which no bridge tree holds, also when no agent runs", run: async ({ launchd }) => {
		const keeper = `/b/bin/bun ${PKG}/host/omo-bridge/command-keeper.ts /z/run/keepers/1a2b3c4d.sock /z/omo/5.1.79-zgw.24/node_modules/x/session.js`;
		const { fake, deps } = detachedTree({ 8: () => RPC_HOST, 9: () => RPC_CHILD, 20: () => keeper, 21: () => keeper }, { 21: ["SIGTERM"] });
		const asked: string[] = [];
		const withKeepers: LaunchdModule.LaunchdDeps = { ...deps, running: (part) => { asked.push(part); return [20, 21].filter((pid) => fake.alive.has(pid)); } };
		fake.alive.add(20).add(21);
		strictEqual(await launchd.stopCommand(withKeepers, context(), false), 0, fake.stderr);
		deepStrictEqual([fake.signals, asked], [["SIGTERM 8", "SIGTERM 9", "SIGTERM 20", "SIGTERM 21", "SIGKILL 21"], ["/z/run/keepers/"]]);
		fake.alive.add(20);
		fake.signals.length = 0;
		strictEqual(await launchd.stopCommand(withKeepers, context(), true), 0, fake.stderr);
		deepStrictEqual(fake.signals, ["SIGTERM 20"]);
	} },
	{ name: "own-process-means-a-command-inside-the-package-or-zigmini-home", run: ({ launchd }) => {
		const ctx = context();
		strictEqual(launchd.ownProcess(RPC_HOST, ctx), true);
		strictEqual(launchd.ownProcess(`/b/bin/bun ${PKG}/host/omo-bridge/bridge.ts`, ctx), true);
		for (const foreign of [null, "", "/usr/bin/caffeinate -i", "/b/bin/bun /z2/omo/x.js", `/b/bin/bun ${PKG}2/src/main.ts`, "/b/bin/bun /z"]) {
			strictEqual(launchd.ownProcess(foreign, ctx), false, String(foreign));
		}
		strictEqual(launchd.KILL_WAIT_MS, 2_000);
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-gateway-plist-is-exactly-the-keepalive-agent-of-this-package", run: ({ launchd }) => {
		strictEqual(launchd.plistXml(launchd.agentSpec(context(), "gateway", {})), EXPECTED_GATEWAY_PLIST);
		const bridge = launchd.agentSpec(context(), "bridge", {});
		deepStrictEqual([bridge.label, bridge.args, bridge.log], ["com.zigmini.qa-9.bridge", ["/b/bin/bun", `${PKG}/host/omo-bridge/bridge.ts`], "/z/logs/bridge.log"]);
		strictEqual(launchd.agentSpec(context({ HOME: "/u", ZIGMINI_HOME: "/z" }), "gateway", {}).label, "com.zigmini.gateway");
	} },
	{ name: "config-env-merges-over-the-defaults-and-its-path-replaces-the-default-path", run: ({ launchd }) => {
		const config = launchd.parseConfigEnv("# comment\n\nZGW_OMO_PERMISSION_PRESET=full-access\n  PATH=/opt/bin:/usr/bin  \nA=x=y\nB=\n");
		deepStrictEqual(config, { ZGW_OMO_PERMISSION_PRESET: "full-access", PATH: "/opt/bin:/usr/bin", A: "x=y", B: "" });
		const env = launchd.serviceEnvironment(context(), config);
		deepStrictEqual([env.PATH, env.ZGW_OMO_PERMISSION_PRESET, env.ZIGMINI_HOME, env.ZGW_LAN_PORT], ["/opt/bin:/usr/bin", "full-access", "/z", undefined]);
		strictEqual(launchd.serviceEnvironment(context({ ...QA_ENV, ZGW_LAN_PORT: "18181" }), {}).ZGW_LAN_PORT, "18181");
		strictEqual(env.ZGW_LAN_TLS_PORT, undefined);
		strictEqual(launchd.serviceEnvironment(context({ ...QA_ENV, ZGW_LAN_TLS_PORT: "18189" }), {}).ZGW_LAN_TLS_PORT, "18189");
		const xml = launchd.plistXml({ label: "l", args: ["a&b<c>\"d'"], workingDirectory: "/w", env: {}, log: "/l" });
		ok(xml.includes("<string>a&amp;b&lt;c&gt;&quot;d&apos;</string>"), "values are XML-escaped");
	} },
	{ name: "a-malformed-config-env-line-is-reported-by-number-without-its-value", run: ({ launchd }) => {
		throws(() => launchd.parseConfigEnv("OK=1\nsecret-value-without-key\n"), (error: Error) => error instanceof launchd.ConfigEnvError && error.message.includes("2번째 줄") && !error.message.includes("secret"));
		throws(() => launchd.parseConfigEnv("=value"), launchd.ConfigEnvError);
		throws(() => launchd.parseConfigEnv("1A=value"), launchd.ConfigEnvError);
		deepStrictEqual(launchd.parseConfigEnv("A=1"), { A: "1" });
	} },
	{ name: "bun-install-root-comes-from-the-global-package-path-then-bun-install-then-the-binary", run: ({ launchd }) => {
		strictEqual(launchd.bunInstallRoot("/b/install/global/node_modules/zigmini", "/x/bin/bun", { BUN_INSTALL: "/other" }), "/b");
		strictEqual(launchd.bunInstallRoot("/repo", "/x/bin/bun", { BUN_INSTALL: "/other" }), "/other");
		strictEqual(launchd.bunInstallRoot("/repo", "/x/bin/bun", {}), "/x");
	} },
	{ name: "ports-must-be-whole-numbers-from-1-to-65535", run: ({ launchd }) => {
		const bad = (env: Env) => launchd.badPort(runtimePaths({ HOME: "/u", ...env }, () => false));
		strictEqual(bad({}), null);
		strictEqual(bad({ ZGW_PORT: "1", ZGW_TTS_PORT: "65535" }), null);
		strictEqual(bad({ ZGW_PORT: "0" }), "ZGW_PORT");
		strictEqual(bad({ ZGW_TTS_PORT: "65536" }), "ZGW_TTS_PORT");
		strictEqual(bad({ ZGW_OMO_PORT: "abc" }), "ZGW_OMO_PORT");
		strictEqual(bad({ ZGW_STT_PORT: "1.5" }), "ZGW_STT_PORT");
		strictEqual(bad({ ZGW_LAN_PORT: "-1" }), "ZGW_LAN_PORT");
		strictEqual(bad({ ZGW_LAN_TLS_PORT: "0" }), "ZGW_LAN_TLS_PORT");
	} },
	{ name: "protected-folders-and-only-they-are-refused", run: async ({ launchd }) => {
		strictEqual(launchd.protectedFolder("/u/Documents", "/u"), "/u/Documents");
		strictEqual(launchd.protectedFolder("/u/Desktop/zigmini", "/u"), "/u/Desktop");
		strictEqual(launchd.protectedFolder("/u/Downloads/a/b", "/u"), "/u/Downloads");
		strictEqual(launchd.protectedFolder("/u/Documents2/zigmini", "/u"), null);
		strictEqual(launchd.protectedFolder("/u/Developer/zigmini", "/u"), null);
		const fake = fakeSystem();
		strictEqual(await launchd.startCommand(fake.deps, context(QA_ENV, "/u/Downloads/zigmini")), 1);
		deepStrictEqual([fake.calls, fake.writes], [[], []]);
		ok(fake.stderr.includes("/u/Downloads"));
	} },
	{ name: "an-old-format-or-unreadable-plist-is-refused-and-left-untouched", run: async ({ launchd }) => {
		const ctx = context(QA_ENV, "/repo");
		for (const text of [legacyPlist("/repo"), "not a plist"]) {
			const fake = fakeSystem({ files: { [GATEWAY_PLIST]: text } });
			strictEqual(await launchd.startCommand(fake.deps, ctx), 1);
			strictEqual(await launchd.stopCommand(fake.deps, ctx, true), 1);
			strictEqual(await launchd.restartCommand(fake.deps, ctx, undefined), 1);
			deepStrictEqual([fake.calls, fake.writes, fake.removed, fake.files.get(GATEWAY_PLIST)], [[], [], [], text]);
			ok(fake.stderr.includes(launchd.LEGACY_REFUSAL) && fake.stderr.includes(GATEWAY_PLIST));
		}
		strictEqual(launchd.ownership({ kind: "present", args: ["/bin/bash", "/repo/start.sh"] }, ctx, "gateway"), "foreign");
		strictEqual(launchd.ownership({ kind: "present", args: ["/b/bin/bun", "/repo/src/main.ts"] }, ctx, "gateway"), "ours");
		strictEqual(launchd.ownership({ kind: "present", args: ["/b/bin/bun", "/repo/src/main.ts"] }, ctx, "bridge"), "foreign");
		strictEqual(launchd.ownership({ kind: "present", args: ["/b/bin/bun", "/repo/host/updater.ts"] }, ctx, "updater"), "ours");
		strictEqual(launchd.ownership({ kind: "present", args: ["/b/bin/bun", "/repo2/host/updater.ts"] }, ctx, "tts"), "foreign");
		strictEqual(launchd.ownership({ kind: "missing" }, ctx, "stt"), "missing");
		// Voice agents run from the voice folder, not the package root; other agents do not get that allowance.
		const voiceArg = `${ctx.paths.voice}/venv/bin/python`;
		for (const name of ["stt", "tts"] as const) {
			strictEqual(launchd.ownership({ kind: "present", args: [voiceArg, "-m", "server"] }, ctx, name), "ours");
			strictEqual(launchd.ownership({ kind: "present", args: ["/elsewhere/python", "/elsewhere/server.py"] }, ctx, name), "foreign");
		}
		for (const name of ["updater"] as const) strictEqual(launchd.ownership({ kind: "present", args: [voiceArg] }, ctx, name), "foreign");
	} },
	{ name: "start-registers-the-bridge-then-the-gateway-and-waits-for-omo-ready", run: async ({ launchd }) => {
		const fake = fakeSystem({ health: (call) => call < 3 ? null : call < 5 ? { status: 200, omo: "connecting", voice: "off" } : READY });
		strictEqual(await launchd.startCommand(fake.deps, context()), 0);
		deepStrictEqual(fake.calls, [
			...checked("bridge", "gateway"),
			"print gui/501/com.zigmini.qa-9.bridge", `bootstrap gui/501 ${BRIDGE_PLIST}`,
			"print gui/501/com.zigmini.qa-9.gateway", `bootstrap gui/501 ${GATEWAY_PLIST}`,
		]);
		deepStrictEqual(fake.writes, [BRIDGE_PLIST, GATEWAY_PLIST]);
		strictEqual(fake.files.get(GATEWAY_PLIST), EXPECTED_GATEWAY_PLIST);
		deepStrictEqual([fake.healthCalls, fake.sleeps], [6, [1000, 1000, 1000, 1000, 1000]]);
		ok(fake.stdout.endsWith("게이트웨이 준비를 기다리는 중 (최대 600초): http://127.0.0.1:18180/api/health\n준비됨: http://127.0.0.1:18180\n"), fake.stdout);
		strictEqual(fake.stderr, "");
	} },
	{ name: "a-second-start-kickstarts-an-unchanged-agent-and-reloads-a-changed-one", run: async ({ launchd }) => {
		const ctx = context();
		const fake = fakeSystem();
		strictEqual(await launchd.startCommand(fake.deps, ctx), 0);
		fake.calls.length = 0;
		fake.writes.length = 0;
		fake.files.set(BRIDGE_PLIST, "<plist><key>ProgramArguments</key><array><string>/b/bin/bun</string>" +
			`<string>${PKG}/host/omo-bridge/bridge.ts</string></array></plist>`);
		strictEqual(await launchd.startCommand(fake.deps, ctx), 0);
		deepStrictEqual(fake.calls, [
			...checked("bridge", "gateway"),
			"print gui/501/com.zigmini.qa-9.bridge", "bootout gui/501/com.zigmini.qa-9.bridge", `bootstrap gui/501 ${BRIDGE_PLIST}`,
			"print gui/501/com.zigmini.qa-9.gateway", "kickstart gui/501/com.zigmini.qa-9.gateway",
		]);
		deepStrictEqual(fake.writes, [BRIDGE_PLIST]);
		ok(fake.stdout.includes("실행 중: com.zigmini.qa-9.gateway\n"));
	} },
	// Work 63902443 (bug 607 sweep): a failed kickstart of a running agent ends start with 1 before the next agent.
	{ name: "a-second-start-stops-at-a-failed-kickstart-with-exit-1", run: async ({ launchd }) => {
		const ctx = context();
		const first = fakeSystem();
		strictEqual(await launchd.startCommand(first.deps, ctx), 0);
		const fake = fakeSystem({ files: Object.fromEntries(first.files), loaded: Object.fromEntries(first.loaded), kickstartFails: true });
		strictEqual(await launchd.startCommand(fake.deps, ctx), 1);
		deepStrictEqual([fake.calls, fake.healthCalls, fake.stderr],
			[[...checked("bridge", "gateway"), "print gui/501/com.zigmini.qa-9.bridge", "kickstart gui/501/com.zigmini.qa-9.bridge"], 0, "com.zigmini.qa-9.bridge 시작 실패: Kickstart failed\n"]);
	} },
	{ name: "bootstrap-is-retried-up-to-ten-times", run: async ({ launchd }) => {
		const flaky = fakeSystem({ bootstrapFailures: 9 });
		strictEqual(await launchd.startCommand(flaky.deps, context()), 0);
		strictEqual(flaky.calls.filter((call) => call.startsWith("bootstrap")).length, 11);
		deepStrictEqual(flaky.sleeps, Array(9).fill(500));
		const broken = fakeSystem({ bootstrapFailures: 10 });
		strictEqual(await launchd.startCommand(broken.deps, context()), 1);
		strictEqual(broken.calls.filter((call) => call.startsWith("bootstrap")).length, 10);
		ok(broken.stderr.includes("com.zigmini.qa-9.bridge 등록 실패: Bootstrap failed: 5"), broken.stderr);
		strictEqual(broken.healthCalls, 0);
	} },
	{ name: "start-gives-up-after-exactly-600-seconds-without-omo-ready-and-reports-progress-every-30-seconds", run: async ({ launchd }) => {
		const fake = fakeSystem({ health: () => ({ status: 200, omo: "connecting", voice: "off" }) });
		strictEqual(await launchd.startCommand(fake.deps, context()), 1);
		deepStrictEqual([fake.healthCalls, fake.now], [601, 600_000]);
		ok(fake.stderr.includes("600초 안에 준비되지 않았습니다. 로그: /z/logs"), fake.stderr);
		const progress = fake.stdout.split("\n").filter((line) => line.startsWith("아직 준비 중"));
		deepStrictEqual([progress.length, progress[0], progress.at(-1)],
			[19, "아직 준비 중 (30초 경과): HTTP 200, omo=connecting", "아직 준비 중 (570초 경과): HTTP 200, omo=connecting"]);
	} },
	{ name: "bug-104-start-waits-past-120-seconds-for-a-gateway-that-is-ready-at-300-seconds", run: async ({ launchd }) => {
		const fake = fakeSystem({ health: (_call, now) => now >= 300_000 ? READY : null });
		strictEqual(await launchd.startCommand(fake.deps, context()), 0, fake.stderr);
		strictEqual(fake.now, 300_000);
		const progress = fake.stdout.split("\n").filter((line) => line.startsWith("아직 준비 중"));
		deepStrictEqual([progress.length, progress[0]], [9, "아직 준비 중 (30초 경과): health 응답 없음"]);
		ok(fake.stdout.endsWith("준비됨: http://127.0.0.1:18180\n"), fake.stdout);
		const gatewayPid = fake.loaded.get("com.zigmini.qa-9.gateway");
		ok(typeof gatewayPid === "number");
		ok(fake.stdout.includes(message("ko", "launchState", {
			state: message("ko", "running"), pid: gatewayPid, exit: 0,
		})), fake.stdout);
		const restarted = fakeSystem({ files: { ...Object.fromEntries(fake.files) }, loaded: { "com.zigmini.qa-9.gateway": 7, "com.zigmini.qa-9.bridge": 8 },
			health: (_call, now) => now >= 200_000 ? READY : { status: 200, omo: "connecting", voice: "off" } });
		strictEqual(await launchd.restartCommand(restarted.deps, context(), undefined), 0, restarted.stderr);
		strictEqual(restarted.now, 200_000);
	} },
	{ name: "start-reports-a-bridge-that-has-been-disconnected-for-exactly-10-seconds", run: async ({ launchd }) => {
		// OMO is disconnected from the first check (t=0); the injected clock reaches exactly 10 000 ms and the gateway turns ready at 11 000 ms.
		for (const state of ["disconnected", "connecting"] as const) {
			const fake = fakeSystem({ files: { "/z/logs/bridge.log": "old\nbridge lost omo\n" },
				health: (_call, now) => now >= 11_000 ? READY : { status: 200, omo: state, voice: "off" } });
			strictEqual(await launchd.startCommand(fake.deps, context()), 0, fake.stderr);
			strictEqual(fake.now, 11_000);
			const expectedLog = message("ko", "logLine", { service: "bridge", line: "bridge lost omo" });
			strictEqual(fake.stdout.split(expectedLog).length - 1, state === "disconnected" ? 1 : 0, fake.stdout);
			strictEqual(fake.stdout.includes(message("ko", "engineRepair")), state === "disconnected", fake.stdout);
		}
	} },
	{ name: "bug-104-the-readiness-wait-is-600-seconds-and-one-health-request-may-take-15-seconds", run: ({ launchd }) => {
		deepStrictEqual([launchd.HEALTH_WAIT_MS, launchd.HEALTH_REQUEST_MS, launchd.PROGRESS_EVERY_MS], [600_000, 15_000, 30_000]);
	} },
	{ name: "bad-ports-and-a-bad-config-env-stop-start-and-restart-before-launchctl", run: async ({ launchd }) => {
		const portFake = fakeSystem();
		strictEqual(await launchd.startCommand(portFake.deps, context({ ...QA_ENV, ZGW_PORT: "70000" })), 2);
		strictEqual(await launchd.restartCommand(portFake.deps, context({ ...QA_ENV, ZGW_PORT: "70000" }), "bridge"), 2);
		deepStrictEqual(portFake.calls, []);
		strictEqual(portFake.stderr, "ZGW_PORT 값이 1~65535 사이의 정수가 아닙니다.\n".repeat(2));
		const configFake = fakeSystem({ files: { "/z/config.env": "TOKEN=abcd\nnot-a-line-ghp_secret\n" } });
		strictEqual(await launchd.startCommand(configFake.deps, context()), 1);
		strictEqual(await launchd.restartCommand(configFake.deps, context(), undefined), 1);
		deepStrictEqual([configFake.calls, configFake.writes], [[], []]);
		ok(configFake.stderr.includes("2번째 줄") && !configFake.stderr.includes("ghp_") && !configFake.stderr.includes("abcd"), configFake.stderr);
		const merged = fakeSystem({ files: { "/z/config.env": "ZGW_OMO_PERMISSION_PRESET=full-access\n" } });
		strictEqual(await launchd.startCommand(merged.deps, context()), 0);
		ok(merged.files.get(GATEWAY_PLIST)!.includes("<key>ZGW_OMO_PERMISSION_PRESET</key>\n\t\t<string>full-access</string>"));
	} },
	{ name: "stop-boots-out-both-agents-and-waits-for-their-processes", run: async ({ launchd }) => {
		const ctx = context();
		const fake = fakeSystem();
		await launchd.startCommand(fake.deps, ctx);
		const pids = [...fake.loaded.values()];
		const startOutput = fake.stdout.length;
		fake.calls.length = 0;
		strictEqual(await launchd.stopCommand(fake.deps, ctx, false), 0);
		deepStrictEqual(fake.calls, [
			...checked("gateway", "watch", "bridge"),
			"print gui/501/com.zigmini.qa-9.gateway", "bootout gui/501/com.zigmini.qa-9.gateway",
			"print gui/501/com.zigmini.qa-9.watch",
			"print gui/501/com.zigmini.qa-9.bridge", "bootout gui/501/com.zigmini.qa-9.bridge",
		]);
		deepStrictEqual([fake.removed, pids.filter((pid) => pid !== null && fake.alive.has(pid))], [[], []]);
		strictEqual(fake.stdout.slice(startOutput), "중지됨: com.zigmini.qa-9.gateway\n중지됨: com.zigmini.qa-9.bridge\n");
		ok(fake.files.has(GATEWAY_PLIST) && fake.files.has(BRIDGE_PLIST), "plain stop keeps the plists");
		const again = fakeSystem({ files: Object.fromEntries(fake.files) });
		strictEqual(await launchd.stopCommand(again.deps, ctx, false), 0);
		strictEqual(again.stdout, "실행 중인 에이전트가 없습니다.\n");
		deepStrictEqual(again.calls.filter((call) => call.startsWith("bootout")), []);
		const none = fakeSystem();
		strictEqual(await launchd.stopCommand(none.deps, ctx, false), 0);
		deepStrictEqual(none.calls, [...checked("gateway", "watch", "bridge"), ...checked("gateway", "watch", "bridge")]);
	} },
	{ name: "stop-kills-after-exactly-15-seconds-and-reports-a-process-alive-2-seconds-after-sigkill", run: async ({ launchd }) => {
		const ignoresTerm = fakeSystem({ stubbornPids: true });
		await launchd.startCommand(ignoresTerm.deps, context());
		const agents = [ignoresTerm.loaded.get("com.zigmini.qa-9.gateway"), ignoresTerm.loaded.get("com.zigmini.qa-9.bridge")];
		const started = ignoresTerm.now;
		strictEqual(await launchd.stopCommand(ignoresTerm.deps, context(), false), 0);
		strictEqual(ignoresTerm.now - started, 15_000);
		deepStrictEqual(ignoresTerm.signals, [...agents.map((pid) => `SIGTERM ${pid}`), ...agents.map((pid) => `SIGKILL ${pid}`)]);
		strictEqual(ignoresTerm.stderr, "");
		const fake = fakeSystem({ stubbornPids: true, unkillable: true });
		await launchd.startCommand(fake.deps, context());
		const before = fake.now;
		strictEqual(await launchd.stopCommand(fake.deps, context(), false), 1);
		strictEqual(fake.now - before, 17_000);
		const slow = fakeSystem({ files: { [GATEWAY_PLIST]: EXPECTED_GATEWAY_PLIST }, loaded: { "com.zigmini.qa-9.gateway": 7 }, stubbornPids: true });
		const exitsAfterTwoSeconds = { ...slow.deps, alive: (pid: number) => slow.now < 2000 && slow.alive.has(pid) };
		strictEqual(await launchd.stopCommand(exitsAfterTwoSeconds, context(), false), 0);
		deepStrictEqual([slow.now, slow.stderr], [2000, ""]);
		const stuck = fakeSystem({ files: { [GATEWAY_PLIST]: EXPECTED_GATEWAY_PLIST }, loaded: { "com.zigmini.qa-9.gateway": 7 }, stubbornPids: true, unkillable: true });
		strictEqual(await launchd.stopCommand(stuck.deps, context(), false), 1);
		strictEqual(stuck.stderr, "SIGTERM 뒤 15초, SIGKILL 뒤 2초가 지나도 남은 프로세스: com.zigmini.qa-9.gateway pid 7\n");
		ok(/남은 프로세스: com\.zigmini\.qa-9\.gateway pid \d+, com\.zigmini\.qa-9\.bridge pid \d+/.test(fake.stderr), fake.stderr);
	} },
	{ name: "stop-boots-out-a-loaded-agent-whose-plist-was-deleted", run: async ({ launchd }) => {
		const ctx = context();
		const orphan = fakeSystem({ loaded: { "com.zigmini.qa-9.gateway": 7 } });
		strictEqual(await launchd.stopCommand(orphan.deps, ctx, false), 0);
		deepStrictEqual(orphan.calls, [...checked("gateway", "watch", "bridge"),
			"print gui/501/com.zigmini.qa-9.gateway", "bootout gui/501/com.zigmini.qa-9.gateway", "print gui/501/com.zigmini.qa-9.watch", "print gui/501/com.zigmini.qa-9.bridge"]);
		deepStrictEqual([orphan.stdout, orphan.alive.has(7), orphan.removed], ["중지됨: com.zigmini.qa-9.gateway\n", false, []]);
		const slow = fakeSystem({ loaded: { "com.zigmini.qa-9.tts": 9 }, stubbornPids: true });
		const exits = { ...slow.deps, alive: (pid: number) => slow.now < 1500 && slow.alive.has(pid) };
		strictEqual(await launchd.stopCommand(exits, ctx, true), 0);
		deepStrictEqual([slow.now, slow.removed, slow.calls.filter((call) => call.startsWith("bootout"))], [1500, [], ["bootout gui/501/com.zigmini.qa-9.tts"]]);
		strictEqual(slow.stdout, "중지됨: com.zigmini.qa-9.tts\n");
		const stuck = fakeSystem({ loaded: { "com.zigmini.qa-9.bridge": 11 }, stubbornPids: true, unkillable: true });
		strictEqual(await launchd.stopCommand(stuck.deps, ctx, false), 1);
		strictEqual(stuck.stderr, "SIGTERM 뒤 15초, SIGKILL 뒤 2초가 지나도 남은 프로세스: com.zigmini.qa-9.bridge pid 11\n");
	} },
	{ name: "stop-also-waits-for-the-descendants-found-before-bootout", run: async ({ launchd }) => {
		const asked: unknown[] = [];
		const tree = (fake: ReturnType<typeof fakeSystem>, exitAt: number) => ({
			...fake.deps,
			children: (pid: number) => {
				asked.push(pid);
				return fake.loaded.has("com.zigmini.qa-9.bridge") ? ({ 7: [8, 10], 8: [9] } as Record<number, number[]>)[pid] ?? [] : [];
			},
			alive: (pid: number) => pid === 7 ? fake.alive.has(7) : [8, 9, 10].includes(pid) && fake.now < exitAt,
		});
		const files = { [BRIDGE_PLIST]: "<key>ProgramArguments</key><array><string>" + `${PKG}/host/omo-bridge/bridge.ts</string></array>` };
		const slow = fakeSystem({ files, loaded: { "com.zigmini.qa-9.bridge": 7 } });
		strictEqual(await launchd.stopCommand(tree(slow, 3000), context(), false), 0);
		deepStrictEqual([slow.now, slow.stderr, asked], [3000, "", [7, 8, 10, 9]]);
		const stuck = fakeSystem({ files, loaded: { "com.zigmini.qa-9.bridge": 7 } });
		strictEqual(await launchd.stopCommand(tree(stuck, Infinity), context(), false), 1);
		strictEqual(stuck.stderr, "SIGTERM 뒤 15초, SIGKILL 뒤 2초가 지나도 남은 프로세스: com.zigmini.qa-9.bridge pid 8, com.zigmini.qa-9.bridge pid 10, com.zigmini.qa-9.bridge pid 9\n");
		deepStrictEqual(stuck.signals, ["SIGTERM 8", "SIGTERM 10", "SIGTERM 9", "SIGKILL 8", "SIGKILL 10", "SIGKILL 9"]);
	} },
	...TREE_KILL_GUARDS,
	{ name: "uninstall-removes-all-five-own-plists-and-nothing-else", run: async ({ launchd }) => {
		const ctx = context();
		const fake = fakeSystem({ files: { "/u/Library/LaunchAgents/com.zigmini.gateway.plist": legacyPlist("/repo", "com.zigmini.gateway") } });
		await launchd.startCommand(fake.deps, ctx);
		for (const name of ["updater", "stt", "tts"]) {
			fake.files.set(`${LAUNCH_AGENTS}/com.zigmini.qa-9.${name}.plist`, `<key>ProgramArguments</key><array><string>${PKG}/host/${name}.ts</string></array>`);
		}
		fake.loaded.set("com.zigmini.qa-9.tts", null);
		strictEqual(await launchd.stopCommand(fake.deps, ctx, true), 0);
		deepStrictEqual(fake.removed, UNINSTALL_PATHS);
		ok(fake.calls.includes("bootout gui/501/com.zigmini.qa-9.tts"));
		deepStrictEqual([...fake.files.keys()], ["/u/Library/LaunchAgents/com.zigmini.gateway.plist"]);
		ok(!fake.stdout.includes("실행 중인 에이전트가 없습니다"));
		const failing = fakeSystem({ files: { [GATEWAY_PLIST]: EXPECTED_GATEWAY_PLIST }, loaded: { "com.zigmini.qa-9.gateway": 7 } });
		const refusingBootout = { ...failing.deps, launchctl: (args: readonly string[]) => args[0] === "bootout"
			? { code: 1, stdout: "", stderr: "Boot-out failed: 1" } : failing.deps.launchctl(args) };
		strictEqual(await launchd.stopCommand(refusingBootout, ctx, true), 1);
		deepStrictEqual(failing.removed, []);
		ok(failing.stderr.includes("com.zigmini.qa-9.gateway 중지 실패: Boot-out failed: 1"));
	} },
	{ name: "improvement-77-the-slot-registry-decides-which-bridge-agent-start-restart-status-and-stop-use", run: async ({ launchd }) => {
		const ctx = context();
		const snap = "/z/generations/0.8.1-abcdef012345";
		const registry = { schema: 1, slots: [
			{ slot: "a", state: "draining", port: 18182, version: "0.8.0", snapshot: null, engine: "5.1.30-zgw", since: "x" },
			{ slot: "b", state: "active", port: 18183, version: "0.8.1", snapshot: snap, engine: "5.1.30-zgw.2", since: "x" },
		] };
		const B_PLIST = `${LAUNCH_AGENTS}/com.zigmini.qa-9.bridge-b.plist`;
		deepStrictEqual(launchd.bridgeAgents({ readText: () => null }, ctx).map((agent) => agent.label), ["com.zigmini.qa-9.bridge"]);
		deepStrictEqual(launchd.bridgeAgents({ readText: () => "{" }, ctx).map((agent) => agent.label), ["com.zigmini.qa-9.bridge"]);
		const agents = launchd.bridgeAgents({ readText: () => JSON.stringify(registry) }, ctx);
		deepStrictEqual(agents.map((agent) => [agent.label, agent.record?.state]), [["com.zigmini.qa-9.bridge-b", "active"], ["com.zigmini.qa-9.bridge", "draining"]]);
		const spec = launchd.slotBridgeSpec(ctx, registry.slots[1] as never, {});
		deepStrictEqual([spec.label, spec.args, spec.env.ZGW_RUNTIME_SLOT, spec.env.ZGW_OMO_PORT, spec.env.ZGW_RUNTIME_ENGINE, spec.log],
			["com.zigmini.qa-9.bridge-b", ["/b/bin/bun", `${snap}/host/omo-bridge/bridge.ts`], "b", "18183", "5.1.30-zgw.2", "/z/logs/bridge-b.log"]);
		strictEqual(launchd.slotBridgeSpec(ctx, registry.slots[0] as never, {}).env.ZGW_RUNTIME_ENGINE, "5.1.30-zgw");
		strictEqual(launchd.slotBridgeSpec(ctx, { ...registry.slots[0], engine: null } as never, {}).env.ZGW_RUNTIME_ENGINE, undefined);
		strictEqual(launchd.slotBridgeSpec(ctx, registry.slots[0] as never, {}).args[1], `${PKG}/host/omo-bridge/bridge.ts`);
		strictEqual(launchd.ownership({ kind: "present", args: ["/b/bin/bun", `${snap}/host/omo-bridge/bridge.ts`] }, ctx, "bridge"), "ours");
		strictEqual(launchd.ownership({ kind: "present", args: ["/b/bin/bun", "/elsewhere/host/omo-bridge/bridge.ts"] }, ctx, "bridge"), "foreign");
		strictEqual(launchd.ownership({ kind: "present", args: ["/b/bin/bun", `${snap}/src/main.ts`] }, ctx, "gateway"), "foreign");

		const files = { "/z/run/runtime-slots.json": JSON.stringify(registry), [B_PLIST]: launchd.plistXml(spec) };
		const s = fakeSystem({ files, loaded: { "com.zigmini.qa-9.bridge-b": 41, "com.zigmini.qa-9.bridge": 42, "com.zigmini.qa-9.gateway": 43 } });
		strictEqual(await launchd.restartCommand(s.deps, ctx, "bridge"), 0);
		deepStrictEqual(s.calls.filter((call) => call.startsWith("kickstart")), ["kickstart -k gui/501/com.zigmini.qa-9.bridge-b"]);
		const st = fakeSystem({ files, loaded: { "com.zigmini.qa-9.bridge-b": 41, "com.zigmini.qa-9.gateway": 43 } });
		strictEqual(await launchd.statusCommand(st.deps, ctx), 0);
		ok(st.stdout.includes("com.zigmini.qa-9.bridge-b: 실행 중 (pid 41)"));
		const started = fakeSystem({ files });
		strictEqual(await launchd.startCommand(started.deps, ctx), 0);
		ok(started.calls.includes(`bootstrap gui/501 ${B_PLIST}`));
		strictEqual(started.writes.includes(BRIDGE_PLIST), false);
		const delayed = fakeSystem({
			files: { ...files, "/z/logs/bridge.log": "PUBLIC_DRAINING_LOG\n", "/z/logs/bridge-b.log": "PUBLIC_ACTIVE_LOG\n" },
			health: (_call, now) => now >= 11_000 ? READY : { status: 200, omo: "disconnected", voice: "off" },
		});
		strictEqual(await launchd.startCommand(delayed.deps, ctx), 0);
		ok(delayed.stdout.includes(message("ko", "logLine", { service: "bridge", line: "PUBLIC_ACTIVE_LOG" })));
		strictEqual(delayed.stdout.includes("PUBLIC_DRAINING_LOG"), false);
		const stopped = fakeSystem({ files, loaded: { "com.zigmini.qa-9.bridge-b": 41, "com.zigmini.qa-9.bridge": 42, "com.zigmini.qa-9.gateway": 43 } });
		strictEqual(await launchd.stopCommand(stopped.deps, ctx, false), 0);
		deepStrictEqual(stopped.calls.filter((call) => call.startsWith("bootout")).sort(),
			["bootout gui/501/com.zigmini.qa-9.bridge", "bootout gui/501/com.zigmini.qa-9.bridge-b", "bootout gui/501/com.zigmini.qa-9.gateway"]);
		const removed = fakeSystem({ files });
		strictEqual(await launchd.stopCommand(removed.deps, ctx, true), 0);
		ok(removed.removed.includes(B_PLIST));
		ok(removed.removed.includes("/z/run/runtime-slots.json"));
	} },
	{ name: "restart-kickstarts-with-kill-only-the-named-agent", run: async ({ launchd }) => {
		const ctx = context();
		const fake = fakeSystem();
		await launchd.startCommand(fake.deps, ctx);
		fake.calls.length = 0;
		strictEqual(await launchd.restartCommand(fake.deps, ctx, "bridge"), 0);
		deepStrictEqual(fake.calls, [...checked("bridge"), "print gui/501/com.zigmini.qa-9.bridge", "kickstart -k gui/501/com.zigmini.qa-9.bridge"]);
		fake.calls.length = 0;
		strictEqual(await launchd.restartCommand(fake.deps, ctx, undefined), 0);
		deepStrictEqual(fake.calls.filter((call) => call.startsWith("kickstart")), ["kickstart -k gui/501/com.zigmini.qa-9.bridge", "kickstart -k gui/501/com.zigmini.qa-9.gateway"]);
		fake.loaded.delete("com.zigmini.qa-9.gateway");
		fake.calls.length = 0;
		strictEqual(await launchd.restartCommand(fake.deps, ctx, "gateway"), 0);
		deepStrictEqual(fake.calls, [...checked("gateway"), "print gui/501/com.zigmini.qa-9.gateway", `bootstrap gui/501 ${GATEWAY_PLIST}`]);
		strictEqual(await launchd.restartCommand(fake.deps, ctx, "bogus"), 2);
		const empty = fakeSystem();
		strictEqual(await launchd.restartCommand(empty.deps, ctx, "gateway"), 1);
		ok(empty.stderr.includes("zigmini start"));
		// Work 63902443 (bug 607 sweep): an agent that is not registered stops restart before any launchctl call, and a
		// plist of another package refuses restart of that agent before any launchctl call too.
		deepStrictEqual([empty.calls, empty.sleeps], [[], []]);
		const foreign = fakeSystem({ files: { ...Object.fromEntries(fake.files), [GATEWAY_PLIST]: legacyPlist("/repo") }, loaded: Object.fromEntries(fake.loaded) });
		strictEqual(await launchd.restartCommand(foreign.deps, ctx, "gateway"), 1);
		strictEqual(await launchd.restartCommand(foreign.deps, ctx, undefined), 1);
		deepStrictEqual(foreign.calls, []);
		ok(foreign.stderr.includes(launchd.LEGACY_REFUSAL) && foreign.stderr.includes(`이 패키지가 만든 plist가 아닙니다: ${GATEWAY_PLIST}`), foreign.stderr);
		// Another home holds the gateway's registration (test/unit/service-watch.guards.ts has every case of it).
		const held = fakeSystem({ files: Object.fromEntries(fake.files), loaded: Object.fromEntries(fake.loaded), registeredFrom: { "com.zigmini.qa-9.gateway": "/other-home/gateway.plist" } });
		deepStrictEqual([await launchd.restartCommand(held.deps, ctx, "gateway"), await launchd.startCommand(held.deps, ctx), await launchd.stopCommand(held.deps, ctx, false)], [1, 1, 1]);
		const failing = fakeSystem({ files: { [BRIDGE_PLIST]: launchd.plistXml(launchd.agentSpec(ctx, "bridge", {})) }, bootstrapFailures: 10 });
		strictEqual(await launchd.restartCommand(failing.deps, ctx, "bridge"), 1);
		strictEqual(failing.healthCalls, 0);
	} },
	{ name: "838 the context of a command follows config.env, stays at the home whose file it read, and goes on past a broken line", run: ({ launchd }) => withConfig((home, write) => {
		const env = { HOME: "/u", ZIGMINI_HOME: home, ZGW_PORT: "18180", ZGW_STT_PORT: "18183", PATH: "/shell" };
		const ports = () => launchd.systemContext(env).paths.ports;
		deepStrictEqual([launchd.systemContext(env).env, ports().web], [env, 18180]);
		write("ZGW_PORT=18700\nZGW_LAN_PORT=18701\nPATH=/service\nZIGMINI_LAUNCHD_PREFIX=com.zigmini.qa-838\n");
		const ctx = launchd.systemContext(env);
		deepStrictEqual([ctx.paths.ports.web, ctx.paths.ports.app, ctx.paths.ports.appTls, ctx.paths.ports.stt, ctx.paths.launchdPrefix], [18700, 18701, 18702, 18183, "com.zigmini.qa-838"]);
		deepStrictEqual([ctx.env.ZGW_PORT, ctx.env.ZGW_LAN_PORT, ctx.env.PATH], ["18700", "18701", "/service"]);
		// Another home, or another user's folder, in the file is not where this command looks.
		write("ZIGMINI_HOME=/other\nZGW_HOME=/other\nHOME=/other\nZGW_PORT=18700\n");
		const moved = launchd.systemContext(env);
		deepStrictEqual([moved.paths.home, moved.env.ZIGMINI_HOME, moved.userHome, moved.paths.ports.web], [home, home, "/u", 18700]);
		const { ZIGMINI_HOME: _home, ...bare } = env;
		strictEqual(launchd.systemContext({ ...bare, ZGW_HOME: home }).paths.home, home);
		write("ZGW_STT_PORT=18703\nbroken-ghp_secret\nZGW_PORT=18700\n");
		deepStrictEqual([ports().stt, ports().web], [18703, 18700]);
		throws(() => launchd.parseConfigEnv("A=1\nbroken\nB=2\nworse\n"), (error: Error) => error instanceof launchd.ConfigEnvError && error.message.includes("config.env 2번째 줄"));
		rmSync(join(home, "config.env"));
		mkdirSync(join(home, "config.env"));
		throws(ports, "a file that cannot be read is no broken line");
	}) },
	{ name: "838 a bad port or a broken line of config.env stops start and restart by name, and neither stop nor status", run: ({ launchd }) => withConfig(async (home, write) => {
		const env = { ...QA_ENV, ZIGMINI_HOME: home };
		const run = async (command: (deps: LaunchdModule.LaunchdDeps, ctx: Ctx) => Promise<number>) => {
			const fake = fakeSystem({ files: { [join(home, "config.env")]: readFileSync(join(home, "config.env"), "utf8") } });
			const code = await command(fake.deps, launchd.systemContext(env));
			return { code, said: fake.stderr, touched: fake.calls.length + fake.writes.length };
		};
		const start = (deps: LaunchdModule.LaunchdDeps, ctx: Ctx) => launchd.startCommand(deps, ctx, "darwin");
		const restart = (deps: LaunchdModule.LaunchdDeps, ctx: Ctx) => launchd.restartCommand(deps, ctx, undefined, "darwin");
		for (const [text, code, name] of [["ZGW_PORT=abc\n", 2, "ZGW_PORT"], ["ZGW_LAN_PORT=70000\n", 2, "ZGW_LAN_PORT"], ["ZGW_PORT=18700\nbroken\n", 1, "config.env 2"]] as const) {
			write(text);
			for (const command of [start, restart]) {
				const refused = await run(command);
				deepStrictEqual([refused.code, refused.said.includes(name), refused.touched], [code, true, 0], `${text} ${refused.said}`);
			}
			strictEqual((await run((deps, ctx) => launchd.stopCommand(deps, ctx, false, "darwin"))).code, 0, text);
			strictEqual((await run((deps, ctx) => launchd.statusCommand(deps, ctx, "darwin"))).said, "", text);
		}
	}) },
	{ name: "840 restart registers a service again when config.env changed, waits on the port it then has, and only kickstarts it otherwise", run: ({ launchd }) => withConfig(async (home, write) => {
		const fake = fakeSystem();
		const asked: string[] = [];
		const deps: LaunchdModule.LaunchdDeps = { ...fake.deps, health: async (url) => { asked.push(url); return READY; },
			readText: (path) => path === join(home, "config.env") ? readFileSync(path, "utf8") : fake.deps.readText(path) };
		const context = () => ({ ...launchd.systemContext({ ...QA_ENV, ZIGMINI_HOME: home }), packageRoot: PKG });
		const run = async (command: "start" | "gateway" | "bridge" | undefined) => {
			for (const seen of [fake.calls, fake.writes, asked]) seen.length = 0;
			strictEqual(command === "start" ? await launchd.startCommand(deps, context(), "darwin") : await launchd.restartCommand(deps, context(), command, "darwin"), 0, fake.stderr);
			return { calls: fake.calls.filter((call) => !call.startsWith("print ")), writes: [...fake.writes] };
		};
		const job = (name: string) => `gui/501/com.zigmini.qa-9.${name}`;
		const again = (name: string, plist: string) => [`bootout ${job(name)}`, `bootstrap gui/501 ${plist}`];
		const [bridge, gateway] = [() => fake.files.get(BRIDGE_PLIST)!, () => fake.files.get(GATEWAY_PLIST)!];
		write("ZGW_PORT=18700\nZGW_OLD=1\n");
		await run("start");
		deepStrictEqual(await run(undefined), { calls: [`kickstart -k ${job("bridge")}`, `kickstart -k ${job("gateway")}`], writes: [] });

		write("ZGW_PORT=18800\nZGW_NEW=2\n");
		deepStrictEqual(await run(undefined), { calls: [...again("bridge", BRIDGE_PLIST), ...again("gateway", GATEWAY_PLIST)], writes: [BRIDGE_PLIST, GATEWAY_PLIST] });
		for (const plist of [bridge(), gateway()]) ok(plist.includes("<key>ZGW_PORT</key>\n\t\t<string>18800<") && plist.includes("ZGW_NEW") && !plist.includes("ZGW_OLD"), plist);
		deepStrictEqual(asked, ["http://127.0.0.1:18800/api/health"]);

		// One service alone: the other keeps its process and its registration.
		write("ZGW_PORT=18800\nZGW_NEW=3\n");
		const kept = fake.loaded.get("com.zigmini.qa-9.bridge");
		deepStrictEqual(await run("gateway"), { calls: again("gateway", GATEWAY_PLIST), writes: [GATEWAY_PLIST] });
		deepStrictEqual([fake.loaded.get("com.zigmini.qa-9.bridge"), bridge().includes("<string>2<"), gateway().includes("<string>3<")], [kept, true, true]);
		deepStrictEqual(await run("bridge"), { calls: again("bridge", BRIDGE_PLIST), writes: [BRIDGE_PLIST] });

		// The app port concerns the gateway alone, so the bridge's plist follows without a reload and a later start leaves its work alone.
		write("ZGW_PORT=18800\nZGW_NEW=3\nZGW_LAN_PORT=18801\n");
		deepStrictEqual(await run("gateway"), { calls: again("gateway", GATEWAY_PLIST), writes: [GATEWAY_PLIST, BRIDGE_PLIST] });
		deepStrictEqual(await run("start"), { calls: [`kickstart ${job("bridge")}`, `kickstart ${job("gateway")}`], writes: [] });

		fake.loaded.delete("com.zigmini.qa-9.gateway");
		write("ZGW_PORT=18800\nZGW_NEW=4\n");
		deepStrictEqual(await run("gateway"), { calls: [`bootstrap gui/501 ${GATEWAY_PLIST}`], writes: [GATEWAY_PLIST] });
		ok(gateway().includes("<string>4<"));
	}) },
	{ name: "only-launchds-own-code-for-a-missing-job-says-that-it-has-none", run: ({ launchd }) => {
		const seen = (code: number) => launchd.agentState({ ...fakeSystem().deps, launchctl: () => ({ code, stdout: "", stderr: "" }) }, context(), "com.zigmini.qa-9.updater");
		deepStrictEqual([113, 112, 1].map((code) => [seen(code).loaded, seen(code).known]), [[false, true], [false, false], [false, false]]);
	} },
	{ name: "status-shows-each-agent-and-health-and-is-0-only-when-all-are-up", run: async ({ launchd }) => {
		const ctx = context();
		const up = fakeSystem();
		await launchd.startCommand(up.deps, ctx);
		const [bridgePid, gatewayPid] = [up.loaded.get("com.zigmini.qa-9.bridge"), up.loaded.get("com.zigmini.qa-9.gateway")];
		const status = async (fake: ReturnType<typeof fakeSystem>) => {
			const before = fake.stdout.length;
			const code = await launchd.statusCommand(fake.deps, ctx);
			return [code, fake.stdout.slice(before)] as const;
		};
		deepStrictEqual(await status(up), [0, `com.zigmini.qa-9.gateway: 실행 중 (pid ${gatewayPid})\ncom.zigmini.qa-9.bridge: 실행 중 (pid ${bridgePid})\nhealth: HTTP 200, omo=ready, voice=off\n`]);
		const files = Object.fromEntries(up.files);
		const loaded = Object.fromEntries(up.loaded);
		deepStrictEqual((await status(fakeSystem({ files, loaded, health: () => ({ status: 503, omo: "ready", voice: null }) })))[0], 1);
		deepStrictEqual(await status(fakeSystem({ files, loaded, health: () => ({ status: 200, omo: "connecting", voice: "on" }) })),
			[1, `com.zigmini.qa-9.gateway: 실행 중 (pid ${gatewayPid})\ncom.zigmini.qa-9.bridge: 실행 중 (pid ${bridgePid})\nhealth: HTTP 200, omo=connecting, voice=on\n`]);
		deepStrictEqual(await status(fakeSystem({ files, loaded: { ...loaded, "com.zigmini.qa-9.bridge": null } })),
			[1, `com.zigmini.qa-9.gateway: 실행 중 (pid ${gatewayPid})\ncom.zigmini.qa-9.bridge: 멈춤 (마지막 종료 코드 78: EX_CONFIG)\nhealth: HTTP 200, omo=ready, voice=off\n`]);
		deepStrictEqual(await status(fakeSystem({ files: { [BRIDGE_PLIST]: files[BRIDGE_PLIST]! }, loaded: { "com.zigmini.qa-9.gateway": 5 }, health: () => null })),
			[1, "com.zigmini.qa-9.gateway: 실행 중 (pid 5)\ncom.zigmini.qa-9.bridge: 멈춤\nhealth: 응답 없음 (http://127.0.0.1:18180/api/health)\n"]);
		deepStrictEqual((await status(fakeSystem({ files: { ...files, [GATEWAY_PLIST]: legacyPlist("/repo") }, loaded })))[0], 1);
		deepStrictEqual(await status(fakeSystem({ files: { [GATEWAY_PLIST]: legacyPlist("/repo") }, health: () => ({ status: 200, omo: null, voice: null }) })),
			[1, `com.zigmini.qa-9.gateway: 이 패키지의 에이전트가 아님 (${launchd.LEGACY_REFUSAL})\ncom.zigmini.qa-9.bridge: 등록 안 됨\nhealth: HTTP 200, omo=?, voice=?\n`]);
	} },
	{ name: "the-cli-dispatches-only-the-service-commands-and-rejects-extra-arguments", run: async ({ main }) => {
		const ctx = context();
		const fake = fakeSystem();
		strictEqual(await main.runCommand(["start"], fake.deps, ctx), 0);
		strictEqual(await main.runCommand(["status"], fake.deps, ctx), 0);
		const kicks = fake.calls.length;
		strictEqual(await main.runCommand(["restart", "gateway"], fake.deps, ctx), 0);
		deepStrictEqual(fake.calls.slice(kicks).filter((call) => call.startsWith("kickstart")), ["kickstart -k gui/501/com.zigmini.qa-9.gateway"]);
		strictEqual(await main.runCommand(["restart"], fake.deps, ctx), 0);
		strictEqual(await main.runCommand(["stop"], fake.deps, ctx), 0);
		deepStrictEqual(fake.removed, []);
		strictEqual(await main.runCommand(["stop", "--uninstall"], fake.deps, ctx), 0);
		deepStrictEqual(fake.removed, [GATEWAY_PLIST, BRIDGE_PLIST]);
		for (const argv of [["start", "x"], ["status", "-v"], ["stop", "--force"], ["stop", "--uninstall", "x"], ["restart", "gateway", "bridge"], ["pair", "x"], ["pair", "--apk", "x"], ["pair", "x", "--apk"]]) {
			const bad = fakeSystem();
			strictEqual(await main.runCommand(argv, bad.deps, ctx), 2, argv.join(" "));
			deepStrictEqual(bad.calls, [], argv.join(" "));
			ok(bad.stderr.startsWith(`잘못된 인자: ${argv.join(" ")}`));
		}
		for (const argv of [[], ["--version"], ["--help"], ["setup"], ["bogus"]]) strictEqual(await main.runCommand(argv, fakeSystem().deps, ctx), null);
	} },
	{ name: "pair-asks-the-web-port-for-a-token-and-fails-with-the-connection-hint-when-no-gateway-listens", run: async ({ main }) => {
		const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
		const closedPort = probe.port!;
		probe.stop(true);
		const fake = fakeSystem();
		strictEqual(await main.runCommand(["pair"], fake.deps, context({ ...QA_ENV, ZGW_PORT: String(closedPort) })), 1);
		deepStrictEqual(fake.calls, []);
		strictEqual(fake.stderr, "폰 등록 QR을 만들지 못했습니다: 게이트웨이에 연결하지 못했습니다. `zigmini start`로 시작한 뒤 다시 하세요.\n");
		// `pair --apk` (Todo 20) is accepted and asks for the APK link, not the enrollment token.
		const apk = fakeSystem();
		strictEqual(await main.runCommand(["pair", "--apk"], apk.deps, context({ ...QA_ENV, ZGW_PORT: String(closedPort) })), 1, apk.stderr);
		deepStrictEqual(apk.calls, []);
		strictEqual(apk.stderr, "앱 내려받기 QR을 만들지 못했습니다: 게이트웨이에 연결하지 못했습니다. `zigmini start`로 시작한 뒤 다시 하세요.\n");
	} },
	{ name: "start-stop-and-restart-end-with-1-and-change-nothing-while-another-install-holds-the-gateway", run: async ({ launchd }) => {
		const commands: Readonly<Record<string, (deps: LaunchdModule.LaunchdDeps) => Promise<number>>> = {
			start: (deps) => launchd.startCommand(deps, context()), stop: (deps) => launchd.stopCommand(deps, context(), false), restart: (deps) => launchd.restartCommand(deps, context(), undefined),
		};
		for (const [name, command] of Object.entries(commands)) {
			const fake = fakeSystem({ files: { [GATEWAY_PLIST]: EXPECTED_GATEWAY_PLIST, [BRIDGE_PLIST]: launchd.plistXml(launchd.agentSpec(context(), "bridge", {})) },
				loaded: { "com.zigmini.qa-9.gateway": 7, "com.zigmini.qa-9.bridge": 8 }, registeredFrom: { "com.zigmini.qa-9.gateway": "/other-home/gateway.plist" } });
			strictEqual(await command(fake.deps), 1, name);
			deepStrictEqual([fake.writes, fake.removed, fake.calls.filter((call) => !call.startsWith("print "))], [[], [], []], name);
		}
	} },
	...borrowed(windowsServices, ({ launchd }: Modules) => ({ launchd }),
		"start-brings-the-supervisor-up-and-leaves-running-services-alone",
		"start-starts-a-stopped-service-and-reports-a-supervisor-that-never-answers",
		"a-slow-first-engine-start-is-no-reason-to-advise-a-new-install-before-a-minute",
		"stop-ends-every-service-also-those-of-a-dead-supervisor-and-keeps-the-sign-in-start",
		"restart-asks-for-the-named-services-and-needs-a-running-supervisor",
		"840-restart-hands-a-changed-service-its-new-settings-and-leaves-the-other-alone",
		"status-needs-both-services-and-the-health",
		"the-jobs-run-once-beside-the-services-and-never-bring-a-supervisor-up",
		"the-restarter-restarts-the-gateway-alone-with-the-settings-read-again"),
	...borrowed(portFollow, ({ launchd }: Modules) => ({ launchd }),
		"842 restart and start move the saved bridge port to config.env and connect the gateway again",
		"842 a gateway whose registration already has the new port is restarted all the same when the bridge moves",
		"842 the port stays, with the reason, while two bridges run, while ZGW_OMO_URL names another address, and when only the gateway restarts",
		"842 without a slot record the gateway alone stays with the bridge that runs, and restart bridge takes it along"),
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/launchd.ts", anchor: "export function bridgeAgents(" },
	{ file: "src/cli/launchd.ts", anchor: "export function slotBridgeSpec(" },
	{ file: "src/cli/launchd.ts", anchor: "export const THROTTLE_SECONDS", lines: 8 },
	{ file: "src/cli/launchd.ts", anchor: "export function agentLabel(" },
	{ file: "src/cli/launchd.ts", anchor: "export function bunInstallRoot(" },
	{ file: "src/cli/launchd.ts", anchor: "export function readConfigEnv(" },
	{ file: "src/cli/launchd.ts", anchor: "export function parseConfigEnv(" },
	{ file: "src/cli/launchd.ts", anchor: "export function systemContext(" },
	{ file: "src/cli/launchd.ts", anchor: "async function applyAgent(" },
	{ file: "src/cli/launchd.ts", anchor: "export function badPort(" },
	{ file: "src/cli/launchd.ts", anchor: "export function serviceEnvironment(" },
	{ file: "src/cli/launchd.ts", anchor: "export function agentSpec(" },
	{ file: "src/cli/launchd.ts", anchor: "export function plistXml(" },
	{ file: "src/cli/launchd.ts", anchor: "export function protectedFolder(" },
	{ file: "src/cli/launchd.ts", anchor: "export function ownership(" },
	{ file: "src/cli/launchd.ts", anchor: "export function agentState(" },
	{ file: "src/cli/launchd.ts", anchor: "function foreignAgents(" },
	{ file: "src/cli/launchd.ts", anchor: "function prepare(" },
	{ file: "src/cli/launchd.ts", anchor: "async function bootstrap(" },
	{ file: "src/cli/launchd.ts", anchor: "export async function waitReady(" },
	{ file: "src/cli/launchd.ts", anchor: "async function finishReady(" },
	{ file: "src/cli/launchd.ts", anchor: "export async function startCommand(" },
	{ file: "src/cli/launchd.ts", anchor: "function withDescendants(" },
	{ file: "src/cli/launchd.ts", anchor: "export function ownProcess(" },
	{ file: "src/cli/launchd.ts", anchor: "function signalOwn(" },
	{ file: "src/cli/launchd.ts", anchor: "async function waitGone(" },
	{ file: "src/cli/launchd.ts", anchor: "export async function stopCommand(" },
	{ file: "src/cli/launchd.ts", anchor: "export async function restartCommand(" },
	{ file: "src/cli/launchd.ts", anchor: "export async function statusCommand(" },
	{ file: "src/cli/main.ts", anchor: "export async function runCommand(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	launchd: await import(join(src, "cli", "launchd.ts")) as Modules["launchd"],
	main: await import(join(src, "cli", "main.ts")) as Modules["main"],
});
