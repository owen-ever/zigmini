import { test } from "bun:test";
import { GUARDS, load } from "./upstream-workflow-restart.guards.ts";

const upstream = load();

for (const guard of GUARDS) test(`engine source upstream workflow-restart: ${guard.name}`, async () => guard.run(await upstream), 30_000);
