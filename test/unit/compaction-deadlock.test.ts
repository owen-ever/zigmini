import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as client from "../../src/omo/client.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./compaction-deadlock.guards.ts";

for (const guard of GUARDS) test(`bug 224: ${guard.name}`, () => guard.run({ hub, store, approvals, client }));
