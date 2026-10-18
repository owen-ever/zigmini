import { test } from "bun:test";
import { DecisionService } from "../../src/decisions.ts";
import { blockedMainQuestion, Store, withQuestionIds } from "../../src/store.ts";
import { GUARDS, type Modules } from "./replacement-question-ids.guards.ts";

const real: Modules = { Store, DecisionService, blockedMainQuestion, withQuestionIds };

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bug 85 guard: ${guard.name}`, () => guard.run(real));
