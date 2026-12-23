import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as attachments from "../../src/attachments/api.ts";
import * as hub from "../../src/hub.ts";
import * as client from "../../src/omo/client.ts";
import * as store from "../../src/store.ts";
import { GUARDS, ORDERS } from "./message-line.guards.ts";
import { GUARDS as RECEIPTS } from "./text-receipts.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
const modules = { store, hub, approvals, client, attachments };
for (const guard of GUARDS) test(`bugs 718 and 720 guard: ${guard.name}`, () => guard.run(modules));
for (const order of ORDERS) test(`bug 718: messages reach the model in the order they were sent: ${order.name}`, () => order.run(modules));
for (const guard of RECEIPTS) test(`bug 717 guard: ${guard.name}`, () => guard.run(modules));
