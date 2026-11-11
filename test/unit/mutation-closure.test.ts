import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./mutation-closure.guards.ts";

const module = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`bug 308 mutant copy closure guard: ${guard.name}`, () => guard.run(module));
