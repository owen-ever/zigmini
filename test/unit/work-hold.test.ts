import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./work-hold.guards.ts";

const root = join(import.meta.dir, "../..");
const modules = load(join(root, "src"), root);

for (const guard of GUARDS) test(`bug 931: ${guard.name}`, async () => await guard.run(await modules));
