import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import * as watch from "../../src/work-watch.ts";
import { GUARDS } from "./dialog-reopen.guards.ts";

const modules = { hub, store, approvals, watch };
for (const guard of GUARDS) test(`bug 453 guard (unmutated): ${guard.name}`, () => guard.run(modules));
