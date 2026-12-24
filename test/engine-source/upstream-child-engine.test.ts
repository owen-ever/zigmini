import { test } from "bun:test";
import { GUARDS, load } from "./upstream-child-engine.guards.ts";

const upstream = load();

for (const guard of GUARDS) test(`engine source upstream child-engine: ${guard.name}`, async () => guard.run(await upstream), 30_000);
