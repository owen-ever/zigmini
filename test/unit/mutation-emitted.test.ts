import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./mutation-emitted.guards.ts";

const module = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`bug 773 emitted code guard: ${guard.name}`, () => guard.run(module));
