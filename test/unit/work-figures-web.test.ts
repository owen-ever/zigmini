import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./work-figures-web.guards.ts";

// The guard cases of the figures of the work status drawing on the shipped files.

const modules = await load("", join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, async () => await guard.run(modules));
