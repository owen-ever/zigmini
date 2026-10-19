import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./mutation-runner.guards.ts";

// The mutation guards also run here against the real runners as regression tests; the mutant run is test/mutation only.
const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`bug 121 mutation runner guard: ${guard.name}`, () => guard.run(modules), 30_000);
