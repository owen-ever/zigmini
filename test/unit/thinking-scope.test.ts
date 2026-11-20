import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import * as scope from "../../src/thinking-scope.ts";
import * as work from "../../src/work.ts";
import { GUARDS } from "./thinking-scope.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bug 369 thinking scope guard: ${guard.name}`, () => guard.run({ store, hub, approvals, work, scope }));
