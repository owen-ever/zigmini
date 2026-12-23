import { test } from "bun:test";
import * as launchd from "../../src/cli/launchd.ts";
import * as watch from "../../src/cli/service-watch.ts";
import * as update from "../../src/update/cli.ts";
import * as handoff from "../../src/update/handoff-system.ts";
import { GUARDS } from "./service-watch.guards.ts";

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run({ launchd, watch, update, handoff }));
