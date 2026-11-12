import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./agent-collaboration-terminal.guards.ts";

const modules = await load(process.env.TERMINAL_SOURCE ?? join(import.meta.dir, "../../src"));
for (const guard of GUARDS) test(guard.name, () => guard.run(modules), 10_000);
