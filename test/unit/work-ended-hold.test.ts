import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./work-ended-hold.guards.ts";

for (const guard of GUARDS) test(`guard (unmutated) work ended hold: ${guard.name}`, async () => guard.run(await load(join(import.meta.dir, "../../src"))));
