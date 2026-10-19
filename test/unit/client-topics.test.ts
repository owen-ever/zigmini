import { test } from "bun:test";
import * as topics from "../../src/client-topics.ts";
import { GUARDS } from "./client-topics.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bug 119 guard: ${guard.name}`, () => guard.run(topics));
