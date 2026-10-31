import { test } from "bun:test";
import * as ps from "../../src/security/repo-scan.ts";
import { GUARDS } from "./private-git-scope.guards.ts";

for (const guard of GUARDS) test(`private Git scope: ${guard.name}`, () => guard.run({ ps }));
