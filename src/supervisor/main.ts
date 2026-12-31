import { randomBytes } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { badPort, ConfigEnvError, type LaunchdContext, parseConfigEnv, systemContext } from "../cli/launchd.ts";
import { isWindows } from "../runtime/platform.ts";
import { replaceFile } from "../runtime/replace-file.ts";
import { requestShutdown, shutdownUrl } from "../runtime/shutdown-request.ts";
import { endTree } from "../runtime/windows-process.ts";
import { installedVersion } from "../update/helper.ts";
import { applyRequest, type ControlRecord, type ControlRequest, readControl, serveControl, SUPERVISOR_PROTOCOL, supervisorRequest } from "./control.ts";
import { acquireLock, createSupervisor, type LockFiles, parseSpec, processStartCommand, releaseLock, type ServiceRecord,
	type ServiceSpec, type ServiceStore, type SupervisorDeps } from "./core.ts";
import { firstServices } from "./services.ts";

/**
 * Improvement 700: the Windows supervisor. `zigmini start` runs it as `bun src/supervisor/main.ts` without a window
 * (src/supervisor/commands.ts); a sign-in runs `zigmini start` (src/supervisor/account.ts).
 * `--take-over` asks a running supervisor of the same home to hand its services over (S13) instead of refusing to start.
 *
 * Ending: Ctrl+C (SIGINT) is an explicit stop and ends every service. SIGTERM, SIGHUP (a closed SSH session) and a handover end
 * only the supervisor; the services run on (S9) and the next supervisor takes them over.
 */

const HANDOVER_WAIT_MS = 10_000;

/** The supervisor's own files in <home>/run. */
export const LOCK_FILE = "supervisor.lock";
export const CONTROL_FILE = "supervisor.json";
export const STORE_FILE = "supervisor-services.json";

export function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		// EPERM: the pid runs, as another user.
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

function signal(pid: number, name: NodeJS.Signals): void {
	try {
		process.kill(pid, name);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
	}
}

const files: LockFiles = {
	create: (path, text) => {
		try {
			writeFileSync(path, text, { flag: "wx" });
			return true;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
			throw error;
		}
	},
	read: (path) => {
		try {
			return readFileSync(path, "utf8");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
			throw error;
		}
	},
	remove: (path) => rmSync(path, { force: true }),
};

/** A whole file or none: written beside and renamed over, so a supervisor killed mid-write leaves the old records. */
function writeWhole(path: string, text: string): void {
	writeFileSync(`${path}.tmp`, text, { mode: 0o600 });
	replaceFile(`${path}.tmp`, path);
}

/** <home>/run/supervisor-services.json, the saved services (S2). A file that does not parse stops the start: guessing could run a second copy. */
export function fileStore(path: string, home: string): ServiceStore {
	return {
		read: () => {
			const text = files.read(path);
			if (text === null) return [];
			const saved = JSON.parse(text) as { services?: unknown };
			if (!Array.isArray(saved.services)) throw new Error(`supervisor_store_invalid:${path}`);
			return saved.services.map((entry: ServiceRecord) => ({ spec: parseSpec(entry.spec, home), process: entry.process ?? null,
				stopped: entry.stopped === true, lastExit: entry.lastExit ?? null }));
		},
		write: (records) => writeWhole(path, `${JSON.stringify({ version: SUPERVISOR_PROTOCOL, services: records }, null, 2)}\n`),
	};
}

/** Detached (S9) and without a console window; stdout and stderr appended to the service log, as launchd's StandardOutPath does. */
function spawnService(spec: ServiceSpec) {
	mkdirSync(join(spec.log, ".."), { recursive: true });
	const log = openSync(spec.log, "a");
	try {
		const proc = Bun.spawn([...spec.args], { cwd: spec.workingDirectory, env: spec.env, stdin: "ignore", stdout: log, stderr: log, detached: true, windowsHide: true });
		proc.unref();
		return { pid: proc.pid, exited: proc.exited.then(() => ({ code: proc.signalCode === null ? proc.exitCode : null, signal: proc.signalCode ?? null })) };
	} finally {
		closeSync(log);
	}
}

export function systemDeps(tokenFile: string, platform: string = process.platform): SupervisorDeps {
	const stamp = () => new Date().toISOString();
	return {
		spawn: spawnService,
		processStart: async (pid) => {
			const proc = Bun.spawn(processStartCommand(pid, platform), { stdin: "ignore", stdout: "pipe", stderr: "ignore", windowsHide: true });
			const text = (await new Response(proc.stdout).text()).trim();
			return await proc.exited === 0 && text !== "" ? text : null;
		},
		alive,
		now: () => Date.now(),
		later: (ms, run) => {
			const timer = setTimeout(run, ms);
			return () => clearTimeout(timer);
		},
		requestEnd: async (service, pid) => {
			if (isWindows(platform)) {
				const url = shutdownUrl(service);
				const token = files.read(tokenFile)?.trim();
				return url !== null && token !== undefined && await requestShutdown(url, token, pid);
			}
			signal(pid, "SIGTERM");
			return true;
		},
		// A detached service leads its own process group on a Mac, so the group is exactly its tree (S6).
		forceEnd: (pid) => {
			if (isWindows(platform)) endTree(pid);
			else signal(-pid, "SIGKILL");
		},
		log: (text) => { process.stdout.write(`${stamp()} ${text}\n`); },
	};
}

