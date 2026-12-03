import { test } from "bun:test";
import * as text from "../../src/server-text.ts";
import * as system from "../../src/update/handoff-system.ts";
import { GUARDS } from "./update-handoff-health.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bug 512 generation check guard: ${guard.name}`, () => guard.run({ system, text }), 30_000);
