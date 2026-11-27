import { test } from "bun:test";
import * as guard from "../../host/omo-bridge/agent-authority-guard.ts";
import { GUARDS } from "./agent-authority-guard.guards.ts";

for (const check of GUARDS) test(`agent authority guard: ${check.name}`, () => check.run(guard));
