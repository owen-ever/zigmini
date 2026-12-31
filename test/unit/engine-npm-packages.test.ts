import { test } from "bun:test";
import * as installFolder from "../../src/engine/install-folder.ts";
import * as npmPackages from "../../src/engine/npm-packages.ts";
import * as pidAlive from "../../src/runtime/pid-alive.ts";
import { GUARDS } from "./engine-npm-packages.guards.ts";

for (const guard of GUARDS) test(`engine npm packages guard: ${guard.name}`, () => guard.run({ ...npmPackages, ...installFolder, ...pidAlive }));
