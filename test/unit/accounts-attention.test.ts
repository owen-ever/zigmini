import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./accounts-attention.guards.ts";

for (const guard of GUARDS) test(`accounts attention: ${guard.name}`, async () => guard.run(await load(join(import.meta.dir, "../../src"))));
