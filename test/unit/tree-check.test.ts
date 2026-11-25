import { test } from "bun:test";
import * as treeCheck from "../../scripts/tree-check.ts";
import { GUARDS } from "./tree-check.guards.ts";

for (const guard of GUARDS) test(`tree check: ${guard.name}`, async () => await guard.run(treeCheck));
