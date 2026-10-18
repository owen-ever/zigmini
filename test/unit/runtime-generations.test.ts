import { test } from "bun:test";
import * as router from "../../src/omo/generations.ts";
import * as snapshots from "../../src/runtime/generations.ts";
import * as slots from "../../src/runtime/slots.ts";
import { GUARDS } from "./runtime-generations.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`improvement 77 guard: ${guard.name}`, () => guard.run({ slots, snapshots, router }));
