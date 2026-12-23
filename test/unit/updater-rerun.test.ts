import { test } from "bun:test";
import * as launchd from "../../src/cli/launchd.ts";
import * as watch from "../../src/cli/service-watch.ts";
import * as cli from "../../src/update/cli.ts";
import * as state from "../../src/update/state.ts";
import { GUARDS } from "./updater-rerun.guards.ts";

for (const guard of GUARDS) test(`updater-rerun guard: ${guard.name}`, () => guard.run({ cli, launchd, state, watch }));
