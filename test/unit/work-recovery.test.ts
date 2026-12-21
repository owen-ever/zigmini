import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./work-recovery.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`work recovery: ${guard.name}`, () => guard.run(modules));
