import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./git-guard-approval.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
for (const guard of GUARDS) test(`bug 406 guard (unmutated): ${guard.name}`, () => guard.run(modules), 30_000);
