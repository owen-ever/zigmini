import { afterAll, test } from "bun:test";
import { join } from "node:path";
import { loadGapEngine } from "../fixtures/engine/compaction-original/gaps.ts";
import { BEHAVIOR_GUARDS, GUARDS, load } from "./engine-compaction-original-gaps.guards.ts";

const root = join(import.meta.dir, "../..");
const modules = load(join(root, "src"), root);
const engine = loadGapEngine(join(root, "src"), root);
afterAll(async () => {
	(await modules).lab.cleanup();
	(await engine).lab.cleanup();
});

for (const guard of GUARDS) test(`357 compaction gaps: ${guard.name}`, async () => guard.run(await modules), 30_000);
for (const guard of BEHAVIOR_GUARDS) test(`357 compaction gaps session: ${guard.name}`, async () => guard.run(await engine), 120_000);
