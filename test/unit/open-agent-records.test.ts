import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./open-agent-records.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"), "");
for (const guard of GUARDS) test(`bug 733 guard (unmutated): ${guard.name}`, () => guard.run(modules));
