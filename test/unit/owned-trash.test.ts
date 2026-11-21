import { test } from "bun:test";
import * as ownedTrash from "../fixtures/owned-trash.ts";
import { GUARDS } from "./owned-trash.guards.ts";

// All cases are mutation-watch guards, also run against materialized source mutants (test/mutation/owned-trash.test.ts).
for (const guard of GUARDS) {
	test(guard.name, () => guard.run(ownedTrash));
}
