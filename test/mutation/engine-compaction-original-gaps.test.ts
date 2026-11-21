import { test } from "bun:test";
import { join } from "node:path";
import { PATCH } from "../fixtures/engine/compaction-original/lab.ts";
import { runOriginalMutation } from "../fixtures/engine/compaction-original/mutation.ts";
import { MUTATION_REGIONS } from "../unit/engine-compaction-original-gaps.guards.ts";

// Improvement 357 (gaps): resume admission, reopen predicate and held-input receipts. Local only (bun run test:mutation); ZGW_MUTATION_SEED replays a run.

/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {
	[`${PATCH}#logical-flip#1#+        if (entry.type !== "compaction" || inactive.has(entry.id) || entry.details?.protectedOriginal === undefined)`]:
		"The mutant (A || B && C) differs only for a compaction that is either already inactive or has no protectedOriginal. An already "
		+ "inactive one is judged again and at most added to the set it is already in; one without protectedOriginal makes "
		+ "protectedCompactionError return undefined on its first line, so nothing is added. The before path is only read. The returned set is "
		+ "the same for every entry list.",
};

test("357 gaps guards kill seeded mutants of the patch lines they own", async () => {
	await runOriginalMutation({ slug: "engine-compaction-original-gaps", label: "improvement 357 engine patch: resume admission, reopen predicate and held-input receipts",
		module: join(import.meta.dir, "../unit/engine-compaction-original-gaps.guards.ts"), guards: ["GUARDS"], regions: MUTATION_REGIONS, equivalent: EQUIVALENT });
}, 280_000);
