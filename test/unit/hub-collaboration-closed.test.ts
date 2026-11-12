import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./hub-collaboration-closed.guards.ts";

const modules = await load(process.env.HUB_CLOSED_SOURCE ?? join(import.meta.dir, "../../src"));
for (const guard of GUARDS) test(guard.name, () => guard.run(modules), 10_000);
