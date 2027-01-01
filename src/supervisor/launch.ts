import { dlopen, FFIType, ptr } from "bun:ffi";
import { closeSync, openSync } from "node:fs";
import { dirname, join } from "node:path";
import { type LaunchdContext, serviceEnvironment, systemContext } from "../cli/launchd.ts";
import type { Env } from "../runtime/paths.ts";
import { childEnv } from "../runtime/windows-process.ts";

/**
 * Improvement 700: starts the Windows supervisor so that it outlives the command that started it. Windows keeps the programs of
 * an SSH session (and of some tools that run commands for an agent) in one job and ends them all with it, detached or not, so
 * `zigmini start` first starts this file outside the job, and this file starts the supervisor. launchd does the same for a Mac.
 * The rotate runner (src/cli/rotate-main.ts) must outlive the engine that asked for it and starts the same way. This file ends at
 * once, which also breaks the chain of parents by which taskkill finds a tree.
 */

const CREATE_BREAKAWAY_FROM_JOB = 0x0100_0000;
const CREATE_NO_WINDOW = 0x0800_0000;
/** Sizes of STARTUPINFOW and PROCESS_INFORMATION on 64-bit Windows. */
const STARTUP_BYTES = 104;
const PROCESS_BYTES = 24;

/** The command line as Windows programs split it again; the paths here hold no quote, and none ends in a backslash. */
export function commandLine(command: readonly string[]): string {
	return command.map((part) => `"${part}"`).join(" ");
}

/** False when Windows refused: the job lets no program out. No handle is inherited, so an SSH session does not wait for it. */
function createOutsideJob(command: readonly string[], cwd: string): boolean {
	const wide = (text: string) => Buffer.from(`${text}\0`, "utf16le");
	const kernel = dlopen("kernel32.dll", {
		CreateProcessW: { args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.i32, FFIType.u32, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
		CloseHandle: { args: [FFIType.u64], returns: FFIType.i32 },
	});
	try {
		const line = wide(commandLine(command));
		const folder = wide(cwd);
		const startup = new Uint8Array(STARTUP_BYTES);
		new DataView(startup.buffer).setUint32(0, STARTUP_BYTES, true);
		const started = new BigUint64Array(PROCESS_BYTES / 8);
		if (kernel.symbols.CreateProcessW(null, ptr(line), null, null, 0, CREATE_BREAKAWAY_FROM_JOB | CREATE_NO_WINDOW, null, ptr(folder), ptr(startup), ptr(started)) === 0) return false;
		for (const handle of started.subarray(0, 2)) kernel.symbols.CloseHandle(handle);
		return true;
	} finally {
		kernel.close();
	}
}

/**
 * A launchd service sees nothing of the shell that ran `zigmini start`. A Windows program needs the system's variables, so only
 * the ones that would steer zigmini or the engine go: `zigmini restart` typed by an agent must not hand its session's settings on.
 */
export function serviceBase(env: Env): Env {
	return Object.fromEntries(Object.entries(env).filter(([key]) => !/^(ZGW|ZIGMINI|SENPI|OMO|PI)_/i.test(key)));
}

/** Marks the arguments of a zigmini command: its log file's name, then the command. */
const CLI_COMMAND = "command";
/** The same for `zigmini setup` (src/cli/setup-window.ts), which may run before there is an install home: the log file is a whole path. */
const SETUP_COMMAND = "setup";

/** What this file starts for `args`. Without the mark they are the supervisor's own: an update helper of an older version sends only those. */
export function programOf(ctx: LaunchdContext, args: readonly string[]): { readonly command: readonly string[]; readonly log: string } {
	const setup = args[0] === SETUP_COMMAND;
	const cli = setup || args[0] === CLI_COMMAND;
	return {
		command: [ctx.bunPath, join(ctx.packageRoot, "src", cli ? "cli" : "supervisor", "main.ts"), ...cli ? args.slice(2) : args],
		log: setup ? args[1]! : join(ctx.paths.logs, cli ? args[1]! : "supervisor.log"),
	};
}

const folderOf = (ctx: LaunchdContext, args: readonly string[]) => args[0] === SETUP_COMMAND ? dirname(args[1]!) : ctx.paths.home;

function startProgram(ctx: LaunchdContext, args: readonly string[]): void {
	const { PATH: _macPath, ...own } = serviceEnvironment(ctx, {});
	const program = programOf(ctx, args);
	const log = openSync(program.log, "a");
	try {
		// Setup is what the person typed, with the settings of that window; a service gets none of them.
		Bun.spawn([...program.command], { cwd: folderOf(ctx, args), env: args[0] === SETUP_COMMAND ? { ...ctx.env } : childEnv(serviceBase(ctx.env), own),
			stdin: "ignore", stdout: log, stderr: log, detached: true, windowsHide: true }).unref();
	} finally {
		closeSync(log);
	}
}

function launch(ctx: LaunchdContext, args: readonly string[], outside: typeof createOutsideJob = createOutsideJob, start: typeof startProgram = startProgram): void {
	if (!outside([ctx.bunPath, join(ctx.packageRoot, "src", "supervisor", "launch.ts"), ...args], folderOf(ctx, args))) start(ctx, args);
}

export function launchSupervisor(ctx: LaunchdContext, args: readonly string[]): void {
	launch(ctx, args);
}

/** Starts a zigmini command that outlives the caller; its output goes to <home>/logs/<log>. */
export function launchCommand(ctx: LaunchdContext, log: string, command: readonly string[], outside?: typeof createOutsideJob, start?: typeof startProgram): void {
	launch(ctx, [CLI_COMMAND, log, ...command], outside, start);
}

/** Starts the setup program so that it outlives the window it was typed in; its output goes to the file `log`. */
export function launchSetup(ctx: LaunchdContext, log: string, command: readonly string[], outside?: typeof createOutsideJob, start?: typeof startProgram): void {
	launch(ctx, [SETUP_COMMAND, log, ...command], outside, start);
}

if (import.meta.main) startProgram(systemContext(), process.argv.slice(2));