function configOf(ctx: LaunchdContext): Record<string, string> {
	const port = badPort(ctx.paths);
	if (port !== null) throw new ConfigEnvError(`${port} 값이 1~65535 사이의 정수가 아닙니다.`);
	const text = files.read(join(ctx.paths.home, "config.env"));
	return text === null ? {} : parseConfigEnv(text);
}

/** S13: asks the supervisor that holds the lock to leave its services and end, then waits until its pid is gone. */
async function takeOver(controlFile: string, holder: number): Promise<boolean> {
	const record = readControl(controlFile);
	if (record === null || record.pid !== holder) return false;
	await supervisorRequest(record, { action: "handover" });
	for (const deadline = Date.now() + HANDOVER_WAIT_MS; alive(holder) && Date.now() < deadline;) await Bun.sleep(100);
	return !alive(holder);
}

/**
 * `zigmini stop` when the supervisor is gone but its services run on (S9): takes them over, ends them and starts nothing. The
 * lock keeps a supervisor that starts at the same moment from starting them again. Returns the names of the services it ended.
 */
export async function endLeftServices(ctx: LaunchdContext, platform: string = process.platform): Promise<string[]> {
	const { home, omoTokenFile, run } = ctx.paths;
	if (files.read(join(run, STORE_FILE)) === null) return [];
	const lockFile = join(run, LOCK_FILE);
	const lock = acquireLock(files, alive, lockFile, process.pid);
	if (lock.kind === "running") throw new Error(`supervisor_not_answering:pid ${lock.pid}`);
	try {
		const supervisor = createSupervisor(systemDeps(omoTokenFile, platform), fileStore(join(run, STORE_FILE), home));
		const names = await supervisor.adopt();
		await supervisor.stopAll();
		return names;
	} finally {
		releaseLock(files, lockFile, process.pid);
	}
}

export async function main(args: readonly string[], platform: string = process.platform, ctx: LaunchdContext = systemContext()): Promise<number> {
	// Read first: an update may replace the package folder while this supervisor waits for a takeover.
	const version = installedVersion(ctx.packageRoot);
	let config: Record<string, string>;
	try {
		config = configOf(ctx);
	} catch (error) {
		if (!(error instanceof ConfigEnvError)) throw error;
		process.stderr.write(`${error.message}\n`);
		return 1;
	}
	const { home, logs, run } = ctx.paths;
	mkdirSync(logs, { recursive: true });
	mkdirSync(run, { recursive: true });
	const lockFile = join(run, LOCK_FILE);
	const controlFile = join(run, CONTROL_FILE);
	let lock = acquireLock(files, alive, lockFile, process.pid);
	if (lock.kind === "running" && args.includes("--take-over") && await takeOver(controlFile, lock.pid)) lock = acquireLock(files, alive, lockFile, process.pid);
	if (lock.kind === "running") {
		process.stderr.write(`zigmini supervisor: already running for ${home} (pid ${lock.pid})\n`);
		return 1;
	}
	const deps = systemDeps(ctx.paths.omoTokenFile, platform);
	if (lock.tookOver !== null) deps.log(`took over the lock of supervisor pid ${lock.tookOver}, which is gone`);
	const supervisor = createSupervisor(deps, fileStore(join(run, STORE_FILE), home));
	// A home without saved services starts the bridge, then the gateway, as `zigmini start` does on a Mac.
	await supervisor.boot(firstServices(ctx, config, process.env, new Date(), platform));

	let finish!: (how: "stopped" | "left") => void;
	const finished = new Promise<"stopped" | "left">((resolve) => { finish = resolve; });
	const status = () => ({ protocol: SUPERVISOR_PROTOCOL, pid: process.pid, services: supervisor.status() });
	const stopAll = async () => {
		await supervisor.stopAll();
		finish("stopped");
		return status();
	};
	const leave = () => {
		supervisor.detach();
		finish("left");
	};
	const handle = async (request: ControlRequest) => {
		if (request.action === "status") return status();
		if (request.action === "stopAll") return await stopAll();
		if (request.action === "handover") return void leave();
		await applyRequest(supervisor, request);
		return status();
	};
	const token = randomBytes(32).toString("hex");
	const server = serveControl(token, home, handle);
	const record: ControlRecord = { pid: process.pid, port: server.port!, token, protocol: SUPERVISOR_PROTOCOL, ...version === null ? {} : { version } };
	const recordText = `${JSON.stringify(record)}\n`;
	// The token is a secret: owner-only where the file system has modes.
	writeWhole(controlFile, recordText);
	process.stdout.write(`zigmini supervisor: running (pid ${process.pid}, control port ${record.port})\n`);
	process.on("SIGINT", () => void stopAll());
	for (const name of ["SIGTERM", "SIGHUP"] as const) process.on(name, leave);
	const how = await finished;
	await server.stop();
	if (files.read(controlFile) === recordText) files.remove(controlFile);
	releaseLock(files, lockFile, process.pid);
	deps.log(how === "stopped" ? "every service stopped; supervisor ends" : "supervisor ends; the services keep running");
	return 0;
}

if (import.meta.main) void main(process.argv.slice(2)).then((code) => process.exit(code));
