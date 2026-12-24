import { test } from "bun:test";
import { GUARDS, load } from "./upstream-kind-names.guards.ts";

const upstream = load();

for (const guard of GUARDS) test(`engine source upstream kind-names: ${guard.name}`, async () => guard.run(await upstream), 30_000);
