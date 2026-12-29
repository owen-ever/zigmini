import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./work-chat.guards.ts";

for (const guard of GUARDS) test(`work chat: ${guard.name}`, async () => guard.run(await load(join(import.meta.dir, "../../src"))));
