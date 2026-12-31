import { test } from "bun:test";
import * as engineInUse from "../../src/cli/engine-in-use.ts";
import { GUARDS } from "./engine-in-use.guards.ts";

for (const guard of GUARDS) test(`engine in use guard: ${guard.name}`, () => guard.run(engineInUse));
