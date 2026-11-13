import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./generation-recovery.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
const modules = load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`bug 345 guard: ${guard.name}`, async () => guard.run(await modules));
