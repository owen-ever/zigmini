import { test } from "bun:test";
import { DecisionService } from "../../src/decisions.ts";
import { blockedMainQuestion, Store } from "../../src/store.ts";
import type { Modules } from "./blocked-main-question.guards.ts";
import { GUARDS } from "./main-question-release.guards.ts";

const real: Modules = { Store, DecisionService, blockedMainQuestion };

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`main question release guard: ${guard.name}`, () => guard.run(real));
