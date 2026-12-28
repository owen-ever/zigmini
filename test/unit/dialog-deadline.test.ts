import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as decisions from "../../src/decisions.ts";
import * as hub from "../../src/hub.ts";
import * as guardModule from "../../src/security/git-guard.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./dialog-deadline.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bug 848 guard: ${guard.name}`, () => guard.run({ approvals, decisions, guard: guardModule, hub, store }));
