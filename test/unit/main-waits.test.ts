import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./main-waits.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`main rests while its works run: ${guard.name}`, () => guard.run(modules));
