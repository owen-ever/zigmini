import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, win32 } from "node:path";
import type * as OmoAi from "../../src/engine/omo-ai.ts";
import type * as Ready from "../../src/engine/ready.ts";
import type * as GitBash from "../../src/engine/git-bash.ts";
import type * as Accounts from "../../src/model-accounts.ts";
import type * as Platform from "../../src/runtime/platform.ts";
import type * as Paths from "../../src/runtime/paths.ts";
import type * as WindowsProcess from "../../src/runtime/windows-process.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

/** Improvement 700: the bridge's Windows start and connect branches, driven on a Mac by passing "win32" in. */
interface Modules {
	readonly omo: typeof OmoAi;
	readonly ready: typeof Ready;
	readonly gitBash: typeof GitBash;
	readonly accounts: typeof Accounts;
	readonly platform: typeof Platform;
	readonly paths: typeof Paths;
	readonly windowsProcess: typeof WindowsProcess;
}

/** Records what askEngine asked for, without signalling or starting anything. */
function signalLog(): { calls: unknown[][]; signals: Ready.EngineSignals } {
	const calls: unknown[][] = [];
	return { calls, signals: { kill: (pid, signal) => { calls.push(["kill", pid, signal]); } } };
}

/** A host whose exit code turns non-null after `exitAfter` sleeps, and a sleep that only counts. */
function fakeHost(exitAfter = Infinity): { host: { exitCode: number | null }; sleep: () => Promise<void>; sleeps: () => number } {
	const host: { exitCode: number | null } = { exitCode: null };
	let count = 0;
	return { host, sleeps: () => count, sleep: async () => {
		count++;
		if (count >= exitAfter) host.exitCode = 3;
	} };
}

function withoutOmoBin<T>(run: () => T): T {
	const saved = process.env.ZGW_OMO_BIN;
	delete process.env.ZGW_OMO_BIN;
	try { return run(); } finally { if (saved !== undefined) process.env.ZGW_OMO_BIN = saved; }
}

