import { afterAll, test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load, removeTemplate } from "./mutation-select.guards.ts";

// Work 85c771dd: every case is a mutation-watch guard (test/mutation/mutation-select.test.ts), run here against the real scripts.
const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
afterAll(removeTemplate);
for (const guard of GUARDS) test(`mutation select guard: ${guard.name}`, () => guard.run(modules), 30_000);
