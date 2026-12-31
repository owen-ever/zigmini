import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./marks-web.guards.ts";

const modules = await load("", join(import.meta.dir, "../.."));

for (const guard of GUARDS) test(`open marks guard: ${guard.name}`, () => guard.run(modules));
