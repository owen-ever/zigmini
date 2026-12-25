import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./git-guard-turn-end.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
for (const guard of GUARDS) test(`bug 812 guard (unmutated): ${guard.name}`, () => guard.run(modules));
