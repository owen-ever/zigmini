import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./work-watch-admission.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`bug 791, a command the session never got: ${guard.name}`, () => guard.run(modules));
