import { test } from "bun:test";
import * as gc from "../../src/gc.ts";
import { GUARDS } from "./housekeeping-git-work.guards.ts";

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(gc));
