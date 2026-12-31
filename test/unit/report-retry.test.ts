import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./report-retry.guards.ts";

for (const guard of GUARDS) test(`bug 997: ${guard.name}`, () => guard.run({ store, hub, approvals }));
