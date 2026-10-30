import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./persona-maintenance.guards.ts";

for (const guard of GUARDS) test(guard.name, async () => {
	await guard.run(await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../..")));
});
