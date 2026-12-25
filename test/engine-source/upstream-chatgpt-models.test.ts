import { test } from "bun:test";
import { GUARDS, load } from "./upstream-chatgpt-models.guards.ts";

const upstream = load();

for (const guard of GUARDS) test(`engine source upstream chatgpt-models: ${guard.name}`, async () => guard.run(await upstream), 30_000);
