import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./summary-cut-off.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const patched = load(join(ROOT, "src"), ROOT);

for (const guard of GUARDS) test(`engine source summary-cut-off: ${guard.name}`, async () => guard.run(await patched), 60_000);
