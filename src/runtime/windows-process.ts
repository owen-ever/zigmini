import { win32 } from "node:path";
import { isWindows } from "./platform.ts";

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
 * session): it then ends nothing and says so only by its exit code. The process itself can still be ended there, and the
 * children it did not detach end with it.
 */
export function endTree(pid: number, io: Partial<EndTreeIo> = {}): void {
	const { run, kill } = { ...END_TREE_IO, ...io };
	const code = run(taskkillCommand(pid));
	if (code !== 0 && code !== TASKKILL_NOT_FOUND) kill(pid);
}
