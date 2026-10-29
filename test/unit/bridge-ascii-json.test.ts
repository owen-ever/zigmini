import { test } from "bun:test";
import * as wire from "../../host/omo-bridge/ascii-json.ts";
import { GUARDS } from "./bridge-ascii-json.guards.ts";

for (const guard of GUARDS) test(`bug 220: ${guard.name}`, () => guard.run(wire));
