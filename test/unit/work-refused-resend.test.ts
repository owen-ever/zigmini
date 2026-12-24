import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as decisions from "../../src/decisions.ts";
import * as hub from "../../src/hub.ts";
import * as client from "../../src/omo/client.ts";
import * as store from "../../src/store.ts";
import * as work from "../../src/work.ts";
import * as watch from "../../src/work-watch.ts";
import { GUARDS, KEPT_GUARDS, type Modules } from "./work-refused-resend.guards.ts";

const real: Modules = { store, hub, work, decisions, approvals, client, watch };

for (const guard of GUARDS) test(`bug 720, commands to a work: ${guard.name}`, () => guard.run(real));
for (const guard of KEPT_GUARDS) test(`bug 720, kept: ${guard.name}`, () => guard.run(real));
