import { afterAll, test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./attach-windows-web.guards.ts";
import { restoreDom } from "./attachment-compose.machine.ts";

// The composers of the web on a Windows gateway, which takes no files yet. The cases are in attach-windows-web.guards.ts.
afterAll(restoreDom);
const modules = await load("", join(import.meta.dir, "../.."));

for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));
