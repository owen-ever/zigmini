import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { DEFAULT_HOME, DEFAULT_PORTS, type Env, LEGACY_HOME, runtimeHome } from "./paths.ts";

/**
 * The address of the gateway that the engine extension (host/omo-bridge) and the host tools call.
 *
 * Bug 756: every caller had its own copy of "else port 8700", so an engine that a test started in a temp home called the
 * gateway installed on this Mac. The default port now belongs to the installed homes only. A bridge registered by
 * host/launchd/install.sh gets just PATH and ZGW_HOME, and a terminal gets nothing, so both still reach 8700; an engine
 * on any other home has to be told its gateway. The home must exist: a task host of the engine keeps HOME but no ZGW_
 * variable, so in a test its home reads as an installed one that is not there. An empty variable counts as unset, as in paths.ts.
 */
export function gatewayUrl(env: Env = process.env, exists: (path: string) => boolean = existsSync): string {
	if (env.ZGW_WORK_URL) return env.ZGW_WORK_URL;
	if (env.ZGW_PORT) return `http://127.0.0.1:${env.ZGW_PORT}`;
	const user = env.HOME || homedir();
	const home = resolve(runtimeHome(env));
	if ((home !== join(user, DEFAULT_HOME) && home !== join(user, LEGACY_HOME)) || !exists(home)) {
		throw new Error("gateway_address_missing: this home is not an installed one; set ZGW_WORK_URL or ZGW_PORT");
	}
	return `http://127.0.0.1:${DEFAULT_PORTS.web}`;
}
