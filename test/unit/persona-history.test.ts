import { test } from "bun:test";
import * as control from "../../host/omo-bridge/persona-control.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./persona-history.guards.ts";

for (const guard of GUARDS) test(`persona history guard: ${guard.name}`, () => guard.run({ store, control }));
