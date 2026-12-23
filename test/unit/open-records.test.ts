import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./open-records.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"), "");
for (const guard of GUARDS) test(`bug 702 guard (unmutated): ${guard.name}`, () => guard.run(modules));
