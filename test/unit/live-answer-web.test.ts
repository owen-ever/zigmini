import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./live-answer-web.guards.ts";

const modules = await load("", join(import.meta.dir, "../.."));

for (const guard of GUARDS) test(`bug 880, web: ${guard.name}`, () => guard.run(modules));
