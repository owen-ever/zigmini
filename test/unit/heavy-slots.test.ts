import { test } from "bun:test";
import * as heavySlots from "../../src/heavy-slots.ts";
import { GUARDS } from "./heavy-slots.guards.ts";

for (const guard of GUARDS) test(`heavy slots: ${guard.name}`, () => guard.run(heavySlots));
