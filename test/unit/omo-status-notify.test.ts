import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./omo-status-notify.guards.ts";

for (const guard of GUARDS) {
	test(guard.name, async () => {
		await guard.run(await load(join(import.meta.dir, "../../src")));
	});
}
