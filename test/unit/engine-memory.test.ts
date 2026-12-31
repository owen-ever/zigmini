import { test } from "bun:test";
import * as process from "../../src/engine/engine-process.ts";
import * as memory from "../../src/engine-memory.ts";
import { GUARDS } from "./engine-memory.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bug 949 guard: ${guard.name}`, () => guard.run({ memory, process }));
