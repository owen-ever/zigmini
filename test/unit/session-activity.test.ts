import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./session-activity.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`session activity: ${guard.name}`, () => guard.run(modules));
