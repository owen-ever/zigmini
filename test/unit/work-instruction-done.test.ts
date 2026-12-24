import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./work-instruction-done.guards.ts";

const root = join(import.meta.dir, "../..");
const modules = load(join(root, "src"), root);

for (const guard of GUARDS) test(`bug 767: ${guard.name}`, async () => await guard.run(await modules));
