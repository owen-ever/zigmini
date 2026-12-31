import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./bookmark.guards.ts";

// Improvement 996 (work f264ccd4): the guard cases of the one bookmark of main's chat, on the shipped files.

const modules = await load("", join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));
