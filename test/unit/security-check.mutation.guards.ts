import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { GUARDS as existing, MUTATION_REGIONS as existingRegions } from "./security-check.guards.ts";
import { GUARDS as backend, MUTATION_REGIONS as backendRegions, type Modules } from "./security-check.backend.guards.ts";
import { backendCases } from "./security-check.backend-cases.ts";

export { load } from "./security-check.backend.guards.ts";
export const GUARDS: readonly Guard<Modules>[] = [...existing, ...backend, {
	name: "backend-http-storage-and-restart-cases",
	run: async (modules) => {
		for (const entry of backendCases(modules)) await entry.run();
	},
}];
export const MUTATION_REGIONS: readonly MutationRegion[] = [...existingRegions, ...backendRegions];
