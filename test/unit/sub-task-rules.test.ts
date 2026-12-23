import { test } from "bun:test";
import * as bridge from "../../host/omo-bridge/task-control.ts";
import * as rules from "../../src/agent-rules.ts";
import * as sub from "../../src/sub-task-rules.ts";
import { GUARDS } from "./sub-task-rules.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`sub-task rules: ${guard.name}`, () => guard.run({ sub, rules, bridge }));
