import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./work-user.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"));
for (const guard of GUARDS) test(`work 5417268e: ${guard.name}`, async () => { await guard.run(modules); });
