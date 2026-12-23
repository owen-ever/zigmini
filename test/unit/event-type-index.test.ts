import { test } from "bun:test";
import { join } from "node:path";
import { COUNTS_STEPS } from "../fixtures/read-cost.ts";
import { COUNTED, GUARDS, load } from "./event-type-index.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"), "");
for (const guard of GUARDS) test(`bugs 445 and 702 guard (unmutated): ${guard.name}`, () => guard.run(modules), 20_000);
if (!COUNTS_STEPS) for (const guard of COUNTED) test.skip(`macOS only: ${guard.name}`, () => {});
