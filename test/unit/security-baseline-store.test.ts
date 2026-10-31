import { test } from "bun:test";
import * as storage from "../../src/store.ts";
import { STORE_GUARDS } from "./security-baseline.guards.ts";

for (const guard of STORE_GUARDS) test(`security baseline Store guard: ${guard.name}`, () => guard.run({ storage }));
