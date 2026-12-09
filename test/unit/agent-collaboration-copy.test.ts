import { test } from "bun:test";
import { join } from "node:path";
import { COPY_GUARDS, load } from "./agent-collaboration-copy.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"));
for (const guard of COPY_GUARDS) test(guard.name, () => guard.run(modules));
