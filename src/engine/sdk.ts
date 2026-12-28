import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { runtimeHome } from "../runtime/paths.ts";
import { omoAi } from "./omo-ai.ts";

const find = (name: string) => Bun.resolveSync(name, realpathSync(omoAi.binPath(runtimeHome())));

/** Load the public SDK of the installed engine. The module name stays inside the Docker-shipped engine boundary. */
export function loadEngineSdk<T>(): Promise<T> {
	return import(find("@code-yeongyu/senpi"));
}

/**
 * Load what the installed engine knows about the lifetime of prompt caches: one file of its model library. The whole library takes up to
 * 0.3 seconds to load, and the engine runs all sessions in one process, so every one of them would stand still meanwhile.
 */
export function loadEngineCacheTtl<T>(): Promise<T> {
	return import(join(dirname(find("@earendil-works/pi-ai")), "utils/prompt-cache-ttl.js"));
}
