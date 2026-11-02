import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./profile-text.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);

for (const guard of GUARDS) test(`improvement 253 guard: ${guard.name}`, () => guard.run(modules));
