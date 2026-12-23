import { test } from "bun:test";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import * as path from "../../src/session-path.ts";
import { Store } from "../../src/store.ts";
import { GUARDS } from "./windows-hub.guards.ts";

for (const guard of GUARDS) test(`Windows sessions in the hub: ${guard.name}`, () => guard.run({ Hub, Store, DialogGate, path }));
