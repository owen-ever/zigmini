import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./agent-api.guards.ts";

for (const guard of GUARDS) test(`agent API guard: ${guard.name}`, async () => {
	await guard.run(await load(join(import.meta.dir, "../../src")));
});
