import { test } from "bun:test";
import * as owned from "../fixtures/owned-temp.ts";
import * as runner from "../../scripts/windows-tests.ts";
import { GUARDS } from "./windows-testbase.guards.ts";

// All cases are mutation-watch guards, also run against materialized source mutants (test/mutation/windows-testbase.test.ts).
for (const guard of GUARDS) {
	test(guard.name, () => guard.run({ owned, runner }));
}
