import { test } from "bun:test";
import * as parks from "../../src/engine/left-parks.ts";
import { GUARDS } from "./left-parks.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(guard.name, () => guard.run({ parks }));
