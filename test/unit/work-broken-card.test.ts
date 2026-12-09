import { test } from "bun:test";
import { DecisionService } from "../../src/decisions.ts";
import { Store } from "../../src/store.ts";
import { brokenCardRef } from "../../src/work-broken-card.ts";
import { WorkSlotError, WorkStatusFeed } from "../../src/work-status.ts";
import { DEFAULT_WATCH, WorkWatcher } from "../../src/work-watch.ts";
import { GUARDS, type Modules } from "./work-broken-card.guards.ts";

const real: Modules = { Store, DecisionService, WorkWatcher, DEFAULT_WATCH, WorkStatusFeed, WorkSlotError, brokenCardRef };

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`broken work card guard: ${guard.name}`, () => guard.run(real));
