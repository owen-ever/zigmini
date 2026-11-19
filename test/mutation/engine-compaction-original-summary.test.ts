import { test } from "bun:test";
import { join } from "node:path";
import { runOriginalMutation } from "../fixtures/engine/compaction-original/mutation.ts";
import { MUTATION_REGIONS } from "../unit/engine-compaction-original-summary.guards.ts";

// Improvement 357 (summary): work 3 summary prompt, protected summary and R-2(a) storage checks. Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run.

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

test("357 summary guards kill seeded mutants of the patch lines they own", async () => {
	await runOriginalMutation({ slug: "engine-compaction-original-summary", label: "improvement 357 engine patch: work 3 summary prompt, protected summary and R-2(a) storage checks",
		module: join(import.meta.dir, "../unit/engine-compaction-original-summary.guards.ts"), guards: ["GUARDS"], regions: MUTATION_REGIONS, equivalent: EQUIVALENT });
}, 280_000);
