import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./agent-collaboration-mutable-core.guards.ts";

const core = await load(join(import.meta.dir, "../../src"));
for (const guard of GUARDS) test(guard.name, () => guard.run(core));
