import { test } from "bun:test";
import * as access from "../../src/cli/access.ts";
import * as launchd from "../../src/cli/launchd.ts";
import { GUARDS } from "./access-restart.guards.ts";

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run({ access, launchd }));
