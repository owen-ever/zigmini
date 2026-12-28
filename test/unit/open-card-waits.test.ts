import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./open-card-waits.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`open card waits: ${guard.name}`, () => guard.run(modules));
