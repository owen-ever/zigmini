import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Todo 30: the capabilities the gateway requires of its engine (src/engine/compat.json), which the shipped engine advertises in
 * get_protocol_info (the install probe proves each one on the real build). Fake engines report exactly these; tests that need an
 * engine without one (agent-isolation-t02/t16 guards) leave it out on purpose.
 */
export const ENGINE_CAPABILITIES: readonly string[] =
	(JSON.parse(readFileSync(join(import.meta.dir, "../../src/engine/compat.json"), "utf8")) as { capabilities: string[] }).capabilities;
