import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./accounts-service.guards.ts";

for (const guard of GUARDS) test(`accounts service guard: ${guard.name}`, async () => {
	await guard.run(await load(join(import.meta.dir, "../../src")));
});
