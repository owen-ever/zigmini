import { test } from "bun:test";
import * as publisher from "../../src/heavy-capacity-publisher.ts";
import * as resources from "../../src/host-resources.ts";
import { GUARDS } from "./host-resources.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`improvement 953 guard: ${guard.name}`, () => guard.run({ resources, publisher }));
