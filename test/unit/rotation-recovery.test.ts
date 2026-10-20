import { test } from "bun:test";
import * as continuity from "../../host/omo-bridge/continuity-control.ts";
import * as approvals from "../../src/approvals.ts";
import * as decisions from "../../src/decisions.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./rotation-recovery.guards.ts";

for (const guard of GUARDS) test(`bugs 152/153 guard: ${guard.name}`, () => guard.run({ continuity, store, hub, approvals, decisions }));
