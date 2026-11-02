import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./engine-5151-failover.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
for (const guard of GUARDS) test(guard.name, () => guard.run(modules));
