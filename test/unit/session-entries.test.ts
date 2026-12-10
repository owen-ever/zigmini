import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./session-entries.guards.ts";

const SRC = join(import.meta.dir, "../../src");
const modules = load(SRC, join(SRC, ".."));

for (const guard of GUARDS) test(`guard (unmutated) session-entries: ${guard.name}`, async () => await guard.run(await modules), 30_000);
