import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import { type Env, runtimeHome } from "./paths.ts";

export type InstallKind = "npm" | "checkout";

/** Bun's global package folder: BUN_INSTALL_GLOBAL_DIR, else $BUN_INSTALL/install/global, else ~/.bun/install/global. */
export function bunGlobalDir(env: Env = process.env): string {
	if (env.BUN_INSTALL_GLOBAL_DIR) return env.BUN_INSTALL_GLOBAL_DIR;
	return join(env.BUN_INSTALL || join(env.HOME || homedir(), ".bun"), "install", "global");
}

function realPath(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		return path;
	}
}

/**
 * `npm` when this code runs from inside Bun's global install (`bun add -g zigmini`), else `checkout`. Both sides are
 * compared as real paths: Bun reports import.meta.dir resolved, while BUN_INSTALL may go through a symlink (/tmp).
 * A generation snapshot (<home>/generations/, improvement 77) is a copy of the npm install and counts as npm.
 */
export function installKind(moduleDir: string = import.meta.dir, env: Env = process.env): InstallKind {
	const global = realPath(bunGlobalDir(env).replace(/\/+$/, ""));
	const snapshots = realPath(join(runtimeHome(env), "generations"));
	const dir = realPath(moduleDir);
	return dir === global || dir.startsWith(global + sep) || dir.startsWith(snapshots + sep) ? "npm" : "checkout";
}
