import { test } from "bun:test";
import * as launchd from "../../src/cli/launchd.ts";
import { GUARDS } from "./bridge-plist-sync.guards.ts";

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run({ launchd }));
