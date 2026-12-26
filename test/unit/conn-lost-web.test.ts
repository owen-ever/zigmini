import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./conn-lost-web.guards.ts";

// Improvement 827: a phone-wide page tells a lost connection. The cases are in conn-lost-web.guards.ts.
const modules = await load("", join(import.meta.dir, "../.."));

for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));
