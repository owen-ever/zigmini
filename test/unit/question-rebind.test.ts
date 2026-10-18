import { test } from "bun:test";
import * as decisions from "../../src/decisions.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./question-rebind.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`improvement 77 rebind guard: ${guard.name}`, () => guard.run({ decisions, store }));
