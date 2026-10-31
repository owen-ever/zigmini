import { test } from "bun:test";
import * as ps from "../../src/security/repo-scan.ts";
import { ENGINE_GUARDS } from "./private-strings.guards.ts";

for (const guard of ENGINE_GUARDS) test(`repository scanner guard: ${guard.name}`, () => guard.run({ ps }));
