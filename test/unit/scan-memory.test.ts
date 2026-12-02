import { test } from "bun:test";
import * as ps from "../../src/security/repo-scan.ts";
import { MEMORY_GUARDS } from "./private-strings.guards.ts";

for (const guard of MEMORY_GUARDS) test(`scan memory (bug 455): ${guard.name}`, () => guard.run({ ps }));
