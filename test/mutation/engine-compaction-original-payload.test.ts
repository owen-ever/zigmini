import { test } from "bun:test";
import { join } from "node:path";
import { runOriginalMutation } from "../fixtures/engine/compaction-original/mutation.ts";
import { MUTATION_REGIONS } from "../unit/engine-compaction-original-payload.guards.ts";

// Improvement 357 (payload): final provider input check, remote checkpoint region and its overflow budget. Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run.

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("357 payload guards kill seeded mutants of the patch lines they own", async () => {
	await runOriginalMutation({ slug: "engine-compaction-original-payload", label: "improvement 357 engine patch: final provider input check, remote checkpoint region and its overflow budget",
		module: join(import.meta.dir, "../unit/engine-compaction-original-payload.guards.ts"), guards: ["GUARDS","BEHAVIOR_GUARDS"], regions: MUTATION_REGIONS, equivalent: EQUIVALENT });
}, 280_000);
