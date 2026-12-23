import { test } from "bun:test";
import * as move from "../../src/omo/main-move.ts";
import { GUARDS } from "./main-move.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(guard.name, () => guard.run({ move }));
