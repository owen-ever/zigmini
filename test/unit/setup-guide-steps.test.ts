import { join } from "node:path";
import { test } from "bun:test";
import { GUARDS, load } from "./setup-guide-steps.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(modules));
