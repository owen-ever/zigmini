import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./memo-order-web.guards.ts";

const modules = await load("", join(import.meta.dir, "../.."));

for (const guard of GUARDS) test(`memo order guard: ${guard.name}`, () => guard.run(modules));
