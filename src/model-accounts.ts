import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { InstallKind } from "./runtime/install-kind.ts";
import type { Env } from "./runtime/paths.ts";

/** The OMO agent folder the bridge uses: ZGW_OMO_AGENT_DIR, else the shared ~/.omo/agent (plan decision 8). */
export function agentDir(env: Env = process.env): string {
	return env.ZGW_OMO_AGENT_DIR || join(env.HOME || homedir(), ".omo", "agent");
}

/** How many model providers `<agent dir>/auth.json` holds. A missing or unreadable file counts as none; no identifier is read out. */
export function providerCount(dir: string): number {
	let auth: unknown;
	try {
		auth = JSON.parse(readFileSync(join(dir, "auth.json"), "utf8"));
	} catch {
		return 0;
	}
	if (typeof auth !== "object" || auth === null || Array.isArray(auth)) return 0;
	return Object.values(auth).filter((entry) => typeof entry === "object" && entry !== null).length;
}

/** The `/api/health` field for npm installs only; a checkout or Docker gateway does not report it. */
export function healthProviders(kind: InstallKind, dir: string): { providers?: number } {
	return kind === "npm" ? { providers: providerCount(dir) } : {};
}
