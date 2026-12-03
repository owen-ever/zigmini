import type { ChildFileOperations } from "../../host/omo-bridge/agent-collaboration-files.ts";
import type { RestrictedExecutor } from "../../host/omo-bridge/agent-execution.ts";

const RESTRICTED_EXECUTION_REGISTRY = Symbol.for("senpi.restrictedExecution");
/**
 * Registers `executor` for `session` (the engine's session manager) in the registry the patched engine reads. The retirement leaves a
 * refusing executor, so a retired session never falls back to an unrestricted launch.
 */
export function installRestrictedExecution(session: object, executor: RestrictedExecutor): () => void {
	const store = globalThis as unknown as Record<symbol, WeakMap<object, RestrictedExecutor> | undefined>;
	const registry = store[RESTRICTED_EXECUTION_REGISTRY] ??= new WeakMap();
	registry.set(session, executor);
	return () => {
		if (registry.get(session) === executor) registry.set(session, { prepare: async () => { throw new Error("agent_exec_retired"); } });
	};
}

const CHILD_FILES_REGISTRY = Symbol.for("senpi.agentChildFiles");
/**
 * Todo 19 (F6): registers the provider of the file operations `session`'s in-process task children take when they start, in the registry
 * the patched engine reads (dispatch.js agentChildFileOperations). Returns the release; a later install for the same session wins.
 */
export function installChildFileOperations(session: object, provide: () => ChildFileOperations | undefined): () => void {
	const store = globalThis as unknown as Record<symbol, WeakMap<object, () => ChildFileOperations | undefined> | undefined>;
	const registry = store[CHILD_FILES_REGISTRY] ??= new WeakMap();
	registry.set(session, provide);
	return () => { if (registry.get(session) === provide) registry.delete(session); };
}
