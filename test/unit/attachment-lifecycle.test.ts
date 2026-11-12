import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, lifecycleModules } from "./attachment-lifecycle.guards.ts";

for (const guard of GUARDS) test(guard.name, async () => guard.run(await lifecycleModules(join(import.meta.dir, "../../src"))), 20_000);
