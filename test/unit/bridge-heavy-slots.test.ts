import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./bridge-heavy-slots.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
for (const guard of GUARDS) test(`bridge heavy slots: ${guard.name}`, () => guard.run(modules), 70_000);
