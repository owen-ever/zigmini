import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./settings-refusal.guards.ts";

for (const guard of GUARDS) test(`settings refusal: ${guard.name}`, async () => guard.run(await load(join(import.meta.dir, "../../src"))));
