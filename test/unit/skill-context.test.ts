import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as api from "../../src/attachments/api.ts";
import * as refs from "../../src/message-references.ts";
import * as client from "../../src/omo/client.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./skill-context.guards.ts";

for (const guard of GUARDS) test(`work 013ff0d3 skill context: ${guard.name}`, () => guard.run({ hub, store, approvals, client, refs, api }));
