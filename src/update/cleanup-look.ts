import { join } from "node:path";
import { memoryStoreId } from "../engine/memory.ts";
import { engineMemoryRoot } from "../security/git-guard.ts";
import { CLEANUP_ITEMS } from "./cleanup-items.ts";

/** Asked of main's own session (host/omo-bridge/task-control.ts): only the engine knows where it keeps main's memories. */
export const CLEANUP_LOOK = "zgw.cleanup_look";

export interface CleanupLook {
	/** The items this session's extension knows. A session that still runs an older version does not have the feature of a new item. */
	readonly items: readonly string[];
	/** The folder of main's memories; null when the engine gives main none. */
	readonly memory: string | null;
}

export function cleanupLook(systemPrompt: string, env: Readonly<Record<string, string | undefined>>): CleanupLook {
	const id = memoryStoreId(systemPrompt);
	const root = engineMemoryRoot(env);
	return { items: CLEANUP_ITEMS.map((item) => item.id), memory: id === null || root === null ? null : join(root, "agents", id, "repo") };
}
