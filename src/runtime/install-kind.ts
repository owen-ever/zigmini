import { homedir } from "node:os";
import { join, sep } from "node:path";
import type { Env } from "./paths.ts";

export type InstallKind = "npm" | "checkout";

/** Bun's global package folder: BUN_INSTALL_GLOBAL_DIR, else $BUN_INSTALL/install/global, else ~/.bun/install/global. */
export function bunGlobalDir(env: Env = process.env): string {
	if (env.BUN_INSTALL_GLOBAL_DIR) return env.BUN_INSTALL_GLOBAL_DIR;
	return join(env.BUN_INSTALL || join(env.HOME || homedir(), ".bun"), "install", "global");
}

/** `npm` when this code runs from inside Bun's global install (`bun add -g zigmini`), else `checkout`. */
export function installKind(moduleDir: string = import.meta.dir, env: Env = process.env): InstallKind {
	const global = bunGlobalDir(env).replace(/\/+$/, "");
	return moduleDir === global || moduleDir.startsWith(global + sep) ? "npm" : "checkout";
}
