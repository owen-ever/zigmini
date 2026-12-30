import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./work-detail.guards.ts";

for (const guard of GUARDS) test(`work detail guard: ${guard.name}`, async () => {
	await guard.run(await load(join(import.meta.dir, "../../src"), ""));
});
