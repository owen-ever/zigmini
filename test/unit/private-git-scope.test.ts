import { test } from "bun:test";
import * as ps from "../../scripts/private-strings.ts";
import { GUARDS } from "./private-git-scope.guards.ts";

for (const guard of GUARDS) test(`private Git scope: ${guard.name}`, () => guard.run({ ps }));
