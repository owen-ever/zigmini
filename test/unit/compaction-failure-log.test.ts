import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as client from "../../src/omo/client.ts";
import * as hub from "../../src/hub.ts";
import * as mask from "../../src/redact.ts";
import * as security from "../../src/security-check.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./compaction-failure-log.guards.ts";

for (const guard of GUARDS) test(`bug 223: ${guard.name}`, () => guard.run({ hub, store, approvals, client, security, mask }));
