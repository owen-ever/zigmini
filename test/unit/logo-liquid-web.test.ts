import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./logo-liquid-web.guards.ts";

// Work 129dc19a: the guard cases of web/logo-liquid.js and the water it shares with the send buttons on the shipped files.

const modules = await load("", join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));
