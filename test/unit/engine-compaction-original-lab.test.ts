import { test } from "bun:test";
import { join } from "node:path";
import { BEHAVIOR_GUARDS, GUARDS, load } from "./engine-compaction-original-lab.guards.ts";

const root = join(import.meta.dir, "../..");
const modules = load(join(root, "src"), root);

for (const guard of GUARDS) test(`bug 418 lab engine: ${guard.name}`, async () => guard.run(await modules));
for (const guard of BEHAVIOR_GUARDS) test(`bug 418 lab engine: ${guard.name}`, async () => guard.run(await modules), 60_000);
