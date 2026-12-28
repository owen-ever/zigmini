import { test } from "bun:test";
import * as approval from "../../src/enroll-approval.ts";
import { GUARDS } from "./enroll-approval.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`approval guard: ${guard.name}`, () => guard.run(approval));
