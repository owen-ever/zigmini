import { test } from "bun:test";
import * as ps from "../../src/security/repo-scan.ts";
import { GUARDS } from "./private-image.guards.ts";

for (const guard of GUARDS) test(`private-image guard: ${guard.name}`, () => guard.run({ ps }));
