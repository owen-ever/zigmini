import { realpathSync } from "node:fs";
import { runtimeHome } from "../runtime/paths.ts";
import { omoAi } from "./omo-ai.ts";

/** Load the public SDK of the installed engine. The module name stays inside the Docker-shipped engine boundary. */
export function loadEngineSdk<T>(): Promise<T> {
	return import(Bun.resolveSync("@code-yeongyu/senpi", realpathSync(omoAi.binPath(runtimeHome()))));
}
