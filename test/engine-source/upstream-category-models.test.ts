import { test } from "bun:test";
import { GUARDS, load } from "./upstream-category-models.guards.ts";

const upstream = load();

for (const guard of GUARDS) test(`engine source upstream category-models: ${guard.name}`, async () => guard.run(await upstream), 30_000);
