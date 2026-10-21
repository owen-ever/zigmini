import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./turn-stats.guards.ts";

for (const guard of GUARDS) {
	test(guard.name, async () => guard.run(await load(join(import.meta.dir, "../../src"))));
}
