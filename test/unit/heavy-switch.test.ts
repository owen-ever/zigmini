import { test } from "bun:test";
import * as sw from "../../src/heavy-switch.ts";
import { GUARDS } from "./heavy-switch.guards.ts";

// Improvement 514 todo 5: every case is a mutation-watch guard, also run against materialized source mutants
// (test/mutation/heavy-switch.test.ts).
for (const guard of GUARDS) {
	test(guard.name, () => guard.run({ sw }));
}
