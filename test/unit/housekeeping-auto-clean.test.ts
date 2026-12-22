import { test } from "bun:test";
import * as autoClean from "../../src/housekeeping/auto-clean.ts";
import * as engine from "../../src/housekeeping/engine.ts";
import * as registry from "../../src/housekeeping/registry.ts";
import { GUARDS } from "./housekeeping-auto-clean.guards.ts";

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run({ autoClean, engine, registry }));
