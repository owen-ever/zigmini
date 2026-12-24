import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./omo-check-engine.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`omo check engine guard: ${guard.name}`, () => guard.run(modules), 30_000);
