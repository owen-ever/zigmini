import { test } from "bun:test";
import * as local from "../../src/local-request.ts";
import { GUARDS } from "./local-request.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bug 716 guard: ${guard.name}`, () => guard.run({ local }));
