import { test } from "bun:test";
import { join } from "node:path";
import { load, TIMING_GUARDS } from "./mutation-runner.guards.ts";

// Improvement 514 E: the calibrated mutant limit and suite budget guards run here against the real runner; the mutant run
// is the "timing" sweep of test/mutation/mutation-runner.test.ts.
const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of TIMING_GUARDS) test(`improvement 514 mutation timing guard: ${guard.name}`, () => guard.run(modules), 30_000);
