import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./tidy-web.guards.ts";

const modules = await load("", join(import.meta.dir, "../.."));

for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));
