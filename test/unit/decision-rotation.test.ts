import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as decisions from "../../src/decisions.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import { GUARDS, KEPT_GUARDS } from "./decision-rotation.guards.ts";

for (const guard of [...GUARDS, ...KEPT_GUARDS]) test(`bug 739: ${guard.name}`, () => guard.run({ store, hub, approvals, decisions }));
