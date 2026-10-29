import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./engine-5148-recovery.guards.ts";

const root = join(import.meta.dir, "../..");
const modules = await load(join(root, "src"), root);
for (const guard of GUARDS) test(`5148 recovery ${guard.name}`, () => guard.run(modules));
