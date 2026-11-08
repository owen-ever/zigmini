import { test } from "bun:test";
import { join } from "node:path";
import { FILES, load } from "./agent-collaboration-lineage-files.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"));
for (const guard of FILES) test(guard.name, () => guard.run(modules));
