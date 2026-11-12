import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./agent-collaboration-tool-permission.guards.ts";

const modules = await load(process.env.COLLAB_TOOL_SOURCE ?? join(import.meta.dir, "../../src"));
for (const guard of GUARDS) test(guard.name, () => guard.run(modules), 20_000);
