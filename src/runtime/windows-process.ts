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
