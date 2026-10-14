import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as decisions from "../../src/decisions.ts";
import * as hub from "../../src/hub.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./forced-rotation.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bug 72 forced rotation guard: ${guard.name}`, () => guard.run({ store, hub, approvals, decisions }));
