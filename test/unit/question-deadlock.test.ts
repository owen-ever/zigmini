import { test } from "bun:test";
import { DecisionService } from "../../src/decisions.ts";
import { blockedMainQuestion, blockedQuestion, Store } from "../../src/store.ts";
import { GUARDS, type Modules } from "./question-deadlock.guards.ts";

const real: Modules = { Store, DecisionService, blockedQuestion, blockedMainQuestion };

for (const guard of GUARDS) test(`bug 45/46 guard: ${guard.name}`, () => guard.run(real));
