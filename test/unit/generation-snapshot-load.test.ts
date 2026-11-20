import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./generation-snapshot-load.guards.ts";

// Bugs 392 and 346: the mutation guards also run here against the real tree; the mutant run is test/mutation only.
const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
for (const guard of GUARDS) test(`bug 392 guard: ${guard.name}`, () => guard.run(modules), 60_000);
