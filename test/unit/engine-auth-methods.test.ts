import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./engine-auth-methods.guards.ts";

for (const guard of GUARDS) test(`engine auth methods guard: ${guard.name}`, async () => {
	await guard.run(await load(join(import.meta.dir, "../../src")));
});
