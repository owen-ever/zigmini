import { afterAll, test } from "bun:test";
import { join } from "node:path";
import { loadEngine } from "../fixtures/engine/compaction-original/state.ts";
import { BEHAVIOR_GUARDS, GUARDS, load } from "./engine-compaction-original.guards.ts";

const root = join(import.meta.dir, "../..");
const modules = load(join(root, "src"), root);
const engine = loadEngine(join(root, "src"), root);
afterAll(async () => (await engine).lab.cleanup());

for (const guard of GUARDS) test(`357 compaction original: ${guard.name}`, async () => guard.run(await modules), 30_000);
for (const guard of BEHAVIOR_GUARDS) test(`357 compaction original session: ${guard.name}`, async () => guard.run(await engine), 60_000);
