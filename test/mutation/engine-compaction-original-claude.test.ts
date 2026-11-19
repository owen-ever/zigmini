import { test } from "bun:test";
import { join } from "node:path";
import { runOriginalMutation } from "../fixtures/engine/compaction-original/mutation.ts";
import { MUTATION_REGIONS } from "../unit/engine-compaction-original-claude.guards.ts";

// Improvement 357 (claude): Claude SDK final prompt blocks and resident lineage digest. Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run.

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("357 claude guards kill seeded mutants of the patch lines they own", async () => {
	await runOriginalMutation({ slug: "engine-compaction-original-claude", label: "improvement 357 engine patch: Claude SDK final prompt blocks and resident lineage digest",
		module: join(import.meta.dir, "../unit/engine-compaction-original-claude.guards.ts"), guards: ["GUARDS"], regions: MUTATION_REGIONS, equivalent: EQUIVALENT });
}, 280_000);
