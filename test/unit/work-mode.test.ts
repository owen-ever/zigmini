import { test } from "bun:test";
import * as work from "../../src/work.ts";
import * as store from "../../src/store.ts";
import * as client from "../../src/omo/client.ts";
import * as bridge from "../../host/omo-bridge/task-control.ts";
import * as guard from "../../host/omo-bridge/git-guard.ts";
import * as envelope from "../../src/work-envelope.ts";
import { GUARDS } from "./work-mode.guards.ts";

for (const g of GUARDS) test(`work 013ff0d3 work mode: ${g.name}`, () => g.run({ work, store, client, bridge, guard, envelope }), 30_000);
