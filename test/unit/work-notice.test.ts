import { test } from "bun:test";
import * as work from "../../src/work.ts";
import { GUARDS } from "./work-notice.guards.ts";

// Bug 442 guard tests against the real module; test/mutation/work-notice.test.ts runs the same guards against mutants.
for (const guard of GUARDS) test(`bug 442: ${guard.name}`, () => guard.run(work));
