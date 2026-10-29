import { join } from "node:path";
import { load as loadPatched } from "./engine-5148-provenance.guards.ts";
import { load as loadCompaction } from "../fixtures/engine-compaction-preservation.ts";
import type { MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
export { GUARDS } from "./engine-compaction-preservation.guards.ts";

const PATCH = "host/omo-check/patches/omo-5.1.48-compaction-port.patch";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: '+            failure: aborted ? undefined : options.failure ?? { kind: "provider" },', lines: 1 },
	{ file: PATCH, anchor: '+                blocking: request.blocking,', lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "failure-ownership-inversion", pattern: /aborted \?/g, replace: () => "!aborted ?" },
	{ name: "idle-blocking-loss", pattern: /blocking: request\.blocking/g, replace: () => "blocking: true" },
];

/** Mutate the real candidate patch, not expectations or the synthetic provider. */
export async function load(src: string, root: string) {
	const patched = await loadPatched(src, root);
	const overrides = new Map(patched.paths.map((path) => [path, patched.source(path)]));
	// Historical dependency fixtures are immutable inputs, not mutation targets.
	const originalRoot = join(import.meta.dir, "../..");
	return loadCompaction(src, originalRoot, false, overrides);
}
