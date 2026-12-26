import { win32 } from "node:path";
import { isWindows } from "./platform.ts";

/** Windows variable names ignore case; a copied environment keeps whatever case it had (Path, PATH). An empty value counts as unset. */
export function envValue(env: Readonly<Record<string, string | undefined>>, name: string): string | undefined {
	const key = Object.keys(env).find((candidate) => candidate.toUpperCase() === name.toUpperCase());
	return key === undefined ? undefined : env[key] || undefined;
}

/**
 * Improvement 700: `base` with `updates` on top, for a child process. Windows ignores the case of variable names, but a copied
 * environment is a plain object: its `Path` and a new `PATH` would both reach the child, which may read the old one.
 */
export function childEnv(base: Readonly<Record<string, string | undefined>>, updates: Readonly<Record<string, string | undefined>>,
	platform: string = process.platform): Record<string, string | undefined> {
	if (!isWindows(platform)) return { ...base, ...updates };
	const replaced = new Set(Object.keys(updates).map((key) => key.toUpperCase()));
	return { ...Object.fromEntries(Object.entries(base).filter(([key]) => !replaced.has(key.toUpperCase()))), ...updates };
}

/** Ends a Windows process and everything it started. Windows has no process groups, and a signal ends only the one process. */
export function taskkillCommand(pid: number, systemRoot = process.env.SystemRoot ?? "C:\\Windows"): string[] {
	return [win32.join(systemRoot, "System32", "taskkill.exe"), "/PID", String(pid), "/T", "/F"];
}

/**
 * Runs `script` in Windows PowerShell, which every supported Windows has. The script must hold no double quote (it would depend
 * on how the command line is quoted) and no value from outside: those go in through the environment. Its output is in the PC's
 * own code page, so a caller reads ASCII only.
 */
export function powershellCommand(script: string, systemRoot = process.env.SystemRoot ?? "C:\\Windows"): string[] {
	return [win32.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoProfile", "-NonInteractive", "-Command", script];
}

export interface EndTreeIo {
	/** Runs a command to its end; the exit code, or null when it did not start. */
	readonly run: (command: readonly string[]) => number | null;
	readonly kill: (pid: number) => void;
}

const END_TREE_IO: EndTreeIo = {
	run: (command) => {
		try {
			return Bun.spawnSync([...command], { stdin: "ignore", stdout: "ignore", stderr: "ignore", windowsHide: true }).exitCode;
		} catch {
			return null;
		}
	},
	kill: (pid) => {
		try {
			process.kill(pid, "SIGKILL");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
		}
	},
};

const TASKKILL_NOT_FOUND = 128;

/**
 * Ends a Windows process and everything it started. taskkill finds the tree through WMI, which refuses a network logon (an SSH
 * session): it then ends nothing and says so only by its exit code. The process itself can still be ended there. What
 * it started runs on, except what a console or a job object ends with it; the conhost.exe of a terminal it opened stays (bug 834).
 */
export function endTree(pid: number, io: Partial<EndTreeIo> = {}): void {
	const { run, kill } = { ...END_TREE_IO, ...io };
	const code = run(taskkillCommand(pid));
	if (code !== 0 && code !== TASKKILL_NOT_FOUND) kill(pid);
}
