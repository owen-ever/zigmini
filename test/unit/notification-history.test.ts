import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./notification-history.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"));
for (const guard of GUARDS) test(guard.name, () => guard.run(modules));
