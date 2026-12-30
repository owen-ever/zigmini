import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./usage-api.guards.ts";

for (const guard of GUARDS) test(`usage api guard: ${guard.name}`, async () => {
	await guard.run(await load(join(import.meta.dir, "../../src"), ""));
});
