import { test } from "bun:test";
import * as decisions from "../../src/decisions.ts";
import * as store from "../../src/store.ts";
import * as work from "../../src/work.ts";
import { GUARDS } from "./work-question-handoff.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bug 127 guard: ${guard.name}`, () => guard.run({ decisions, store, work }));
