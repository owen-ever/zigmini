import { test } from "bun:test";
import { GUARDS, load } from "./upstream-cli-login-url.guards.ts";

const upstream = load();

for (const guard of GUARDS) test(`engine source upstream cli-login-url: ${guard.name}`, async () => guard.run(await upstream), 30_000);
