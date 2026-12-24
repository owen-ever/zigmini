import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS } from "./owned-processes.guards.ts";

// The mutation guards also run here against the real script as regression tests; the mutant run is test/mutation only.
const script = join(import.meta.dir, "../fixtures/owned-processes.py");
for (const guard of GUARDS) test(`improvement 517 owned processes guard: ${guard.name}`, () => guard.run({ script }), 30_000);
