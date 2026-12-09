import { test } from "bun:test";
import * as targets from "../../src/agent/aside-targets.ts";
import * as access from "../../src/cli/access.ts";
import * as hosts from "../../src/gateway-hosts.ts";
import { GUARDS } from "./gateway-hosts.guards.ts";

for (const guard of GUARDS) test(`gateway hosts guard: ${guard.name}`, () => guard.run({ ...hosts, access, targets }), 15_000);
