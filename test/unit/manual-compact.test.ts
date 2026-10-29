import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as compact from "../../src/compact.ts";
import * as client from "../../src/omo/client.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./manual-compact.guards.ts";

for (const guard of GUARDS) test(`improvement 230: ${guard.name}`, () => guard.run({ hub, store, approvals, client, compact }));
