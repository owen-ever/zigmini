import { test } from "bun:test";
import * as baseline from "../fixtures/agent-collaboration-fixture-baseline.ts";
import { GUARDS } from "./agent-collaboration-fixture.guards.ts";

for (const guard of GUARDS) test(guard.name, () => guard.run(baseline));
