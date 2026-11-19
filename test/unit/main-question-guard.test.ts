import { test } from "bun:test";
import * as guard from "../../src/main-question-guard.ts";
import { GUARDS } from "./main-question-guard.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const g of GUARDS) test(`bug 368 guard: ${g.name}`, () => g.run(guard));
