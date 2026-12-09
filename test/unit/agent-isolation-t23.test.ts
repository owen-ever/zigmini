import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, Q1_GUARDS, Q2_GUARDS, load } from "./agent-isolation-t23.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"));
for (const guard of [...GUARDS, ...Q1_GUARDS, ...Q2_GUARDS]) test(guard.name, () => guard.run(modules), 30_000);
