import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./engine-compaction-original-summary.guards.ts";

const root = join(import.meta.dir, "../..");
const modules = load(join(root, "src"), root);

for (const guard of GUARDS) test(`357 compaction summary: ${guard.name}`, async () => guard.run(await modules), 30_000);
