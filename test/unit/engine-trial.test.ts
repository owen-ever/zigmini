import { test } from "bun:test";
import * as trial from "../../host/omo-check/source/trial.ts";
import { GUARDS } from "./engine-trial.guards.ts";

for (const guard of GUARDS) test(`engine trial: ${guard.name}`, () => guard.run(trial));
