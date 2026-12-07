import { test } from "bun:test";
import * as check from "../../host/omo-check/check.ts";
import { GUARDS } from "./omo-check-version.guards.ts";

for (const guard of GUARDS) test(`bug 565 guard: ${guard.name}`, () => guard.run(check));
