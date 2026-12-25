import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./source-clone.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const fixture = load(join(ROOT, "src"), ROOT);

for (const guard of GUARDS) test(`engine source clone: ${guard.name}`, async () => guard.run(await fixture), 60_000);
