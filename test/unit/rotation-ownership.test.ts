import { test } from "bun:test";
import * as continuity from "../../host/omo-bridge/continuity-control.ts";
import * as approvals from "../../src/approvals.ts";
import * as decisions from "../../src/decisions.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./rotation-ownership.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bugs 86/72 guard: ${guard.name}`, () => guard.run({ continuity, store, hub, approvals, decisions }));
