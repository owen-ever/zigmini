import { test } from "bun:test";
import * as ownedTemp from "../fixtures/owned-temp.ts";
import { GUARDS } from "./owned-temp.guards.ts";

// All cases are mutation-watch guards, also run against materialized source mutants (test/mutation/owned-temp.test.ts).
for (const guard of GUARDS) {
	test(guard.name, () => guard.run(ownedTemp));
}
