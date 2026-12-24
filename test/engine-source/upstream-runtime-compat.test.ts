import { test } from "bun:test";
import { GUARDS, load } from "./upstream-runtime-compat.guards.ts";

const upstream = load();

for (const guard of GUARDS) test(`engine source upstream runtime-compat: ${guard.name}`, async () => guard.run(await upstream), 30_000);
