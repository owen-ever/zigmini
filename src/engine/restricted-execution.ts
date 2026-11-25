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
