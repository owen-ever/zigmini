import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./update-cleanup.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
const modules = await load(join(import.meta.dir, "../../src"));
for (const guard of GUARDS) test(`work 3733c3bb guard: ${guard.name}`, () => guard.run(modules));
