import { test } from "bun:test";
import * as capacity from "../../src/heavy-capacity.ts";
import { GUARDS } from "./heavy-capacity.guards.ts";

// All cases are mutation-watch guards, also run against materialized source mutants (test/mutation/heavy-capacity.test.ts).
for (const guard of GUARDS) test(`improvement 514 capacity: ${guard.name}`, () => guard.run({ capacity }));
