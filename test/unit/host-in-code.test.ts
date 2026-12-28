import { test } from "bun:test";
import * as pieces from "../../src/security/code-pieces.ts";
import * as ps from "../../src/security/repo-scan.ts";
import { GUARDS } from "./host-in-code.guards.ts";

for (const guard of GUARDS) test(`host in code guard (unmutated): ${guard.name}`, () => guard.run({ ps, pieces }));
