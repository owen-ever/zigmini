import { test } from "bun:test";
import * as control from "../../host/omo-bridge/agent-control.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./agent-history.guards.ts";

for (const guard of GUARDS) test(`agent history guard: ${guard.name}`, () => guard.run({ store, control }));
