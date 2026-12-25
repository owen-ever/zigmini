import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./git-guard-held.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
// Most guards run the real `zigmini scan` child several times.
for (const guard of GUARDS) test(`improvement 822 guard (unmutated): ${guard.name}`, () => guard.run(modules), 30_000);
