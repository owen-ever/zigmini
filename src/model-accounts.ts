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

export interface AccountsHealth {
	readonly ready: boolean;
	readonly needsAttention: boolean;
}

/**
 * Web onboarding todo 4: the `/api/health` field `accounts` on every install kind, from the accounts service's status (plan G32: ready
 * when a provider is usable; G21: a provider whose account must sign in again). Unknown (engine not ready yet) reads as not ready.
 */
export function accountsHealth(status: { readonly ready: boolean; readonly providers: readonly { readonly state: string }[] } | null): AccountsHealth {
	if (status === null) return { ready: false, needsAttention: false };
	return { ready: status.ready, needsAttention: status.providers.some((provider) => provider.state === "needs_attention") };
}

/** The `/api/health` field for npm installs only; a checkout or Docker gateway does not report it. */
export function healthProviders(kind: InstallKind, dir: string): { providers?: number } {
	return kind === "npm" ? { providers: providerCount(dir) } : {};
}
