import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load, MAC_GUARDS } from "./search-path.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
for (const guard of GUARDS) test(`search path: ${guard.name}`, () => guard.run(modules));
for (const guard of MAC_GUARDS) test.skipIf(process.platform === "win32")(`search path: ${guard.name}`, () => guard.run(modules), 70_000);
