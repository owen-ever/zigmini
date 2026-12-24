import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, HUB_GUARDS, load } from "./agent-isolation-t16.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
for (const guard of [...GUARDS, ...HUB_GUARDS]) test(guard.name, () => guard.run(modules), 30_000);
