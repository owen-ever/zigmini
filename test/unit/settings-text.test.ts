import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./settings-text.guards.ts";

for (const guard of GUARDS) test(`settings text guard: ${guard.name}`, async () =>
	guard.run(await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."))));
