import { spawn } from "node:child_process";
import { closeSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pidAlive } from "../runtime/pid-alive.ts";
import { isWindows } from "../runtime/platform.ts";
import { replaceFile } from "../runtime/replace-file.ts";
import { systemContext } from "./launchd.ts";
import { isLanguage, type Language, message, resolveLanguage } from "./messages.ts";
import { askPage, type RunningPage, runningPage, setupLockFile } from "./onboarding-server.ts";
import { EXIT_FAILED, parseSetupArgs, type SetupDeps, type SetupOptions, setupCommand, showPage } from "./setup.ts";

/**
 * Improvement 1026: `zigmini setup` outlives its window. The setup with its page used to run in the command itself, so closing the
 * PowerShell or Terminal window ended it in the middle of the engine download. Now the command starts the setup as a program of its
 * own (setsid on a Mac, outside the window's job on Windows) and only shows what that program writes. Closing the window ends the
 * showing; Ctrl+C still stops the setup. A setup that is started again while one runs opens the page of that one.
 */

/** The internal command that is the setup itself. */
export const SETUP_PROGRAM = "_setup";
const POLL_MS = 200;
/** The program has written its first line of state by then; a slow PC scans Bun and the package before it runs them. */
const START_MS = 60_000;

/** What the program tells the window besides its output: that it runs, and at the end its exit code. */
interface SetupState { readonly pid: number; readonly code?: number }

export interface SetupFiles { readonly log: string; readonly state: string }

/** Beside the lock in the temp folder, because the install home is off limits before the consent. */
export function setupFiles(dir: string, home: string): SetupFiles {
	const base = setupLockFile(dir, home).replace(/\.pid$/, "");
	return { log: `${base}.log`, state: `${base}.json` };
}

function readState(file: string): SetupState | null {
	try {
		return JSON.parse(readFileSync(file, "utf8")) as SetupState;
	} catch (error) {
		if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw error;
	}
}

function writeState(file: string, state: SetupState): void {
	writeFileSync(`${file}.tmp`, JSON.stringify(state), { mode: 0o600 });
	replaceFile(`${file}.tmp`, file);
}

export interface WindowDeps {
	readonly files: SetupFiles;
	readonly page: () => RunningPage | null;
	readonly ask: (page: RunningPage, action: "reopen" | "stop") => Promise<string | null>;
	/** Starts the setup program with its output in the log; it outlives this process. */
	readonly launch: (command: readonly string[], log: string) => void | Promise<void>;
	readonly alive: (pid: number) => boolean;
	readonly interrupt: (pid: number) => void;
	readonly sleep: (ms: number) => Promise<void>;
	readonly now: () => number;
}

/** The program has another working folder on Windows, so a relative folder is made absolute here. */
function absolute(argv: readonly string[]): string[] {
	return argv.map((arg, at) => argv[at - 1] === "--agent-dir" ? resolve(arg) : arg);
}

/** Starts the setup, or finds the one that runs, and shows its output until it ends. `--detach` returns as soon as the page is open. */
export async function followSetup(argv: readonly string[], options: SetupOptions, deps: SetupDeps & { readonly lang: Language }, window: WindowDeps): Promise<number> {
	const { log, state } = window.files;
	const running = window.page();
	const reopened = running === null ? null : await window.ask(running, "reopen");
	let shown = 0;
	let opened = false;
	const show = () => {
		const text = readFileSync(log, "utf8");
		if (text.length > shown) deps.out(text.slice(shown));
		opened ||= text.includes("/start?token=");
		shown = text.length;
	};
	if (running !== null && reopened !== null) {
		shown = readFileSync(log, "utf8").length;
		await showPage(options, deps, reopened, running.port, message(deps.lang, "pageOpen", { url: reopened }));
		opened = true;
	} else {
		rmSync(state, { force: true });
		writeFileSync(log, "", { mode: 0o600 });
		await window.launch([SETUP_PROGRAM, ...absolute(argv)], log);
	}
	const off = deps.onInterrupt(() => {
		const page = window.page();
		const pid = readState(state)?.pid;
		if (page !== null) void window.ask(page, "stop");
		else if (pid !== undefined) window.interrupt(pid);
	});
	const end = (code: number) => {
		for (const file of [log, state]) rmSync(file, { force: true });
		return code;
	};
	try {
		for (const started = window.now();;) {
			// Read before the output: what the program wrote before its end is then in the log.
			const now = readState(state);
			const gone = now === null ? window.now() - started > START_MS : now.code === undefined && !window.alive(now.pid);
			show();
			if (now?.code !== undefined) return end(now.code);
			if (gone) {
				deps.err(message(deps.lang, "setupLost"));
				return end(EXIT_FAILED);
			}
			if (options.detach === true && opened) return 0;
			await window.sleep(POLL_MS);
		}
	} finally {
		off();
	}
}

export function systemWindow(deps: SetupDeps): WindowDeps {
	const ctx = systemContext(deps.env);
	return {
		files: setupFiles(deps.tempDir, deps.paths.home),
		page: () => runningPage(deps.tempDir, deps.paths.home, pidAlive),
		ask: askPage,
		launch: async (command, log) => {
			if (isWindows()) return (await import("../supervisor/launch.ts")).launchSetup(ctx, log, command);
			const out = openSync(log, "a");
			try {
				// execArgv: the flags this Bun was started with belong to the same program.
				spawn(ctx.bunPath, [...process.execArgv, join(ctx.packageRoot, "src/cli/main.ts"), ...command], { detached: true, windowsHide: true, stdio: ["ignore", out, out], env: process.env }).unref();
			} finally {
				closeSync(out);
			}
		},
		alive: pidAlive,
		interrupt: (pid) => { process.kill(pid, "SIGINT"); },
		sleep: (ms) => Bun.sleep(ms),
		now: Date.now,
	};
}

/** `zigmini setup`: an interactive one in a program of its own; the others have no page and stay in this command. */
export async function setupEntry(argv: readonly string[], deps: () => SetupDeps, usage: string, system: (deps: SetupDeps) => WindowDeps = systemWindow): Promise<number> {
	const runtime = deps();
	const at = argv.indexOf("--lang");
	const requested = at < 0 ? undefined : argv[at + 1];
	const lang = isLanguage(requested) ? requested : resolveLanguage(runtime.paths.home, runtime.env);
	const options = parseSetupArgs(argv, lang);
	if (typeof options === "string" || options.nonInteractive || options.engineOnly) return await setupCommand(argv, () => runtime, usage);
	return await followSetup(argv, options, { ...runtime, lang }, system(runtime));
}

/** SETUP_PROGRAM: the setup, which tells the window that it runs and how it ended. */
export async function setupProgram(argv: readonly string[], deps: () => SetupDeps, usage: string): Promise<number> {
	const runtime = deps();
	const { state } = setupFiles(runtime.tempDir, runtime.paths.home);
	writeState(state, { pid: process.pid });
	let code = EXIT_FAILED;
	try {
		code = await setupCommand(argv, () => runtime, usage);
		return code;
	} finally {
		writeState(state, { pid: process.pid, code });
	}
}
