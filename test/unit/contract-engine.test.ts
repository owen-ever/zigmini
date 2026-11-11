import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./contract-engine.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`bug 310 contract engine guard: ${guard.name}`, () => guard.run(modules));
