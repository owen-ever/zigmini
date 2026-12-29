import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./day-lines-web.guards.ts";

// Improvement 901 (work b77fbcf2): the line with the date between the messages of two days, on the shipped web/app.js.
const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);

for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));
