import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./mutation-enumerate.guards.ts";

const module = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`bug 607 mutant candidate guard: ${guard.name}`, () => guard.run(module));
