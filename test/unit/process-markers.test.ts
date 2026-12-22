import { test } from "bun:test";
import * as markers from "../fixtures/process-markers.ts";
import { GUARDS } from "./process-markers.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bug 684 process marker guard: ${guard.name}`, () => guard.run({ markers }), 20_000);
