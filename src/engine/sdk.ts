import { realpathSync } from "node:fs";
import { runtimeHome } from "../runtime/paths.ts";
import { omoAi } from "./omo-ai.ts";

const load = (name: string) => import(Bun.resolveSync(name, realpathSync(omoAi.binPath(runtimeHome()))));

/** Load the public SDK of the installed engine. The module name stays inside the Docker-shipped engine boundary. */
export function loadEngineSdk<T>(): Promise<T> {
	return load("@code-yeongyu/senpi");
}

/** Load the installed engine's model library (what it knows about models and providers). */
export function loadEngineAi<T>(): Promise<T> {
	return load("@earendil-works/pi-ai");
}
