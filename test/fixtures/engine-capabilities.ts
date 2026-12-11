import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Todo 30: the capabilities the gateway requires of its engine (src/engine/compat.json), which the shipped engine advertises in
 * get_protocol_info (the install probe proves each one on the real build). Fake engines report exactly these; tests that need an
 * engine without one (agent-isolation-t02/t16 guards) leave it out on purpose.
 * Web onboarding todo 5: `auth_rpc` is a pin name only. The install probe proves it through the engine's existing auth commands
 * (get_auth_providers, login_cancel); the engine has no protocol name for it, so neither the real engine nor a fake advertises it.
 */
const PROBE_ONLY = new Set(["auth_rpc"]);
export const ENGINE_CAPABILITIES: readonly string[] =
	(JSON.parse(readFileSync(join(import.meta.dir, "../../src/engine/compat.json"), "utf8")) as { capabilities: string[] }).capabilities
		.filter((capability) => !PROBE_ONLY.has(capability));
