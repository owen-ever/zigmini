import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./follow-web.guards.ts";

// Bugs 894 (work 52664c6d) and 895 (work 5417268e): the guard cases of web/follow.js, and of the lines of web/app.js that use it, on the shipped files.

const modules = await load("", join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));
