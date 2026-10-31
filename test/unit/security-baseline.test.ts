import { test } from "bun:test";
import * as baseline from "../../src/security/baseline.ts";
import * as paths from "../../src/runtime/paths.ts";
import { GUARDS } from "./security-baseline.guards.ts";

for (const guard of GUARDS) test(`security baseline guard: ${guard.name}`, () => guard.run({ baseline, paths }));
