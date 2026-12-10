import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./accounts-api.guards.ts";

for (const guard of GUARDS) test(`accounts api guard: ${guard.name}`, async () => {
	await guard.run(await load(join(import.meta.dir, "../../src")));
}, 30_000);
