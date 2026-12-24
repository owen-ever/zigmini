import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./work-watch-merge-wait.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`work watcher merge wait: ${guard.name}`, () => guard.run(modules));
