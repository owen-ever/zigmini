import { test } from "bun:test";
import { GUARDS, load } from "./upstream-opus-5-6.guards.ts";

const upstream = load();

for (const guard of GUARDS) test(`engine source upstream opus-5-6: ${guard.name}`, async () => guard.run(await upstream), 30_000);
