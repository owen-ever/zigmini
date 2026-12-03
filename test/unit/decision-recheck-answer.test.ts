import { test } from "bun:test";
import { DecisionService } from "../../src/decisions.ts";
import { Store } from "../../src/store.ts";
import { GUARDS, type Modules } from "./decision-recheck-answer.guards.ts";

const real: Modules = { Store, DecisionService };

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`decision recheck answer guard: ${guard.name}`, () => guard.run(real));
