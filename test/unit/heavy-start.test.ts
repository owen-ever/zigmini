import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./heavy-start.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`heavy start: ${guard.name}`, () => guard.run(modules));
