import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./windows-unsupported.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);

for (const guard of GUARDS) test(`windows unsupported: ${guard.name}`, () => guard.run(modules), 60_000);
