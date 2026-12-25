import { afterAll, test } from "bun:test";
import { ENGINE_GUARDS, load } from "./agent-isolation-t11.guards.ts";

const modules = await load();
afterAll(() => modules.disposeEngine());
for (const guard of ENGINE_GUARDS) test(guard.name, () => guard.run(modules), 120_000);
