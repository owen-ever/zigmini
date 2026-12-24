import { test } from "bun:test";
import { GUARDS, load } from "./upstream-stalled-hooks.guards.ts";

const upstream = load();

for (const guard of GUARDS) test(`engine source upstream stalled-hooks: ${guard.name}`, async () => guard.run(await upstream), 30_000);
