import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./agent-draft-reopen.guards.ts";

const root = join(import.meta.dir, "../..");
const modules = await load(join(root, "src"), root);
for (const guard of GUARDS) test(guard.name, () => guard.run(modules));
