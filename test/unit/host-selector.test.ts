import { afterAll, beforeAll, test } from "bun:test";
import { build, cleanup } from "../fixtures/attachments/host-selector/harness.ts";
import { GUARDS } from "./host-selector.guards.ts";

beforeAll(build, 120_000);
afterAll(cleanup);
for (const guard of GUARDS) test(guard.name, guard.run, 20_000);
