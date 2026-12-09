import { afterAll, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { ENGINE_GUARDS, GUARD_TEMPS, GUARDS, HUB_GUARDS, load } from "./agent-isolation-t16.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
afterAll(() => {
	for (const dir of GUARD_TEMPS.splice(0)) if (existsSync(dir)) removeOwnedTemp(dir);
});
for (const guard of [...GUARDS, ...HUB_GUARDS, ...ENGINE_GUARDS]) test(guard.name, () => guard.run(modules), 30_000);
