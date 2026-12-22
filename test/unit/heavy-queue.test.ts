import { test } from "bun:test";
import { join } from "node:path";
import * as spec from "./heavy-queue.guards.ts";

// The mutation guards also run here against the real code; the mutant run is test/mutation only.
const SRC = join(import.meta.dir, "../../src");
const modules = spec.load(SRC, join(SRC, ".."));
for (const guard of spec.GUARDS) test(`guard (unmutated) heavy queue: ${guard.name}`, async () => await guard.run(await modules));
