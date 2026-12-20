import { test } from "bun:test";
import { Store } from "../../src/store.ts";
import { WORK_SLOTS, WorkSlotError, WorkStatusFeed } from "../../src/work-status.ts";
import { WorkWatcher } from "../../src/work-watch.ts";
import * as ws from "../../web/workstatus.js";
import { GUARDS, type Modules } from "./work-failed-card.guards.ts";

const real: Modules = { Store, WorkWatcher, WorkStatusFeed, WorkSlotError, WORK_SLOTS, ws };

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`failed work card guard: ${guard.name}`, () => guard.run(real));
