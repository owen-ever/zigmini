import { test } from "bun:test";
import * as check from "../../scripts/fresh-install-check.ts";
import { GUARDS } from "./fresh-install-page.guards.ts";

for (const guard of GUARDS) test(`todo 11 page path guard: ${guard.name}`, () => guard.run({ check }));
