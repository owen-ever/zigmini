import { test } from "bun:test";
import * as work from "../../src/work.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./work-reconnect.guards.ts";

for (const guard of GUARDS) test(guard.name, () => guard.run({ work, store }));
