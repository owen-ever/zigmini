import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./decision-turn-end.guards.ts";

const root = join(import.meta.dir, "../..");
const real = await load(join(root, "src"), root);

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bugs 794 and 802: ${guard.name}`, () => guard.run(real));
