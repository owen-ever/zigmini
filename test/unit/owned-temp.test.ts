import { test } from "bun:test";
import { join } from "node:path";
import * as ownedTemp from "../fixtures/owned-temp.ts";
import { GUARDS } from "./owned-temp.guards.ts";

const modules = { ...ownedTemp, file: join(import.meta.dir, "../fixtures/owned-temp.ts") };

// All cases are mutation-watch guards, also run against materialized source mutants (test/mutation/owned-temp.test.ts).
for (const guard of GUARDS) {
	test(guard.name, () => guard.run(modules));
}
