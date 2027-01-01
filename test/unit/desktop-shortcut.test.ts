import { test } from "bun:test";
import * as shortcut from "../../src/cli/desktop-shortcut.ts";
import * as messages from "../../src/cli/messages.ts";
import * as server from "../../src/cli/onboarding-server.ts";
import * as setup from "../../src/cli/setup.ts";
import { GUARDS } from "./desktop-shortcut.guards.ts";

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run({ shortcut, messages, server, setup }), 30_000);
