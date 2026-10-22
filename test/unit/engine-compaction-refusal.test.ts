import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./engine-compaction-refusal.guards.ts";

const ROOT = join(import.meta.dir, "../..");
for (const guard of GUARDS) {
	test(guard.name, async () => {
		await guard.run(await load(join(ROOT, "src"), ROOT));
	});
}
