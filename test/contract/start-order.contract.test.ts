import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "../unit/start-order.guards.ts";

// Bug 986: what a Windows gateway answers while it still reads the firewall right after a start.
for (const guard of GUARDS) test(guard.name, async () => { await guard.run(await load(join(import.meta.dir, "../../src"))); }, 60_000);
