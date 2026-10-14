import { test } from "bun:test";
import * as work from "../../src/work.ts";
import { GUARDS } from "./stale-report.guards.ts";

// Bug 75 guard tests against the real module; test/mutation/stale-report.test.ts runs the same guards against mutants.
for (const guard of GUARDS) test(`bug 75: ${guard.name}`, () => guard.run(work));
