import { test } from "bun:test";
import * as rpc from "../../src/engine/rpc-socket.ts";
import * as omo from "../../src/engine/omo-ai.ts";
import * as ready from "../../src/engine/ready.ts";
import * as gitBash from "../../src/engine/git-bash.ts";
import * as accounts from "../../src/model-accounts.ts";
import * as platform from "../../src/runtime/platform.ts";
import * as paths from "../../src/runtime/paths.ts";
import * as windowsProcess from "../../src/runtime/windows-process.ts";
import { GUARDS } from "./windows-connect.guards.ts";

for (const guard of GUARDS) test(`windows connect: ${guard.name}`, () => guard.run({ rpc, omo, ready, gitBash, accounts, platform, paths, windowsProcess }));
