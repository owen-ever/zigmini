import { test } from "bun:test";
import * as text from "../../src/server-text.ts";
import * as handoff from "../../src/update/handoff.ts";
import * as system from "../../src/update/handoff-system.ts";
import * as strategy from "../../src/update/strategy.ts";
import { GUARDS } from "./update-handoff.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`improvement 77 handoff guard: ${guard.name}`, () => guard.run({ handoff, system, strategy, text }));
