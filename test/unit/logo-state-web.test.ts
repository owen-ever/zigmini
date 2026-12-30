import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./logo-state-web.guards.ts";

// Work 129dc19a: the guard cases of web/logo-state.js on the shipped file.

const modules = await load("", join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));
