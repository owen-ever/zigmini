import { test } from "bun:test";
import * as messages from "../../src/cli/messages.ts";
import * as window from "../../src/cli/setup-window.ts";
import * as launch from "../../src/supervisor/launch.ts";
import { GUARDS } from "./setup-window.guards.ts";

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run({ window, launch, messages }), 30_000);
