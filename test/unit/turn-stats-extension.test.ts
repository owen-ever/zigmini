import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./turn-stats-extension.guards.ts";

const ROOT = join(import.meta.dir, "../..");

for (const guard of GUARDS) {
	test(guard.name, async () => guard.run(await load(join(ROOT, "src"), ROOT)));
}
