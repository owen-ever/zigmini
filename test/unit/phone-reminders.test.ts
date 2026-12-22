import { test } from "bun:test";
import * as reminders from "../../src/schedule/reminders.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./phone-reminders.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`improvement 686 phone notice guard: ${guard.name}`, () => guard.run({ reminders, store }));
