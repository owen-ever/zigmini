import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./cache-warm.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`main's prompt cache is kept: ${guard.name}`, () => guard.run(modules));
