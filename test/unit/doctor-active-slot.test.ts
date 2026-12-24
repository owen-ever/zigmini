import { test } from "bun:test";
import * as doctor from "../../src/cli/doctor.ts";
import * as launchd from "../../src/cli/launchd.ts";
import { GUARDS } from "./doctor-active-slot.guards.ts";

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run({ doctor, launchd }));
