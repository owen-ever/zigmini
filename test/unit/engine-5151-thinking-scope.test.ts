import { test } from "bun:test";
import { join } from "node:path";
import { BEHAVIOR_GUARDS, load } from "./engine-5151-thinking-scope.guards.ts";

const root = join(import.meta.dir, "../..");
const modules = load(join(root, "src"), root);
for (const guard of BEHAVIOR_GUARDS) test(`bug 369 engine thinking scope: ${guard.name}`, async () => guard.run(await modules), 30_000);
