import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./agent-collaboration-lineage.guards.ts";
import { FENCES } from "./agent-collaboration-lineage-fences.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"));
for (const guard of [...GUARDS, ...FENCES]) test(guard.name, () => guard.run(modules));
