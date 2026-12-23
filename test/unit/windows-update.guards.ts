import { deepStrictEqual, match, ok, rejects, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type * as Stop from "../../src/engine/windows-stop.ts";
import type * as OmoAi from "../../src/engine/omo-ai.ts";
import type * as Resource from "../../src/runtime/resource-sample.ts";
import type * as Trash from "../../src/housekeeping/trash.ts";
import type * as Handoff from "../../src/update/handoff.ts";
import type * as Gc from "../../host/omo-bridge/rpc-host-gc.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 700: the system parts of the Windows update (drain, deadline, memory, leftover engines, Recycle Bin), driven on a
// Mac with "win32" and fake commands. Nothing here starts PowerShell, an engine or a service.

export interface Modules {
	readonly stop: typeof Stop;
	readonly omo: typeof OmoAi;
	readonly resource: typeof Resource;
	readonly trash: typeof Trash;
	readonly handoff: typeof Handoff;
	readonly gc: typeof Gc;
}

const GIB = 1024 ** 3;

async function withDir(body: (dir: string) => void | Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-winup-"));
	try { await body(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Every wait of the code under test, released by the test and never by a clock. */
function waits() {
	const open: { ms: number; end: () => void }[] = [];
	const watchers: (() => void)[] = [];
	return {
		sleep: (ms: number) => new Promise<void>((end) => { open.push({ ms, end }); for (const seen of watchers.splice(0)) seen(); }),
		/** Resolves once a wait of ms is open, and ends it. */
		async end(ms: number): Promise<void> {
			for (;;) {
				const at = open.findIndex((wait) => wait.ms === ms);
				if (at >= 0) return open.splice(at, 1)[0]!.end();
				await new Promise<void>((seen) => { watchers.push(seen); });
			}
		},
	};
}

type Command = { readonly id: string; readonly type: string; readonly sessionId?: string };

/** An engine host over a real local socket: records each command and lets the test answer it. */
async function engine(body: (e: {
	readonly host: { pid: number; exitCode: number | null; exited: Promise<number> };
	readonly seen: Command[];
	readonly calls: string[];
	readonly logs: string[];
	readonly wait: ReturnType<typeof waits>;
	readonly io: Stop.StopIo;
	exit(code: number): void;
}) => Promise<void>, script: { readonly sessions?: () => string[]; readonly onAbort?: (id: string) => object; readonly connectFails?: boolean; readonly requestFails?: boolean } = {}): Promise<void> {
	await withDir(async (dir) => {
		const seen: Command[] = [], calls: string[] = [], logs: string[] = [];
		const sockets = new Set<Socket>();
		const server = createServer((socket) => {
			sockets.add(socket);
			let rest = "";
			socket.on("data", (chunk) => {
				const lines = (rest + chunk).split("\n");
				rest = lines.pop()!;
				for (const line of lines) {
					const command = JSON.parse(line) as Command;
					seen.push(command);
					calls.push(command.type === "abort" ? "abort " + command.sessionId : command.type);
					const answer = command.type === "abort" ? script.onAbort?.(command.sessionId!) ?? { success: true, data: { idle: true } }
						: { success: true, data: { sessions: (script.sessions?.() ?? []).map((sessionId) => ({ sessionId })) } };
					// An event first, and the answer in two pieces: the reader must join lines and skip what it did not ask for.
					const text = JSON.stringify({ type: "session_status", sessionId: "x" }) + "\n" + JSON.stringify({ type: "response", id: command.id, ...answer }) + "\n";
					socket.write(text.slice(0, -9));
					socket.write(text.slice(-9));
				}
			});
			socket.on("error", () => {});
		});
		const path = join(dir, "e.sock");
		await new Promise<void>((listening) => { server.listen(path, listening); });
		const exited = Promise.withResolvers<number>();
		const host = { pid: 77, exitCode: null as number | null, exited: exited.promise };
		const wait = waits();
		const io: Stop.StopIo = {
			connect: async () => {
				calls.push("connect");
				if (script.connectFails) throw new Error("refused");
				const socket = connect(path);
				await new Promise<void>((ready, fail) => { socket.once("connect", ready); socket.once("error", fail); });
				return socket;
			},
			request: async () => { calls.push("request"); if (script.requestFails) throw new Error("disk"); },
			endTree: (pid) => { calls.push("endTree " + pid); },
			sleep: wait.sleep,
			log: (line) => { logs.push(line); },
		};
		const exit = (code: number) => { host.exitCode = code; exited.resolve(code); for (const socket of sockets) socket.destroy(); };
		try { await body({ host, seen, calls, logs, wait, io, exit }); } finally {
			exit(host.exitCode ?? 0);
			await new Promise<void>((closed) => { server.close(() => closed()); });
		}
	});
}

/** The engine's own module, reduced to what the bridge calls (senpi dist/modes/rpc/host-stop-intent.js). */
const INTENT_MODULE = `
import { writeFileSync } from "node:fs";
import { join } from "node:path";
export function hostChildDrainRequestFile(env) {
	return join(env.SENPI_RPC_HOST_DAEMON_DIR, "generations", env.SENPI_RPC_HOST_INSTANCE_ID, "host-drain-request.json");
}
export async function writeDrainRequest(file, request) { writeFileSync(file, JSON.stringify(request)); }
`;

function engineBinary(root: string, module: string | null): string {
	const binary = join(root, "node_modules/omo-ai/bin/omo.js");
	const intent = join(root, "node_modules/@code-yeongyu/senpi/dist/modes/rpc/host-stop-intent.js");
	for (const file of [binary, intent]) mkdirSync(dirname(file), { recursive: true });
	writeFileSync(binary, "");
	if (module !== null) writeFileSync(intent, module);
	return binary;
}

const POWERSHELL = /\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/;

const probe = (...lines: string[]) => [...lines, ""].join("\r\n");
const memory = (free: number) => ({ totalmem: () => 24 * GIB, freemem: () => free });

function trashTools(result: { code?: number; stderr?: string } = {}, env: Record<string, string> = {}) {
	const runs: { argv: readonly string[]; env: Readonly<Record<string, string>> | undefined }[] = [];
	const tools: Trash.TrashTools = { env, exists: () => false,
		run: async (argv: readonly string[], extra?: Readonly<Record<string, string>>) => { runs.push({ argv, env: extra }); return { code: result.code ?? 0, stderr: result.stderr ?? "" }; } };
	return { runs, tools };
}

const OMO = "C:\\Users\\u v\\.zigmini\\omo";
const hostLine = (pid: number, ppid: number, command: string, seconds = 3_725) => [pid, ppid, 2048, seconds, Buffer.from(command).toString("base64")].join(" ");
const hostCommand = (version: string, root = OMO) => '"C:\\Bun\\bun.exe" "' + root + "\\" + version + '\\node_modules\\omo-ai\\bin\\omo.js" --mode rpc --listen unix://C:\\s.sock';

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "each-slot-and-generation-gets-its-own-request-folder-before-the-engine-starts",
		run: (m) => withDir((run) => {
			const a = m.stop.createDrainFolder(run, "a", "one");
			const b = m.stop.createDrainFolder(run, "b", "one");
			deepStrictEqual(a.env, { SENPI_RPC_HOST_DAEMON_DIR: join(run, "engine"), SENPI_RPC_HOST_INSTANCE_ID: "one" });
			deepStrictEqual(b.env, { SENPI_RPC_HOST_DAEMON_DIR: join(run, "engine-b"), SENPI_RPC_HOST_INSTANCE_ID: "one" });
			deepStrictEqual([a.dir, b.dir], [join(run, "engine/generations/one"), join(run, "engine-b/generations/one")]);
			ok(existsSync(a.dir) && existsSync(b.dir));
		}),
	},
	{
		name: "an-ended-generation-loses-its-folder-and-the-other-slot-and-the-running-one-keep-theirs",
		run: (m) => withDir((run) => {
			const [old, now, other] = [m.stop.createDrainFolder(run, "a", "old"), m.stop.createDrainFolder(run, "a", "now"), m.stop.createDrainFolder(run, "b", "old")];
			const claims = join(run, "engine/reservations");
			mkdirSync(claims);
			const logs: string[] = [];
			m.stop.clearDrainFolders(run, "a", "now", (line) => logs.push(line));
			deepStrictEqual([old, now, other].map((folder) => existsSync(folder.dir)), [false, true, true]);
			m.stop.removeDrainFolder(now.dir, (line) => logs.push(line));
			m.stop.removeDrainFolder(now.dir, (line) => logs.push(line));
			deepStrictEqual([readdirSync(join(run, "engine/generations")), existsSync(claims), logs], [[], true, []]);
		}),
	},
	{
		name: "the-drain-request-goes-through-the-engine-s-own-writer-into-the-folder-of-its-generation",
		run: (m) => withDir(async (root) => {
			const folder = m.stop.createDrainFolder(join(root, "run"), "b", "gen-1");
			await m.stop.writeEngineDrainRequest(engineBinary(join(root, "good"), INTENT_MODULE), folder.env);
			deepStrictEqual(JSON.parse(readFileSync(join(folder.dir, "host-drain-request.json"), "utf8")),
				{ sender: { pid: process.pid, kind: "handoff" }, reason: "zigmini_update" });
			await rejects(m.stop.writeEngineDrainRequest(engineBinary(join(root, "none"), null), folder.env), { message: "engine_drain_module_missing" });
			for (const [name, module] of [["no-writer", "export function hostChildDrainRequestFile() {}"], ["no-path", "export function writeDrainRequest() {}"]] as const) {
				await rejects(m.stop.writeEngineDrainRequest(engineBinary(join(root, name), module), folder.env), { message: "engine_drain_module_invalid" });
			}
		}),
	},
	{
		// A draining engine refuses new connections, so the one that carries the aborts must be accepted before the request is written.
		name: "the-control-connection-is-answered-before-the-drain-is-requested",
		run: (m) => engine(async ({ host, calls, io }) => {
			await new m.stop.WindowsEngineStop(host, io).drain();
			deepStrictEqual(calls, ["connect", "list_sessions", "request"]);
		}),
	},
	{
		name: "a-drain-is-requested-without-a-control-connection-and-a-failed-request-is-reported",
		run: async (m) => {
			await engine(async ({ host, calls, logs, io }) => {
				await new m.stop.WindowsEngineStop(host, io).drain();
				deepStrictEqual([calls, logs.length], [["connect", "request"], 1]);
			}, { connectFails: true });
			await engine(async ({ host, wait, io, calls }) => {
				const drained = new m.stop.WindowsEngineStop(host, { ...io, connect: () => new Promise(() => {}) }).drain();
				await wait.end(m.stop.CONTROL_WAIT_MS);
				await drained;
				deepStrictEqual(calls, ["request"]);
			});
			await engine(async ({ host, io }) => {
				await rejects(new m.stop.WindowsEngineStop(host, io).drain(), { message: "disk" });
			}, { requestFails: true });
		},
	},
	{
		name: "terminate-aborts-every-open-session-over-the-early-connection-and-lets-the-engine-end-by-itself",
		run: (m) => {
			let left = ["s1", "s2"];
			return engine(async ({ host, seen, calls, wait, io, exit }) => {
				const stop = new m.stop.WindowsEngineStop(host, io);
				await stop.drain();
				calls.length = 0;
				const ended = stop.terminate();
				await wait.end(m.stop.ABORT_AGAIN_MS);
				deepStrictEqual(calls.slice(0, 4), ["request", "list_sessions", "abort s1", "abort s2"]);
				deepStrictEqual(seen.filter((command) => command.type === "abort").map(({ id: _id, ...rest }) => rest).slice(0, 2),
					["s1", "s2"].map((sessionId) => ({ type: "abort", sessionId, awaitIdle: true, graceMs: m.stop.ABORT_GRACE_MS })));
				strictEqual((seen[0] as unknown as { include_workers: boolean }).include_workers, true);
				left = ["s2"];
				await wait.end(m.stop.ABORT_AGAIN_MS);
				deepStrictEqual(calls.slice(4), ["list_sessions", "abort s2"]);
				exit(0);
				await ended;
				ok(!calls.some((call) => call.startsWith("endTree")) && calls.filter((call) => call === "connect").length === 0);
			}, { sessions: () => left });
		},
	},
	{
		name: "a-refused-abort-does-not-stop-the-others-or-the-next-round",
		run: (m) => engine(async ({ host, calls, logs, wait, io, exit }) => {
			const ended = new m.stop.WindowsEngineStop(host, io).terminate();
			await wait.end(m.stop.ABORT_AGAIN_MS);
			await wait.end(m.stop.ABORT_AGAIN_MS);
			strictEqual(calls.filter((call) => call === "abort good").length, 2);
			ok(logs.some((line) => line.includes("bad") && line.includes("session_not_found")));
			exit(0);
			await ended;
		}, { sessions: () => ["bad", "good"], onAbort: (id) => id === "bad" ? { success: false, error: "session_not_found" } : { success: true } }),
	},
	{
		name: "only-an-engine-still-alive-after-the-deadline-is-ended-with-its-tree-and-once",
		run: async (m) => {
			strictEqual(m.stop.ENGINE_TERMINATE_MS, 60_000);
			await engine(async ({ host, calls, logs, wait, io }) => {
				const stop = new m.stop.WindowsEngineStop(host, io);
				const [first, second] = [stop.terminate(), stop.terminate()];
				ok(!calls.includes("endTree 77"));
				await wait.end(m.stop.ENGINE_TERMINATE_MS);
				await Promise.all([first, second]);
				strictEqual(calls.filter((call) => call === "endTree 77").length, 1);
				ok(logs.some((line) => line.includes("still running 60s")), logs.join());
			}, { connectFails: true, requestFails: true });
			await engine(async ({ host, calls, wait, io }) => {
				const ended = new m.stop.WindowsEngineStop(host, io).terminate();
				// Exited, but its exit event has not arrived yet: the number may already belong to another process.
				host.exitCode = 0;
				await wait.end(m.stop.ENGINE_TERMINATE_MS);
				await ended;
				ok(!calls.includes("endTree 77"));
			}, { connectFails: true });
		},
	},
	{
		name: "the-update-waits-longer-than-the-windows-deadline-and-as-before-on-a-mac",
		run: (m) => {
			strictEqual(m.handoff.terminateWaitMs("darwin"), 60_000);
			strictEqual(m.handoff.terminateWaitMs("win32"), 90_000);
			ok(m.handoff.terminateWaitMs("win32") > m.stop.ENGINE_TERMINATE_MS);
		},
	},
	{
		name: "windows-memory-comes-from-the-os-and-one-powershell-call-measures-both-trees",
		run: async (m) => {
			const runs: (readonly string[])[] = [];
			const run = async (command: readonly string[]) => {
				runs.push(command);
				return probe("p 10 1 1000", "p 11 10 200", "p 12 11 30", "p 20 1 5000", "p 21 20 4", "p 99 1 7", "s 512");
			};
			deepStrictEqual(await m.resource.sampleResources(10, 20, run, "win32", memory(8 * GIB)), { pressureLevel: 1, memBytes: 24 * GIB,
				availableBytes: 8 * GIB, swapUsedBytes: 512 * 1024 ** 2, activeTreeRss: 1230, newTreeRss: 5004 });
			strictEqual((await m.resource.sampleResources(10, null, run, "win32", memory(8 * GIB))).newTreeRss, null);
			strictEqual(runs.length, 2);
			const [program, ...args] = runs[0]!;
			match(program!, POWERSHELL);
			deepStrictEqual(args.slice(0, 3), ["-NoProfile", "-NonInteractive", "-Command"]);
			ok(!args[3]!.includes('"'), "a double quote would depend on how the command line is quoted");
			// A caught error in the last line would otherwise make PowerShell end with 1, which fails the whole sample.
			ok(args[3]!.endsWith("exit 0"));
		},
	},
	{
		name: "windows-pressure-follows-the-available-memory",
		run: async (m) => {
			const level = async (free: number) => (await m.resource.sampleResources(1, null, async () => "p 1 1 1", "win32", memory(free))).pressureLevel;
			deepStrictEqual([await level(GIB - 1), await level(GIB), await level(2 * GIB - 1), await level(2 * GIB)], [4, 2, 2, 1]);
		},
	},
	{
		name: "unreadable-swap-counts-as-none-and-an-empty-process-list-is-an-error",
		run: async (m) => {
			const sample = (out: string) => m.resource.sampleResources(5, null, async () => out, "win32", memory(8 * GIB));
			const result = await sample("p 5 5 42\r\n");
			deepStrictEqual([result.swapUsedBytes, result.activeTreeRss], [0, 42]);
			await rejects(sample("s 12\r\n"), { message: "invalid_resource_output:windows_processes" });
			await rejects(sample(""), { message: "invalid_resource_output:windows_processes" });
		},
	},
	{
		name: "a-windows-engine-host-is-known-by-the-engine-folder-in-its-command-line",
		run: (m) => {
			const folder = (command: string) => m.omo.windowsHostFolder(command, OMO);
			strictEqual(folder(hostCommand("5.1-zgw")), "5.1-zgw");
			strictEqual(folder(hostCommand("5.1-zgw").toUpperCase().replace("--MODE RPC", "--mode rpc")), "5.1-ZGW");
			strictEqual(folder("bun.exe D:/z/omo/5.2/node_modules/@code-yeongyu/senpi/dist/cli-main.js --mode rpc"), null);
			strictEqual(m.omo.windowsHostFolder("bun.exe D:/z/omo/5.2/node_modules/@code-yeongyu/senpi/dist/cli-main.js --mode rpc --multi-session", "D:\\z\\omo"), "5.2");
			for (const other of [hostCommand("5.1-zgw").replace("--mode rpc", "--version"), hostCommand("5.1-zgw", "D:\\other\\.zigmini\\omo"),
				hostCommand("5.1-zgw", OMO + "-old"), '"C:\\Bun\\bun.exe" bridge.ts --mode rpc']) strictEqual(folder(other), null, other);
		},
	},
	{
		name: "windows-lists-old-engine-hosts-and-never-marks-one-to-be-stopped",
		run: (m) => {
			const text = probe(hostLine(10, 1, hostCommand("5.1-old")), hostLine(11, 10, hostCommand("5.1-old")), hostLine(20, 1, hostCommand("5.2-now")),
				hostLine(30, 1, hostCommand("5.1-slot")), hostLine(40, 1, hostCommand("current")), hostLine(50, 1, "notepad.exe --mode rpc"), "garbage");
			const units = m.gc.windowsUnits(text, OMO);
			deepStrictEqual(units.map((unit) => [unit.version, unit.lead.pid, unit.members.map((member) => member.pid), unit.lead.etime, unit.lead.rssKb]),
				[["5.1-old", 10, [10, 11], "01:02:05", 2048], ["5.2-now", 20, [20], "01:02:05", 2048], ["5.1-slot", 30, [30], "01:02:05", 2048], ["current", 40, [40], "01:02:05", 2048]]);
			deepStrictEqual(m.gc.decideWindows(units, "5.2-now", new Set(["5.1-slot"])).map((decision) => decision.verdict),
				["report-only", "current-version", "current-version", "current-version"]);
			ok(m.gc.decideWindows(units, null, new Set()).every((decision) => decision.verdict === "current-unknown"));
			strictEqual(m.gc.etimeMs(m.gc.windowsUnits(hostLine(1, 0, hostCommand("x"), 180_061), OMO)[0]!.lead.etime), 180_061_000);
		},
	},
	{
		name: "the-recycle-bin-gets-the-path-through-the-environment-only",
		run: async (m) => {
			const path = "C:\\Users\\u\\it's $(x) \u00e9\\old.sqlite";
			const { runs, tools } = trashTools();
			deepStrictEqual(await m.trash.moveToTrash(path, "db-backup", tools, "win32"), { ok: true, method: "trash" });
			strictEqual(runs.length, 1);
			const { argv, env } = runs[0]!;
			match(argv[0]!, POWERSHELL);
			deepStrictEqual(env, { ZGW_TRASH_PATH: path });
			ok(!argv.join(" ").includes("old.sqlite") && !argv.join(" ").includes('"'));
			// 0x4454: allow undo, and ask instead of deleting for good. The VisualBasic call deletes for good in a session without a
			// screen and reports success, which is how the first version of this lost its files on a real PC.
			for (const part of ["SHFileOperationW", "0x4454", "$env:ZGW_TRASH_PATH"]) ok(argv.at(-1)!.includes(part), part);
			ok(!/VisualBasic|Remove-Item|::Delete|DeleteFile/.test(argv.at(-1)!));
			const fake = trashTools({}, { ZGW_TRASH_BIN: "C:\\fake.exe" });
			await m.trash.moveToTrash(path, "x", fake.tools, "win32");
			deepStrictEqual(fake.runs, [{ argv: ["C:\\fake.exe", path], env: undefined }]);
		},
	},
	{
		name: "windows-rejects-paths-that-do-not-name-one-place-on-a-local-drive",
		run: async (m) => {
			const { runs, tools } = trashTools();
			for (const bad of ["old.sqlite", "C:old.sqlite", "\\old", "/old", "C:\\", "C:/", "C:\\a\\..\\b", "C:/a/../b", "C:\\a\\..", "C:\\a\\.. \\b", "\\\\server\\share\\x", "\\\\?\\C:\\a", ""]) {
				deepStrictEqual(await m.trash.moveToTrash(bad, "db-backup", tools, "win32"), { ok: false, method: "trash", error: "path_rejected" }, bad);
			}
			deepStrictEqual(runs, []);
			for (const good of ["C:\\a", "d:/a/..b/c..d", "C:\\a\\b.txt"]) strictEqual((await m.trash.moveToTrash(good, "x", tools, "win32")).ok, true, good);
		},
	},
	{
		name: "a-failed-recycle-keeps-the-file-and-never-deletes-for-good",
		run: (m) => withDir(async (dir) => {
			const file = join(dir, "backup.sqlite");
			writeFileSync(file, "x");
			// The same call on a Mac without a Trash command deletes a db-backup, so a missed branch would delete here too.
			const failing = trashTools({ code: 1, stderr: "in_use" });
			deepStrictEqual(await m.trash.moveToTrash("C:" + file, "db-backup", failing.tools, "win32"), { ok: false, method: "trash", error: "trash_exit_1: in_use" });
			strictEqual(existsSync(file), true);
			deepStrictEqual(await m.trash.moveToTrash(file, "db-backup", failing.tools, "darwin"), { ok: true, method: "deleted", why: "no_macos_trash" });
			strictEqual(existsSync(file), false);
		}),
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/engine/windows-stop.ts", anchor: "export function createDrainFolder(" },
	{ file: "src/engine/windows-stop.ts", anchor: "export function clearDrainFolders(" },
	{ file: "src/engine/windows-stop.ts", anchor: "export async function writeEngineDrainRequest(" },
	{ file: "src/engine/windows-stop.ts", anchor: "export class WindowsEngineStop" },
	{ file: "src/engine/omo-ai.ts", anchor: "export function windowsHostFolder(" },
	{ file: "src/update/handoff.ts", anchor: "export function terminateWaitMs(" },
	{ file: "src/runtime/resource-sample.ts", anchor: "async function sampleWindows(" },
	{ file: "src/housekeeping/trash.ts", anchor: "function windowsPathAccepted(" },
	{ file: "src/housekeeping/trash.ts", anchor: "function recycle(" },
	{ file: "src/housekeeping/trash.ts", anchor: "if (isWindows(platform)) return recycle(", lines: 1 },
	{ file: "host/omo-bridge/rpc-host-gc.ts", anchor: "export function windowsUnits(" },
	{ file: "host/omo-bridge/rpc-host-gc.ts", anchor: "export function decideWindows(" },
];

export const load = async (src: string, root: string): Promise<Modules> => ({
	stop: await import(join(src, "engine/windows-stop.ts")),
	omo: await import(join(src, "engine/omo-ai.ts")),
	resource: await import(join(src, "runtime/resource-sample.ts")),
	trash: await import(join(src, "housekeeping/trash.ts")),
	handoff: await import(join(src, "update/handoff.ts")),
	gc: await import(join(root, "host/omo-bridge/rpc-host-gc.ts")),
});
