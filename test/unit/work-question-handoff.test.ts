import { test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as decisions from "../../src/decisions.ts";
import * as store from "../../src/store.ts";
import * as work from "../../src/work.ts";
import { GUARDS } from "./work-question-handoff.guards.ts";

const app = readFileSync(join(import.meta.dir, "../../web/app.js"), "utf8");

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bug 127 guard: ${guard.name}`, () => guard.run({ decisions, store, work, app }));
