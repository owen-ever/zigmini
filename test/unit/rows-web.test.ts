import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./rows-web.guards.ts";

// Work 52664c6d: the guard cases of web/rows.js on the shipped file.

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));