const ARGS = { socket: "C:\\z\\run\\omo-rpc.sock", sessionDir: "C:\\z\\sessions", extensions: ["C:\\pkg\\model-control.ts"] };
const LAUNCH_ARGS = ["--mode", "rpc", "--listen", "unix://C:\\z\\run\\omo-rpc.sock", "--session-dir", "C:\\z\\sessions", "-e", "C:\\pkg\\model-control.ts"];

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "windows-waits-for-a-connection-and-closes-it-while-a-mac-waits-for-the-file",
		run: async (m) => {
			let attempts = 0;
			let closed = 0;
			const connect = async () => {
				attempts++;
				if (attempts < 3) throw Object.assign(new Error("connect ENOENT"), { code: "ENOENT" });
				return { destroy: () => { closed++; } };
			};
			// No socket file ever appears on Windows: a file check there would wait the full minute.
			const fake = fakeHost();
			await m.ready.waitForEngine(fake.host, m.ready.engineProbe("C:\\z\\run\\omo-rpc.sock", connect, "win32", () => false), fake.sleep);
			deepStrictEqual([attempts, closed, fake.sleeps()], [3, 1, 2]);
			let checks = 0;
			const mac = fakeHost();
			await m.ready.waitForEngine(mac.host, m.ready.engineProbe("/z/run/omo-rpc.sock", async () => {
				throw new Error("mac_must_not_connect");
			}, "darwin", () => ++checks >= 4), mac.sleep);
			deepStrictEqual([checks, mac.sleeps()], [4, 3]);
		},
	},
	{
		name: "the-wait-ends-early-when-the-engine-exits-and-after-600-tries-otherwise",
		run: async (m) => {
			for (const platform of ["win32", "darwin"]) {
				const exiting = fakeHost(5);
				await rejects(m.ready.waitForEngine(exiting.host, m.ready.engineProbe("C:\\s", async () => { throw new Error("down"); }, platform, () => false),
					exiting.sleep), { message: "omo rpc host exited with 3" });
				strictEqual(exiting.sleeps(), 5);
			}
			const slow = fakeHost();
			await rejects(m.ready.waitForEngine(slow.host, m.ready.engineProbe("C:\\s", async () => { throw new Error("connect ENOENT C:\\s"); }, "win32", () => true),
				slow.sleep), { message: "omo rpc host did not accept a connection within 60s: connect ENOENT C:\\s" });
			strictEqual(slow.sleeps(), 600);
			const mac = fakeHost();
			await rejects(m.ready.waitForEngine(mac.host, m.ready.engineProbe("/s", async () => { throw new Error("x"); }, "darwin", () => false), mac.sleep),
				{ message: "omo rpc socket did not appear within 60s" });
			strictEqual(mac.sleeps(), 600);
		},
	},
	{
		name: "engine-path-uses-the-platform-delimiter-and-the-windows-bin-folder",
		run: (m) => {
			strictEqual(m.omo.engineSearchPath("C:\\z\\omo\\current\\node_modules\\omo-ai\\bin\\omo.js", "C:\\Bun;C:\\Windows\\System32", "C:\\pkg\\bin", "win32"),
				"C:\\z\\omo\\current\\node_modules\\.bin;C:\\z\\omo\\current\\node_modules\\omo-ai\\node_modules\\.bin;C:\\Bun;C:\\Windows\\System32;C:\\pkg\\bin");
			strictEqual(m.omo.engineSearchPath("/z/omo/current/node_modules/.bin/omo", "/opt/bun:/usr/bin", "/pkg/bin", "darwin"),
				"/z/omo/current/node_modules/.bin:/z/omo/current/node_modules/omo-ai/node_modules/.bin:/opt/bun:/usr/bin:/pkg/bin");
		},
	},
	{
		name: "windows-always-starts-bun-with-the-engine-script-unless-a-candidate-is-explicit",
		run: (m) => withoutOmoBin(() => {
			const root = "C:\\z\\omo\\5.1.79";
			for (const kind of ["checkout", "npm"] as const) {
				deepStrictEqual(m.omo.omoAi.launchCommand({ ...ARGS, home: "C:\\z", kind, bun: "C:\\Bun\\bun.exe", engineRoot: root }, "win32"),
					["C:\\Bun\\bun.exe", m.omo.engineExecutable(root, "win32"), ...LAUNCH_ARGS]);
			}
			deepStrictEqual(m.omo.omoAi.launchCommand({ ...ARGS, home: "C:\\z", kind: "checkout", bun: "C:\\Bun\\bun.exe", bin: "C:\\cand\\omo.exe" }, "win32"),
				["C:\\cand\\omo.exe", ...LAUNCH_ARGS]);
			process.env.ZGW_OMO_BIN = "C:\\cand\\omo.exe";
			try {
				deepStrictEqual(m.omo.omoAi.launchCommand({ ...ARGS, home: "C:\\z", kind: "npm", bun: "C:\\Bun\\bun.exe", engineRoot: root }, "win32"),
					[m.omo.engineExecutable(root, "win32"), ...LAUNCH_ARGS]);
			} finally { delete process.env.ZGW_OMO_BIN; }
			// A Mac checkout runs the .bin link itself.
			deepStrictEqual(m.omo.omoAi.launchCommand({ ...ARGS, home: "/z", kind: "checkout", bun: "/bun", engineRoot: "/z/omo/5.1.79" }, "darwin"),
				["/z/omo/5.1.79/node_modules/.bin/omo", ...LAUNCH_ARGS]);
		}),
	},
	{
		name: "windows-pins-the-engine-script-and-a-mac-the-bin-link",
		run: (m) => withoutOmoBin(() => {
			const home = mkdtempSync(join(tmpdir(), "zgw-winbin-"));
			try {
				const script = m.omo.engineExecutable(join(home, "omo", "current"), "win32");
				mkdirSync(dirname(script), { recursive: true });
				writeFileSync(script, "");
				strictEqual(m.omo.omoAi.binPath(home, undefined, "win32"), script);
				let refused = "";
				try { m.omo.omoAi.binPath(home, undefined, "darwin"); } catch (error) { refused = String(error); }
				strictEqual(refused.includes("gateway OMO is not pinned"), true);
			} finally { rmSync(home, { recursive: true, force: true }); }
		}),
	},
	{
		name: "git-bash-is-found-in-each-place-and-never-the-wsl-bash",
		run: (m) => {
			const find = (env: Record<string, string>, files: readonly string[]) => m.gitBash.findGitBash(env, (path) => files.includes(path));
			strictEqual(find({ SENPI_GIT_BASH_PATH: "D:\\Tools\\Git\\bin\\bash.exe", ProgramFiles: "C:\\Program Files" },
				["D:\\Tools\\Git\\bin\\bash.exe", "C:\\Program Files\\Git\\bin\\bash.exe"]), "D:\\Tools\\Git\\bin\\bash.exe");
			strictEqual(find({ SENPI_GIT_BASH_PATH: "D:\\gone\\bash.exe", ProgramFiles: "C:\\Program Files" },
				["C:\\Program Files\\Git\\bin\\bash.exe"]), "C:\\Program Files\\Git\\bin\\bash.exe");
			strictEqual(find({ "ProgramFiles(x86)": "C:\\Program Files (x86)" }, ["C:\\Program Files (x86)\\Git\\bin\\bash.exe"]),
				"C:\\Program Files (x86)\\Git\\bin\\bash.exe");
			strictEqual(find({ LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local" }, ["C:\\Users\\u\\AppData\\Local\\Programs\\Git\\bin\\bash.exe"]),
				"C:\\Users\\u\\AppData\\Local\\Programs\\Git\\bin\\bash.exe");
			// Windows variable names ignore case, and Git's cmd folder is what its installer puts on PATH.
			strictEqual(find({ Path: "C:\\Windows\\System32;E:\\Git\\cmd" }, ["E:\\Git\\cmd\\git.exe", "E:\\Git\\bin\\bash.exe", "C:\\Windows\\System32\\bash.exe"]),
				"E:\\Git\\bin\\bash.exe");
			strictEqual(find({ path: "E:\\Git\\mingw64\\bin" }, ["E:\\Git\\mingw64\\bin\\git.exe", "E:\\Git\\bin\\bash.exe"]), "E:\\Git\\bin\\bash.exe");
			strictEqual(find({ SENPI_GIT_BASH_PATH: "C:\\Windows\\System32\\bash.exe", Path: "C:\\Windows\\System32" },
				["C:\\Windows\\System32\\bash.exe", "C:\\Windows\\System32\\git.exe"]), undefined);
			strictEqual(find({ Path: "C:\\Windows\\System32;C:\\Bun" }, ["C:\\Windows\\System32\\bash.exe"]), undefined);
			// A bash.exe beside a folder without git.exe is another program's.
			strictEqual(find({ Path: "C:\\Other\\cmd" }, ["C:\\Other\\bin\\bash.exe"]), undefined);
		},
	},
	{
		name: "the-bridge-sets-git-bash-only-on-windows-and-says-so-when-it-is-missing",
		run: (m) => {
			const lines: string[] = [];
			deepStrictEqual(m.gitBash.gitBashEnv({ ProgramFiles: "C:\\Program Files" }, (path) => path === "C:\\Program Files\\Git\\bin\\bash.exe",
				(line) => lines.push(line), "win32"), { SENPI_GIT_BASH_PATH: "C:\\Program Files\\Git\\bin\\bash.exe" });
			strictEqual(lines.length, 0);
			deepStrictEqual(m.gitBash.gitBashEnv({ ProgramFiles: "C:\\Program Files" }, () => false, (line) => lines.push(line), "win32"), {});
			strictEqual(lines.length, 1);
			strictEqual(lines[0]?.includes("SENPI_GIT_BASH_PATH"), true);
			deepStrictEqual(m.gitBash.gitBashEnv({ ProgramFiles: "/x" }, () => { throw new Error("mac_must_not_look"); },
				() => { throw new Error("mac_must_not_log"); }, "darwin"), {});
		},
	},
	{
		name: "agent-dir-and-cwd-follow-the-gateway-on-windows-and-home-on-a-mac",
		run: (m) => {
			for (const env of [{}, { HOME: "C:\\h" }, { ZGW_OMO_AGENT_DIR: "C:\\a" }]) {
				strictEqual(m.ready.bridgeAgentDir(env, "win32"), m.accounts.agentDir(env));
			}
			strictEqual(m.ready.bridgeAgentDir({}, "win32"), join(homedir(), ".omo", "agent"));
			strictEqual(m.ready.bridgeAgentDir({}, "darwin"), join(".", ".omo", "agent"));
			strictEqual(m.ready.bridgeAgentDir({ HOME: "/h" }, "darwin"), "/h/.omo/agent");
			strictEqual(m.ready.bridgeAgentDir({ HOME: "/h", ZGW_OMO_AGENT_DIR: "" }, "darwin"), "");
			strictEqual(m.ready.engineCwd({ HOME: "C:\\h" }, "C:\\z", "win32"), homedir());
			strictEqual(m.ready.engineCwd({ HOME: "/h" }, "/z", "darwin"), "/h");
			strictEqual(m.ready.engineCwd({}, "/z", "darwin"), "/z");
		},
	},
	{
		name: "a-mac-signals-the-engine-as-before-and-windows-asks-its-own-stopper",
		run: async (m) => {
			const running = (pid: number) => ({ pid, exitCode: null });
			const exited = { pid: 43, exitCode: 0 };
			const mac = signalLog();
			strictEqual(await m.ready.askEngine("drain", running(41), null, mac.signals), null);
			strictEqual(await m.ready.askEngine("terminate", running(42), null, mac.signals), null);
			strictEqual(await m.ready.askEngine("drain", exited, null, mac.signals), null);
			strictEqual(await m.ready.askEngine("terminate", exited, null, mac.signals), null);
			deepStrictEqual(mac.calls, [["kill", 41, "SIGUSR1"], ["kill", 42, "SIGTERM"]]);
			const win = signalLog();
			// A terminate runs for up to a minute: the bridge must answer before it is over.
			const stopper = { drain: async () => { win.calls.push(["drain"]); }, terminate: () => { win.calls.push(["terminate"]); return new Promise<void>(() => {}); } };
			strictEqual(await m.ready.askEngine("drain", running(41), stopper, win.signals), null);
			strictEqual(await m.ready.askEngine("terminate", running(42), stopper, win.signals), null);
			strictEqual(await m.ready.askEngine("drain", exited, stopper, win.signals), null);
			strictEqual(await m.ready.askEngine("terminate", exited, stopper, win.signals), null);
			deepStrictEqual(win.calls, [["drain"], ["terminate"]]);
			const refusal = await m.ready.askEngine("drain", running(41), { ...stopper, drain: async () => { throw new Error("disk"); } }, win.signals);
			strictEqual(refusal?.endsWith(": disk"), true);
		},
	},
	{
		// The engine names a Windows pipe sha256(lowercased normalized logical path + secret) and keeps the secret in
		// "<path>.secret" (senpi dist/modes/rpc/socket-transport.js). Two slots stay apart when those paths differ.
		name: "slots-a-and-b-never-share-a-pipe-or-a-secret-file",
		run: (m) => {
			const home = "C:\\Users\\u\\.zigmini";
			const agent = m.ready.bridgeAgentDir({ HOME: "C:\\Users\\u" }, "win32");
			const canonical = (path: string) => win32.normalize(path).toLowerCase();
			const slots = ["a", "b"].map((slot) => {
				const socket = m.paths.runtimePaths({ ZIGMINI_HOME: home, ZGW_RUNTIME_SLOT: slot }, () => false).bridgeSocket;
				const args = m.omo.omoAi.launchArgs({ socket, sessionDir: "C:\\s", extensions: [] });
				const listen = args[args.indexOf("--listen") + 1] ?? "";
				return { socket, listen, pipe: canonical(socket), secret: canonical(`${socket}.secret`) };
			});
			const [a, b] = slots;
			if (a === undefined || b === undefined) throw new Error("two_slots_expected");
			strictEqual(a.pipe.endsWith("\\run\\omo-rpc.sock"), true);
			strictEqual(b.pipe.endsWith("\\run\\omo-rpc-b.sock"), true);
			strictEqual(a.pipe === b.pipe || a.secret === b.secret, false);
			for (const slot of slots) {
				// An empty "unix://" would make the engine use <agent dir>\rpc\rpc.sock: one path for every slot of the home.
				strictEqual(slot.listen, `unix://${slot.socket}`);
				strictEqual(/^[a-z]:\\/.test(slot.pipe), true);
				for (const shared of [home, win32.join(home, "run"), win32.join(agent, "rpc", "rpc.sock")]) strictEqual(slot.pipe === canonical(shared), false);
			}
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	// The Windows lines only: engine-rpc-socket.guards.ts (connectEngineSocket) and engine-adapter.guards.ts (engineSearchPath, binPath) watch the whole functions.
	{ file: "src/engine/omo-ai.ts", anchor: "const rules = platformPath(platform);", lines: 6 },
	{ file: "src/engine/omo-ai.ts", anchor: "export function engineExecutable(" },
	{ file: "src/engine/ready.ts", anchor: "export function bridgeAgentDir(" },
	{ file: "src/engine/ready.ts", anchor: "export async function askEngine(" },
	{ file: "src/engine/git-bash.ts", anchor: "export function findGitBash(" },
];

export const load = async (src: string): Promise<Modules> => ({
	omo: await import(join(src, "engine/omo-ai.ts")),
	ready: await import(join(src, "engine/ready.ts")),
	gitBash: await import(join(src, "engine/git-bash.ts")),
	accounts: await import(join(src, "model-accounts.ts")),
	platform: await import(join(src, "runtime/platform.ts")),
	paths: await import(join(src, "runtime/paths.ts")),
	windowsProcess: await import(join(src, "runtime/windows-process.ts")),
});
