import { test } from "bun:test";
import { GUARDS, load } from "./upstream-fallback-login.guards.ts";

const upstream = load();

for (const guard of GUARDS) test(`engine source upstream fallback-login: ${guard.name}`, async () => guard.run(await upstream), 60_000);
