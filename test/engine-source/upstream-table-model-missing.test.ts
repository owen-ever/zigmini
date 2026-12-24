import { test } from "bun:test";
import { GUARDS, load } from "./upstream-table-model-missing.guards.ts";

const upstream = load();

for (const guard of GUARDS) test(`engine source upstream table-model-missing: ${guard.name}`, async () => guard.run(await upstream), 30_000);
