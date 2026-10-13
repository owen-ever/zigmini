import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import * as watch from "../../src/work-watch.ts";
import { GUARDS } from "./rotation-hold.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bug 72 guard: ${guard.name}`, () => guard.run({ store, watch, hub, approvals }));
