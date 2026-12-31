import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./attach-preview-web.guards.ts";

// Bug 957: the previews of pictures that wait to be sent. The cases are in attach-preview-web.guards.ts.
const modules = await load("", join(import.meta.dir, "../.."));

for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));
