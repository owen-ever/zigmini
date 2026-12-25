import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as decisions from "../../src/decisions.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import * as work from "../../src/work.ts";
import { GUARDS, KEPT_GUARDS } from "./report-refused-once.guards.ts";

for (const guard of [...GUARDS, ...KEPT_GUARDS]) test(`bug ${guard.name}`, () => guard.run({ store, hub, approvals, decisions, work }));
