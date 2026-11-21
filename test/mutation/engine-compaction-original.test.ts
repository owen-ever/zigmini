import { test } from "bun:test";
import { join } from "node:path";
import { PATCH } from "../fixtures/engine/compaction-original/lab.ts";
import { runOriginalMutation } from "../fixtures/engine/compaction-original/mutation.ts";
import { MUTATION_REGIONS } from "../unit/engine-compaction-original.guards.ts";

// Improvement 357 (original): work 1 helpers, captureOriginalInput, RPC receipt checks and the get_state flag. Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run.

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	[`${PATCH}#logical-flip#0#+    if (actual.digest !== expected.digest || JSON.stringify(actual.records.map(copyRecord)) !== JSON.stringify(expected.records.map(copyRecord)))`]:
		"Both values passed protectedOriginalError just above, so each digest is the SHA-256 of its version, revision (= records.length), "
		+ "throughEntryId (= the last record's entryId) and every copyRecord field of every record. Two valid values therefore have equal "
		+ "digests exactly when their copyRecord lists are equal, the two conditions are always both true or both false, and || equals && "
		+ "for every input short of a SHA-256 collision.",
};

test("357 original guards kill seeded mutants of the patch lines they own", async () => {
	await runOriginalMutation({ slug: "engine-compaction-original", label: "improvement 357 engine patch: work 1 helpers, captureOriginalInput, RPC receipt checks and the get_state flag",
		module: join(import.meta.dir, "../unit/engine-compaction-original.guards.ts"), guards: ["GUARDS"], regions: MUTATION_REGIONS, equivalent: EQUIVALENT });
}, 280_000);
