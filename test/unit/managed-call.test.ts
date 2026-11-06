import { test } from "bun:test";
import * as gateway from "../../src/agent/managed-call.ts";
import * as bridge from "../../host/omo-bridge/managed-call.ts";
import { GUARDS } from "./managed-call.guards.ts";

for (const guard of GUARDS) test(guard.name, () => guard.run({ gateway, bridge }));
