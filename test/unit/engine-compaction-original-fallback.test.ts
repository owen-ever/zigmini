import { afterAll, test } from "bun:test";
import { join } from "node:path";
import { loadPersistenceEngine } from "../fixtures/engine/compaction-original/persistence.ts";
import { BEHAVIOR_GUARDS, GUARDS, load } from "./engine-compaction-original-fallback.guards.ts";

const root = join(import.meta.dir, "../..");
const modules = load(join(root, "src"), root);
const engine = loadPersistenceEngine(join(root, "src"), root);
afterAll(async () => (await engine).lab.cleanup());

for (const guard of GUARDS) test(`357 compaction fallback: ${guard.name}`, async () => guard.run(await modules), 30_000);
for (const guard of BEHAVIOR_GUARDS) test(guard.name, async () => guard.run(await engine), 60_000);
