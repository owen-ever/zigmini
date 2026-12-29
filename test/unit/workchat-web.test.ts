import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./workchat-web.guards.ts";

// Work 5417268e: the view of a work's own conversation, and the page's connection of it in web/app.js. The cases are in
// workchat-web.guards.ts.
const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);

for (const guard of GUARDS) test(`work chat view: ${guard.name}`, () => guard.run(modules));
