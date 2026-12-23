import { test } from "bun:test";
import * as store from "../../src/store.ts";
import * as work from "../../src/work.ts";
import { GUARDS } from "./update-parked-work.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(guard.name, () => guard.run({ store, work }));
